-- Take one commercial posting per customer/invoice number, matching Part 2's ordering.
WITH posted AS (
  SELECT i.*, ROW_NUMBER() OVER (
    PARTITION BY customer_id, invoice_no ORDER BY issued_on, invoice_id
  ) AS posting_no
  FROM invoices i WHERE issued_on <= ?
)
SELECT i.invoice_id, i.invoice_no, i.issued_on, i.due_on, i.customer_id, c.customer_name,
       SUM(b.packs_billed) AS packs_billed, COUNT(DISTINCT lot.sku) AS sku_count,
       SUM(b.packs_billed*b.billed_rate_paise) AS billed_paise
FROM posted i JOIN invoice_lines b ON b.invoice_id=i.invoice_id
JOIN dispatches d ON d.dispatch_line_id=b.dispatch_line_id
JOIN receipts lot ON lot.lot_id=d.lot_id JOIN customers c ON c.customer_id=i.customer_id
WHERE i.posting_no=1
GROUP BY i.invoice_id, i.invoice_no, i.issued_on, i.due_on, i.customer_id, c.customer_name
ORDER BY i.issued_on, i.invoice_id
