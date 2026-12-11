"""Read the Excel source, check the ledger and build portable database snapshots."""
import argparse
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent
TABLES = ("suppliers", "products", "warehouses", "customers", "rates", "receipts",
          "dispatches", "invoices", "invoice_lines", "payments")


def paise(value):
    amount = Decimal(str(value)) * 100
    if not amount.is_finite() or amount != amount.to_integral_value():
        raise ValueError(f"Expected rupees with at most two decimal places, got {value!r}")
    return int(amount)


def read_register(sheet, columns, formulas=None):
    expected = [c.replace("_paise", "_inr") for c in columns]
    rows = iter(sheet.iter_rows(values_only=True))
    for number, row in enumerate(rows, 1):
        headers = [str(v or "").strip().lower().replace(" ", "_") for v in row]
        if set(expected).issubset(headers):
            if any(headers.count(h) != 1 for h in expected + (["line_total_inr"] if "line_total_inr" in headers else [])):
                raise ValueError(f"{sheet.title}: duplicate register header")
            break
        if number >= 20:
            raise ValueError(f"{sheet.title}: expected headers {expected} within the first 20 rows")
    else:
        raise ValueError(f"{sheet.title}: missing register headers")
    indexes = [headers.index(h) for h in expected]
    total_index = headers.index("line_total_inr") if sheet.title == "invoice_lines" and "line_total_inr" in headers else None
    formula_rows = iter(formulas.iter_rows(min_row=number+1, values_only=True)) if formulas is not None else None
    for number, row in enumerate(rows, number+1):
        raw = next(formula_rows) if formula_rows is not None else row
        if all(v is None for v in raw):
            continue
        converted = []
        for column, idx in zip(columns, indexes):
            value = row[idx]
            if value is None:
                raise ValueError(f"{sheet.title}, row {number}: missing {column}")
            if column.endswith("_paise"):
                value = paise(value)
            elif isinstance(value, (date, datetime)):
                value = value.strftime("%Y-%m-%d")
            elif column in ("credit_days", "packs_received", "packs_sent", "packs_billed"):
                if str(value).isdigit():
                    value = int(value)
                if not isinstance(value, int) or isinstance(value,bool):
                    raise ValueError(f"{sheet.title}, row {number}: expected whole number in {column}")
            elif column.endswith("_on") or column in ("valid_from","valid_to"):
                value = date.fromisoformat(str(value)).isoformat()
            converted.append(value)
        if total_index is not None:
            supplied = row[total_index]
            if supplied is not None and paise(supplied) != converted[-2]*converted[-1]:
                raise ValueError(f"{sheet.title}, row {number}: line total differs from quantity times price")
            if supplied is None and raw[total_index] is not None:
                from openpyxl.utils import get_column_letter
                qty = get_column_letter(indexes[-2]+1)
                price = get_column_letter(indexes[-1]+1)
                formula = str(raw[total_index]).replace(" ", "").upper()
                if formula not in {f"={qty}{number}*{price}{number}", f"=ROUND({qty}{number}*{price}{number},2)"}:
                    raise ValueError(f"{sheet.title}, row {number}: unsupported uncached formula")
        yield tuple(converted)


def literal(value):
    if isinstance(value, int):
        return str(value)
    if not isinstance(value, str):
        raise ValueError(f"Unsupported register value {value!r}")
    # SQL import enables NO_BACKSLASH_ESCAPES so apostrophes are the only delimiter to escape.
    return "'" + value.replace("'", "''") + "'"


def verify(db, overview):
    invalid = {
        "invalid dispatch agreement or lot date": """
            SELECT d.dispatch_line_id FROM dispatches d JOIN receipts l ON l.lot_id=d.lot_id
            JOIN customers c ON c.customer_id=d.customer_id JOIN rates r ON r.rate_id=d.rate_id
            WHERE l.sku<>r.sku OR c.channel<>r.channel OR d.dispatched_on<l.received_on
               OR d.dispatched_on NOT BETWEEN r.valid_from AND r.valid_to""",
        "overlapping price agreements": """
            SELECT a.rate_id FROM rates a JOIN rates b ON a.sku=b.sku AND a.channel=b.channel
             AND a.rate_id<b.rate_id AND a.valid_from<=b.valid_to AND b.valid_from<=a.valid_to""",
        "shipment exceeds received stock": """
            SELECT l.lot_id FROM receipts l JOIN dispatches d ON l.lot_id=d.lot_id
            GROUP BY l.lot_id, l.packs_received HAVING SUM(d.packs_sent)>l.packs_received""",
        "invoice has no lines": """
            SELECT i.invoice_id FROM invoices i LEFT JOIN invoice_lines b ON i.invoice_id=b.invoice_id
            WHERE b.line_id IS NULL""",
        "wrong customer or invoice chronology": """
            SELECT b.line_id FROM invoice_lines b JOIN invoices i ON i.invoice_id=b.invoice_id
            JOIN dispatches d ON d.dispatch_line_id=b.dispatch_line_id
            WHERE i.customer_id<>d.customer_id OR i.issued_on<d.dispatched_on""",
        "payment predates invoice": """
            SELECT p.payment_id FROM payments p JOIN invoices i ON i.invoice_id=p.invoice_id
            WHERE p.received_on<i.issued_on""",
    }
    for label, query in invalid.items():
        bad = db.execute(query).fetchone()
        if bad:
            raise ValueError(f"{label}: {bad[0]}")
    if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("Database integrity check failed")
    balances = db.execute("SELECT COUNT(*), SUM(billed_paise), SUM(paid_paise), SUM(balance_paise) FROM invoice_balances").fetchone()
    if overview is not None:
        counts = [db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("products","receipts")]
        rows = overview.iter_rows(min_row=6,max_row=11,min_col=3,max_col=3,values_only=True)
        for pos,(row,actual) in enumerate(zip(rows,[*balances,*counts])):
            value = row[0]
            if value is not None and (paise(value) if pos in (1,2,3) else value) != actual:
                raise ValueError("The Excel overview and the database totals differ.")
    return balances


def build(workbook_path, destination):
    schema = (ROOT / "schema.sql").read_text()
    book = load_workbook(workbook_path, read_only=True, data_only=True)
    formulas = load_workbook(workbook_path, read_only=True, data_only=False)
    destination.mkdir(parents=True, exist_ok=True)
    try:
        with TemporaryDirectory(dir=destination) as tmp:
            folder = Path(tmp)
            local = folder / "Food_Trading.sqlite3"
            sql_file = folder / "Food_Trading_MySQL.sql"
            db = sqlite3.connect(local)
            try:
                db.execute("PRAGMA foreign_keys=ON")
                db.executescript(schema)
                with sql_file.open("w", encoding="utf-8") as sql, db:
                    sql.write("-- Synthetic Northbridge Foods ledger. Import using the mysql client without --force.\n")
                    sql.write("CREATE DATABASE leakguard_food_trading CHARACTER SET utf8mb4;\nUSE leakguard_food_trading;\n")
                    sql.write("SET SESSION sql_mode='STRICT_ALL_TABLES,NO_BACKSLASH_ESCAPES';\nSET default_storage_engine=InnoDB;\n")
                    sql.write(schema + "\nSTART TRANSACTION;\n")
                    for table in TABLES:
                        columns = [r[1] for r in db.execute(f"PRAGMA table_info({table})")]
                        records = list(read_register(book[table], columns, formulas[table]))
                        if not records:
                            raise ValueError(f"Empty register: {table}")
                        prefix = f"INSERT INTO {table} ({', '.join(columns)}) VALUES "
                        db.executemany(prefix + "(" + ", ".join("?" for _ in columns) + ")", records)
                        for offset in range(0, len(records), 200):
                            values = ["(" + ", ".join(map(literal, record)) + ")" for record in records[offset:offset+200]]
                            sql.write(prefix + "\n" + ",\n".join(values) + ";\n")
                    totals = verify(db, book["Overview"] if "Overview" in book else None)
                    sql.write("COMMIT;\nSELECT COUNT(*) AS invoices, SUM(billed_paise)/100 AS billed_inr, "
                              "SUM(paid_paise)/100 AS paid_inr, SUM(balance_paise)/100 AS balance_inr FROM invoice_balances;\n")
            finally:
                db.close()
            local.replace(destination / local.name)
            sql_file.replace(destination / sql_file.name)
        print(f"Verified {totals[0]} invoice records. Billed INR {totals[1]/100:,.2f}, "
              f"received INR {totals[2]/100:,.2f}, balance INR {totals[3]/100:,.2f}.")
    finally:
        book.close()
        formulas.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workbook", type=Path, default=ROOT / "Food_Trading.xlsx")
    parser.add_argument("--out", type=Path, default=ROOT, help="Directory for the two generated snapshots")
    args = parser.parse_args()
    build(args.workbook, args.out)
