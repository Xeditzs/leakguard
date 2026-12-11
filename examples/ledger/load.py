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


def read_register(sheet, columns):
    headers = [c.value for c in sheet[5]][1:]
    expected = [c.replace("_paise", "_inr") for c in columns]
    if sheet.title == "invoice_lines":
        expected.append("line_total_inr")
    if headers != expected:
        raise ValueError(f"{sheet.title}: expected columns {expected}, got {headers}")
    for number, row in enumerate(sheet.iter_rows(min_row=6, min_col=2, values_only=True), 6):
        if all(v is None for v in row):
            continue
        converted = []
        for column, value in zip(columns, row):
            if value is None:
                raise ValueError(f"{sheet.title}, row {number}: missing {column}")
            if column.endswith("_paise"):
                value = paise(value)
            elif isinstance(value, (date, datetime)):
                value = value.strftime("%Y-%m-%d")
            converted.append(value)
        if sheet.title == "invoice_lines" and paise(row[-1]) != converted[-2] * converted[-1]:
            raise ValueError(f"Check the line amount on row {number}. Recalculate and save the workbook.")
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
    cached = [row[0] for row in overview.iter_rows(min_row=6, max_row=11, min_col=3, max_col=3, values_only=True)]
    expected = (cached[0], *map(paise, cached[1:4]))
    if balances != expected or any(cached[pos] != db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
                                   for pos, table in [(4, "products"), (5, "receipts")]):
        raise ValueError("The Excel overview and the database totals differ. Recalculate and save the workbook.")
    return balances


def build(workbook_path, destination):
    schema = (ROOT / "schema.sql").read_text()
    book = load_workbook(workbook_path, read_only=True, data_only=True)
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
                        records = list(read_register(book[table], columns))
                        if not records:
                            raise ValueError(f"Empty register: {table}")
                        prefix = f"INSERT INTO {table} ({', '.join(columns)}) VALUES "
                        db.executemany(prefix + "(" + ", ".join("?" for _ in columns) + ")", records)
                        for offset in range(0, len(records), 200):
                            values = ["(" + ", ".join(map(literal, record)) + ")" for record in records[offset:offset+200]]
                            sql.write(prefix + "\n" + ",\n".join(values) + ";\n")
                    totals = verify(db, book["Overview"])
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workbook", type=Path, default=ROOT / "Food_Trading.xlsx")
    parser.add_argument("--out", type=Path, default=ROOT, help="Directory for the two generated snapshots")
    args = parser.parse_args()
    build(args.workbook, args.out)
