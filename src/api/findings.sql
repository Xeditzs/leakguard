-- One row per exception. All event dates are capped before ranking or aggregation.
WITH cutoff AS (SELECT ? AS as_of),
posted AS (
  SELECT i.*, COUNT(*) OVER (PARTITION BY customer_id, invoice_no) AS group_size,
         ROW_NUMBER() OVER (PARTITION BY customer_id, invoice_no ORDER BY issued_on, invoice_id) AS posting_no,
         FIRST_VALUE(invoice_id) OVER (PARTITION BY customer_id, invoice_no ORDER BY issued_on, invoice_id) AS first_id
  FROM invoices i CROSS JOIN cutoff WHERE i.issued_on <= cutoff.as_of
),
receipts_ranked AS (
  SELECT p.*,
         ROW_NUMBER() OVER (PARTITION BY p.invoice_id, bank_ref, amount_paise ORDER BY received_on, payment_id) AS posting_no,
         FIRST_VALUE(payment_id) OVER (PARTITION BY p.invoice_id, bank_ref, amount_paise ORDER BY received_on, payment_id) AS first_id
  FROM payments p JOIN posted i ON i.invoice_id=p.invoice_id CROSS JOIN cutoff WHERE p.received_on <= cutoff.as_of
),
billed AS (
  SELECT l.invoice_id, SUM(l.packs_billed*l.billed_rate_paise) AS total_paise
  FROM invoice_lines l JOIN posted i ON i.invoice_id=l.invoice_id GROUP BY l.invoice_id
),
paid AS (
  SELECT invoice_id, SUM(amount_paise) AS total_paise FROM receipts_ranked WHERE posting_no=1 GROUP BY invoice_id
),
ship AS (
  SELECT d.*, r.agreed_paise FROM dispatches d JOIN rates r ON d.rate_id=r.rate_id
  CROSS JOIN cutoff WHERE d.dispatched_on <= cutoff.as_of
),
canonical_lines AS (
  SELECT l.*, i.invoice_no FROM invoice_lines l JOIN posted i ON i.invoice_id=l.invoice_id WHERE i.posting_no=1
),
pack_totals AS (
  SELECT dispatch_line_id, SUM(packs_billed) AS billed_packs FROM canonical_lines GROUP BY dispatch_line_id
),
findings AS (
  SELECT 'duplicate-invoice' AS rule_id, i.invoice_id AS source_id, i.customer_id, i.invoice_no AS document_no,
         i.first_id AS related_id, 0 AS expected_paise, b.total_paise AS recorded_paise
  FROM posted i JOIN billed b ON b.invoice_id=i.invoice_id WHERE i.posting_no>1
  UNION ALL
  SELECT 'duplicate-payment', p.payment_id, i.customer_id, p.bank_ref, p.first_id, 0, p.amount_paise
  FROM receipts_ranked p JOIN posted i ON i.invoice_id=p.invoice_id WHERE p.posting_no>1
  UNION ALL
  SELECT 'rate-mismatch', l.line_id, d.customer_id, l.invoice_no, d.dispatch_line_id,
         l.packs_billed*d.agreed_paise, l.packs_billed*l.billed_rate_paise
  FROM canonical_lines l JOIN ship d ON l.dispatch_line_id=d.dispatch_line_id
  WHERE l.billed_rate_paise<>d.agreed_paise
  UNION ALL
  SELECT CASE WHEN q.billed_packs IS NULL THEN 'unbilled-dispatch' ELSE 'quantity-mismatch' END,
         d.dispatch_line_id, d.customer_id, d.dispatch_no, d.rate_id,
         d.packs_sent*d.agreed_paise, COALESCE(q.billed_packs,0)*d.agreed_paise
  FROM ship d LEFT JOIN pack_totals q ON q.dispatch_line_id=d.dispatch_line_id
  WHERE d.packs_sent<>COALESCE(q.billed_packs,0)
  UNION ALL
  SELECT 'overdue-balance', i.invoice_id, i.customer_id, i.invoice_no, i.invoice_id,
         b.total_paise, COALESCE(p.total_paise,0)
  FROM posted i JOIN billed b ON i.invoice_id=b.invoice_id LEFT JOIN paid p ON i.invoice_id=p.invoice_id
  CROSS JOIN cutoff WHERE i.group_size=1 AND i.due_on<cutoff.as_of AND b.total_paise>COALESCE(p.total_paise,0)
)
SELECT f.*, c.customer_name FROM findings f JOIN customers c ON c.customer_id=f.customer_id
ORDER BY rule_id, source_id
