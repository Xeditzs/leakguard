"""Convert a dated LeakGuard analysis snapshot and its review annotations to Excel."""
import json
import re
import sys
from datetime import date
from decimal import Decimal

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

MONEY = '"₹"#,##0.00;[Red]("₹"#,##0.00);"-"'
ILLEGAL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
RULES = {
    "rate-mismatch": "Rate mismatch", "quantity-mismatch": "Quantity mismatch",
    "unbilled-dispatch": "Unbilled dispatch", "duplicate-invoice": "Duplicate invoice",
    "duplicate-payment": "Duplicate payment", "overdue-balance": "Overdue balance",
}


def rupees(paise):
    return Decimal(paise) / 100


def write_row(sheet, row, values):
    for col, value in enumerate(values, 1):
        cell = sheet.cell(row, col)
        if isinstance(value, str):
            cell.value = ILLEGAL.sub("", value)
            cell.data_type = "s"
        else:
            cell.value = value


def register(book, name, headers, widths, rows, amounts=()):
    sheet = book.create_sheet(name)
    sheet.sheet_view.showGridLines = False
    write_row(sheet, 1, headers)
    for column, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(column)].width = width
        cell = sheet.cell(1, column)
        cell.font = Font(name="Calibri", bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="51447C")
    sheet.row_dimensions[1].height = 24
    for number, values in enumerate(rows, 2):
        write_row(sheet, number, values)
        for column in amounts:
            sheet.cell(number, column).number_format = MONEY
    sheet.freeze_panes = "B2"
    if name != "Summary":
        sheet.auto_filter.ref = sheet.dimensions
    return sheet


def export(payload):
    report = payload["report"]
    reviews = payload["reviews"]
    finance, screening = report["financial"], report["screening"]
    book = Workbook()
    book.remove(book.active)
    book.properties.title = "LeakGuard audit report"

    def annotation(key):
        entry = reviews.get(key, {})
        return entry.get("status", "Open"), entry.get("note", "")

    summary = register(book, "Summary", ["Audit overview", "Value"], [36, 52], [
        ["Workbook", payload["source_name"]], ["Reporting date", date.fromisoformat(report["as_of"])],
        ["Net billing gap", rupees(finance["billing"]["net_billing_gap_paise"])],
        ["Overdue balance", rupees(finance["by_rule"]["overdue-balance"]["amount_paise"])],
        ["SQL findings", finance["finding_count"]], ["Model alerts", screening["alert_count"]],
        ["Invoices used for model baseline", screening["model"]["training_invoices"]],
        ["Later invoices screened", screening["model"]["scored_invoices"]],
        ["Model status", screening["model"]["status"].replace("_", " ")],
    ])
    for address in ("B4", "B5"):
        summary[address].number_format = MONEY

    rows = []
    for item in finance["findings"]:
        rule = item["rule_id"]
        rows.append([RULES[rule], item["source_id"], item["document_no"], item["related_id"],
                     item["customer_name"], rupees(item["expected_paise"]), rupees(item["recorded_paise"]),
                     rupees(item["difference_paise"]), rupees(item["amount_paise"]), item["explanation"],
                     *annotation(rule + ":" + item["source_id"])])
    findings = register(book, "Audit findings", ["Rule", "Source ID", "Document", "Related ID", "Customer",
        "Expected (₹)", "Recorded (₹)", "Difference (₹)", "Amount under review (₹)", "Calculation",
        "Review status", "Review notes"], [23, 16, 19, 18, 28, 21, 21, 21, 28, 74, 17, 48], rows, [6, 7, 8, 9])

    alert_rows = []
    comparison_rows = []
    for alert in screening["alerts"]:
        alert_rows.append([alert["invoice_no"], alert["invoice_id"], date.fromisoformat(alert["issued_on"]),
                           alert["customer_name"], rupees(alert["invoice_value_paise"]), alert["anomaly_score"],
                           *annotation("model:" + alert["invoice_id"])])
        for metric in alert["comparisons"]:
            comparison_rows.append([alert["invoice_no"], metric["feature"], metric["observed"],
                                    metric["baseline_median"], metric["baseline_q1"], metric["baseline_q3"]])
    alerts = register(book, "Model alerts", ["Invoice", "Posting ID", "Issued", "Customer", "Invoice value (₹)",
        "Model score", "Review status", "Review notes"], [18, 16, 16, 28, 22, 16, 18, 48], alert_rows, [5])
    register(book, "Model comparisons", ["Invoice", "Feature", "Observed", "Baseline median", "Baseline Q1",
        "Baseline Q3"], [18, 29, 17, 19, 18, 18], comparison_rows)
    register(book, "Receivables aging", ["Days overdue", "Invoice count", "Outstanding (₹)"], [20, 20, 24],
             [[k, v["count"], rupees(v["amount_paise"])] for k, v in finance["overdue_by_days"].items()], [3])
    for sheet in (findings, alerts):
        for row in range(2, sheet.max_row + 1):
            sheet.cell(row, sheet.max_column).alignment = Alignment(wrap_text=True, vertical="top")
    return book


if __name__ == "__main__":
    export(json.load(sys.stdin)).save(sys.stdout.buffer)
