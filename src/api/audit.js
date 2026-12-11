import { auditSql } from './database.js';

export const sampleDate = '2026-12-11';
export const rules = {
  'duplicate-invoice': 'Additional posting with the same buyer and commercial invoice number',
  'duplicate-payment': 'Additional payment with the same invoice, bank reference and amount',
  'rate-mismatch': 'Billed packs × (agreed rate − billed rate)',
  'quantity-mismatch': '(Dispatched packs − billed packs across invoices) × agreed pack rate',
  'unbilled-dispatch': 'Dispatched packs × agreed rate when no invoice line exists',
  'overdue-balance': 'Invoice value − distinct receipts posted through the reporting date',
};

export async function findings(query, asOf) {
  const rows = await query(auditSql, [asOf]);
  return rows.map(row => ({
    ...row,
    difference_paise: row.expected_paise - row.recorded_paise,
    amount_paise: Math.abs(row.expected_paise - row.recorded_paise),
    explanation: rules[row.rule_id],
  }));
}

export function summarize(rows) {
  const byRule = Object.fromEntries(Object.keys(rules).map(id => [id, { count: 0, amount_paise: 0 }]));
  for (const row of rows) {
    const group = byRule[row.rule_id];
    group.count++;
    group.amount_paise += row.amount_paise;
    if (!Number.isSafeInteger(group.amount_paise)) throw new RangeError('Summary exceeds integer precision.');
  }
  return { finding_count: rows.length, by_rule: byRule };
}

const lineTrace = `
 SELECT d.dispatch_line_id,d.dispatch_no,d.dispatched_on,d.packs_sent,d.customer_id,d.rate_id,
        r.agreed_paise,l.lot_id,l.supplier_bill,w.warehouse_name,s.supplier_name,
        k.sku,k.product_name,k.food_category,k.trade_pack
 FROM dispatches d JOIN receipts l ON l.lot_id=d.lot_id JOIN rates r ON r.rate_id=d.rate_id
 JOIN warehouses w ON l.warehouse_id=w.warehouse_id JOIN suppliers s ON s.supplier_id=l.supplier_id
 JOIN products k ON k.sku=l.sku`;

export async function invoice(query, id, asOf) {
  const [header] = await query(`SELECT i.*,c.customer_name FROM invoices i JOIN customers c ON c.customer_id=i.customer_id
    WHERE i.invoice_id=? AND i.issued_on<=?`, [id, asOf]);
  if (!header) return null;
  const lines = await query(`SELECT t.*,b.line_id,b.packs_billed,b.billed_rate_paise,
    b.packs_billed*b.billed_rate_paise AS line_total_paise FROM (${lineTrace}) t
    JOIN invoice_lines b ON b.dispatch_line_id=t.dispatch_line_id WHERE b.invoice_id=? ORDER BY b.line_id`, [id]);
  const payments = await query(`SELECT * FROM payments WHERE invoice_id=? AND received_on<=?
    ORDER BY received_on,payment_id`, [id, asOf]);
  return { ...header, lines, payments };
}

async function dispatch(query, id, asOf) {
  const [record] = await query(`${lineTrace} WHERE d.dispatch_line_id=?`, [id]);
  const postings = await query(`SELECT b.*,i.invoice_no,i.issued_on,
    CASE WHEN EXISTS (SELECT 1 FROM invoices other WHERE other.customer_id=i.customer_id
      AND other.invoice_no=i.invoice_no AND (other.issued_on<i.issued_on OR
      (other.issued_on=i.issued_on AND other.invoice_id<i.invoice_id))) THEN 0 ELSE 1 END AS included
    FROM invoice_lines b JOIN invoices i ON i.invoice_id=b.invoice_id
    WHERE b.dispatch_line_id=? AND i.issued_on<=? ORDER BY i.issued_on,i.invoice_id,b.line_id`, [id, asOf]);
  return { ...record, invoice_lines: postings };
}

export async function evidence(query, row, asOf) {
  switch (row.rule_id) {
    case 'duplicate-invoice':
      return { first: await invoice(query, row.related_id, asOf), repeated: await invoice(query, row.source_id, asOf) };
    case 'duplicate-payment': {
      const payments = await query('SELECT * FROM payments WHERE payment_id IN (?,?) ORDER BY received_on,payment_id',
        [row.related_id, row.source_id]);
      return { payments };
    }
    case 'overdue-balance': {
      const record = await invoice(query, row.source_id, asOf);
      const seen = new Set();
      for (const p of record.payments) {
        const key = JSON.stringify([p.bank_ref, p.amount_paise]);
        p.included = !seen.has(key);
        seen.add(key);
      }
      return record;
    }
    case 'rate-mismatch':
      return dispatch(query, row.related_id, asOf);
    default:
      return dispatch(query, row.source_id, asOf);
  }
}
