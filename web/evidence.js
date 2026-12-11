import { esc, money, labels } from './views.js';
const dl = pairs => '<dl>'+pairs.filter(([,v])=>v!==null&&v!==undefined).map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>';
function receipts(rows) {
  return rows.length ? rows.map(r=>dl([['Payment ID',r.payment_id],['Bank reference',r.bank_ref],['Received',r.received_on],['Amount',money(r.amount_paise)],['Counted in balance',r.included===undefined?null:r.included?'Yes':'Duplicate posting']])).join('') : '<p class="sub">No payments posted by this date.</p>';
}
function invoice(r) {
  return dl([['Invoice',r.invoice_no],['Posting ID',r.invoice_id],['Customer',r.customer_name],['Issued',r.issued_on],['Due',r.due_on]])+
    '<h3>Invoice lines</h3>'+r.lines.map(l=>'<div class="block">'+dl([['Product',l.product_name],['Pack',l.trade_pack],['Dispatch',l.dispatch_no+' / '+l.dispatch_line_id],['Lot',l.lot_id],['Packs billed',l.packs_billed],['Billed rate',money(l.billed_rate_paise)],['Line total',money(l.line_total_paise)]])+'</div>').join('')+
    '<h3>Bank receipts</h3>'+receipts(r.payments);
}
function shipment(r) {
  return dl([['Product',r.product_name],['Food category',r.food_category],['Trade pack',r.trade_pack],['Dispatch',r.dispatch_no+' / '+r.dispatch_line_id],['Dispatched on',r.dispatched_on],['Warehouse',r.warehouse_name],['Supplier',r.supplier_name],['Lot',r.lot_id],['Packs sent',r.packs_sent],['Agreed pack rate',money(r.agreed_paise)]])+
    '<h3>Invoice postings</h3>'+(r.invoice_lines.length?r.invoice_lines.map(l=>dl([['Invoice',l.invoice_no],['Line ID',l.line_id],['Packs billed',l.packs_billed],['Billed pack rate',money(l.billed_rate_paise)],['Counted',l.included?'Yes':'Duplicate posting']])).join(''):'<p class="sub">No matching invoice line.</p>');
}
export function detail(row, response) {
  if (row.kind==='model_review') {
    const names={packs_billed:'Packs billed',sku_count:'Distinct products',mean_pack_price_inr:'Mean pack price (₹)'};
    return '<h2>'+esc(row.invoice_no)+'</h2><p class="sub">Model review · '+esc(row.customer_name)+'</p><h3>Invoice profile</h3>'+
      '<div class="scroll"><table><thead><tr><th>Feature</th><th>Invoice</th><th>Baseline median</th></tr></thead><tbody>'+
      row.comparisons.map(c=>'<tr><td>'+esc(names[c.feature]||c.feature)+'</td><td>'+esc(c.observed)+'</td><td>'+esc(c.baseline_median)+'</td></tr>').join('')+
      '</tbody></table></div><h3>Source invoice</h3>'+invoice(response);
  }
  const r=response.evidence;
  let source;
  switch(row.rule_id) {
    case 'duplicate-invoice': source='<h3>First posting</h3>'+invoice(r.first)+'<h3>Repeated posting</h3>'+invoice(r.repeated);break;
    case 'duplicate-payment': source=receipts(r.payments);break;
    case 'overdue-balance': source=invoice(r);break;
    default: source=shipment(r);
  }
  return '<h2>'+esc(labels[row.rule_id])+'</h2><p class="sub">'+esc(row.document_no)+' · '+esc(row.customer_name)+'</p><h3>Calculation</h3><p>'+esc(row.explanation)+'</p>'+
    dl([['Expected',money(row.expected_paise)],['Recorded',money(row.recorded_paise)],['Difference (expected − recorded)',money(row.difference_paise)]])+'<h3>Source records</h3>'+source;
}
