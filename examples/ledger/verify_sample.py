"""Regression checks for the shipped, fixed sample. No external packages required."""
import sqlite3
from pathlib import Path


def verify_sample(db):
    def check(sql, expected):
        result = db.execute(sql).fetchall()
        if result != expected:
            raise AssertionError(f"Expected {expected!r}, got {result!r} for {sql}")

    check("SELECT COUNT(*), COUNT(DISTINCT food_category) FROM products", [(24, 9)])
    check("SELECT COUNT(*), SUM(billed_paise), SUM(paid_paise), SUM(balance_paise) FROM invoice_balances",
          [(240, 1910906299, 1676671593, 234234706)])
    check("""
      SELECT s.supplier_name, l.lot_id, w.city, p.product_name, p.trade_pack, c.customer_name,
             r.agreed_paise, d.packs_sent, b.packs_billed, b.billed_rate_paise
      FROM invoice_lines b JOIN dispatches d USING (dispatch_line_id) JOIN receipts l USING (lot_id)
      JOIN products p ON p.sku=l.sku JOIN suppliers s USING (supplier_id)
      JOIN warehouses w USING (warehouse_id) JOIN customers c USING (customer_id) JOIN rates r USING (rate_id)
      WHERE b.invoice_id='I0001'
    """, [('Orchard Food Supply','LOT0001','Delhi','Basmati rice','25 kg sack','Orchard Markets',
           215000,20,20,215000)])
    check("SELECT bank_ref, received_on, amount_paise FROM payments WHERE invoice_id='I0001' ORDER BY payment_id",
          [('UTR-0001A','2026-09-06',2150000), ('UTR-0001B','2026-09-10',2150000)])
    check("SELECT balance_paise FROM invoice_balances WHERE invoice_id='I0001'", [(0,)])
    check("""SELECT b.packs_billed*(r.agreed_paise-b.billed_rate_paise) FROM invoice_lines b
             JOIN dispatches d USING (dispatch_line_id) JOIN rates r USING (rate_id)
             WHERE d.dispatch_line_id='D0002'""", [(16000,)])
    check("""SELECT (d.packs_sent-b.packs_billed)*b.billed_rate_paise FROM invoice_lines b
             JOIN dispatches d USING (dispatch_line_id) WHERE d.dispatch_line_id='D0005'""", [(483060,)])
    check("SELECT invoice_no, COUNT(*) FROM invoices GROUP BY invoice_no HAVING COUNT(*)>1", [('NB-0004',2)])
    check("SELECT bank_ref, COUNT(*) FROM payments GROUP BY bank_ref HAVING COUNT(*)>1", [('UTR-0005',2)])
    check("SELECT paid_paise,balance_paise,due_on FROM invoice_balances WHERE invoice_id='I0006'",
          [(0,8406505,'2026-09-17')])
    check("""SELECT COUNT(*),COUNT(b.line_id) FROM dispatches d LEFT JOIN invoice_lines b USING(dispatch_line_id)
             WHERE d.dispatch_no='DN0017'""", [(4,0)])
    check("PRAGMA foreign_key_check", [])
    check("PRAGMA integrity_check", [('ok',)])


if __name__ == "__main__":
    file = Path(__file__).with_name("Food_Trading.sqlite3").resolve()
    with sqlite3.connect(file.as_uri() + "?mode=ro", uri=True) as db:
        verify_sample(db)
    print("Passed: totals, lot-to-payment trace, six seeded exceptions, foreign keys and database integrity.")
