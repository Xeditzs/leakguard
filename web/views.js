export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const icon = name => `<svg class="ico" aria-hidden="true"><use href="/ui/icons.svg#${name}"/></svg>`;
const inr = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2});
export const money = paise => inr.format(paise / 100);
export const labels = {
  'rate-mismatch':'Rate mismatch','quantity-mismatch':'Quantity mismatch','unbilled-dispatch':'Unbilled dispatch',
  'duplicate-invoice':'Duplicate invoice','duplicate-payment':'Duplicate payment','overdue-balance':'Overdue balance',
};
export const pages = {
  overview:['Overview','LayoutDashboard','Audit overview','Financial exceptions and review activity across your ledger.'],
  findings:['Audit findings','ClipboardList','Audit findings','Search the rule checks and inspect the records behind each exception.'],
  alerts:['Model alerts','ScanLine','Model alerts','Review invoices with unusual trading patterns.'],
  books:['Workbooks','Database','Workbooks','Import a food-trading ledger or switch the active data source.'],
};
export const order = Object.keys(labels);
export const rowKey = row => row.kind === 'model_review' ? 'model:'+row.invoice_id : row.rule_id+':'+row.source_id;
export function ordered(report) {
  return [...report.financial.findings].sort((a,b) => order.indexOf(a.rule_id)-order.indexOf(b.rule_id) || b.amount_paise-a.amount_paise);
}
const pill = rule => `<span class="pill ${rule === 'overdue-balance'?'gold':rule.includes('duplicate')?'gray':rule === 'unbilled-dispatch'?'teal':''}">${esc(labels[rule])}</span>`;
function card(label,value,caption,symbol,color,featured=false) {
  return `<article class="card ${featured?'featured':''}"><div class="cardlabel"><span class="tile ${color}">${icon(symbol)}</span>${label}</div><b class="number">${value}</b><small>${caption}</small></article>`;
}
function aging(buckets) {
  const data = Object.entries(buckets), max = Math.max(1,...data.map(([,v])=>v.amount_paise / 100));
  const unit = 10 ** Math.floor(Math.log10(max));
  const cap = Math.ceil(max / unit) * unit;
  const bottom=135, height=100, left=58, right=442;
  const short = n => n>=1e7 ? (n/1e7).toLocaleString('en-IN',{maximumFractionDigits:1})+'Cr' : n>=1e5 ? (n/1e5).toLocaleString('en-IN',{maximumFractionDigits:1})+'L' : n>=1e3 ? (n/1e3).toLocaleString('en-IN',{maximumFractionDigits:1})+'k' : n.toFixed(0);
  const grid=[0,1,2,3].map(i=>{
    const y=bottom-i*height/3;
    return `<line x1="${left}" x2="${right}" y1="${y}" y2="${y}" stroke="#e9e7f0" stroke-dasharray="3 4"/><text text-anchor="end" x="49" y="${y+4}">₹${short(i*cap/3)}</text>`;
  }).join('');
  const bars=data.map(([band,item],i)=>{
    const value=item.amount_paise/100, h=value/cap*height, x=left+26+i*96;
    return `<g><title>${esc(band)} days: ${money(item.amount_paise)}, ${item.count} invoices</title><rect x="${x}" y="${bottom-h}" width="42" height="${h}" rx="4" fill="${['#9f91df','#7a68cd','#b0a4e7','#d1c7ee'][i]}"/><text class="val" text-anchor="middle" x="${x+21}" y="${bottom-h-7}">₹${short(value)}</text><text text-anchor="middle" x="${x+21}" y="155">${esc(band)} days</text></g>`;
  }).join('');
  return `<section class="panel"><div class="sectionhead"><h2>Receivables aging</h2><span class="mini">INR</span></div><p class="sub">Outstanding balance by days overdue</p><svg class="plot" role="img" aria-label="Overdue balance by age bracket" viewBox="0 0 450 162">${grid}${bars}</svg></section>`;
}
function mix(report) {
  const buckets=[['Unbilled dispatch','unbilled-dispatch','#7563c7'],['Quantity mismatch','quantity-mismatch','#b3a6e4'],['Rate mismatch','rate-mismatch','#e6b469']];
  const groups=report.financial.by_rule;
  const total=buckets.reduce((s,[,k])=>s+groups[k].amount_paise,0);
  const count=buckets.reduce((s,[,k])=>s+groups[k].count,0);
  let offset=0;
  const arcs=buckets.map(([,k,color])=>{
    const pct=total?100*groups[k].amount_paise/total:0;
    const arc=`<circle cx="75" cy="75" r="57" pathLength="100" fill="none" stroke="${color}" stroke-width="17" stroke-dasharray="${pct} ${100-pct}" stroke-dashoffset="${-offset}" transform="rotate(-90 75 75)"/>`;
    offset+=pct;return pct?arc:'';
  }).join('');
  const legend=buckets.map(([name,k,color])=>`<div class="legend"><i class="dot" style="background:${color}"></i>${name}<b>${(total?groups[k].amount_paise/total*100:0).toFixed(1)}%</b></div>`).join('');
  return `<section class="panel"><h2>Billing exceptions</h2><p class="sub">Share of the absolute billing discrepancy</p><div class="breakdown"><svg class="donut" viewBox="0 0 150 150" role="img" aria-label="${count} billing exceptions"><circle cx="75" cy="75" r="57" fill="none" stroke="#f0edf6" stroke-width="17"/>${arcs}<text x="75" y="76" text-anchor="middle">${count}</text><text class="caption" x="75" y="93" text-anchor="middle">Findings</text></svg><div class="legendlist">${legend}</div></div></section>`;
}
export function overview(report) {
  const f=report.financial,s=report.screening;
  return `<div class="cards">${card('Net billing gap',money(f.billing.net_billing_gap_paise),'Agreed value less billed','Coins','',true)}${card('Overdue balance',money(f.by_rule['overdue-balance'].amount_paise),f.by_rule['overdue-balance'].count+' overdue invoices','Clock3','amber')}${card('Audit findings',f.finding_count,'Across 6 audit rules','ListChecks','blue')}${card('Model alerts',s.alert_count,s.model.scored_invoices+' invoices screened','ScanLine','green')}</div><div class="charts">${aging(f.overdue_by_days)}${mix(report)}</div>`;
}
export function table(rows, model, review, empty='No matching records.') {
  if (!rows.length) return `<p class="empty">${esc(empty)}</p>`;
  const head = model?['Invoice','Customer','Score','Review status','Invoice value']:['Finding','Document','Customer','Review status','Amount'];
  const body=rows.map((r,i)=>{
    const state=review(rowKey(r)).status;
    const cells=model?`<td class="doc">${esc(r.invoice_no)}</td><td>${esc(r.customer_name)}</td><td>${r.anomaly_score.toFixed(3)}</td>`:
      `<td>${pill(r.rule_id)}</td><td class="doc">${esc(r.document_no)}</td><td>${esc(r.customer_name)}</td>`;
    return `<tr data-index="${i}">${cells}<td>${esc(state)}</td><td class="amount">${money(model?r.invoice_value_paise:r.amount_paise)}</td><td><button type="button" class="openbtn" aria-label="Inspect ${esc(r.invoice_no||r.document_no)}">${icon('ChevronRight')}</button></td></tr>`;
  }).join('');
  return `<div class="scroll"><table><thead><tr>${head.map((h,i)=>`<th class="${i===4?'amount':''}">${h}</th>`).join('')}<th aria-label="Details"></th></tr></thead><tbody>${body}</tbody></table></div>`;
}
