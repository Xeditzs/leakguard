// Build the fictional Northbridge Foods source workbook. Requires @oai/artifact-tool.
import fs from 'node:fs/promises';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

const output = process.argv[2] || 'Food_Trading.xlsx';
const workbook = Workbook.create();
const summary = workbook.worksheets.add('Overview');
const catalog = [
  ['Basmati rice','Grains','25 kg sack',2150], ['Sona masoori rice','Grains','25 kg sack',1375],
  ['Rolled oats','Grains','12 × 1 kg case',1020], ['Maize grain','Grains','50 kg sack',1450],
  ['Chana dal','Pulses','25 kg sack',1975], ['Toor dal','Pulses','25 kg sack',2840],
  ['Rajma','Pulses','20 kg sack',2180], ['Green moong','Pulses','25 kg sack',2390],
  ['Mustard oil','Edible oils','15 L tin',2195], ['Sunflower oil','Edible oils','12 × 1 L case',1570],
  ['Groundnut oil','Edible oils','15 L tin',2490], ['Turmeric powder','Spices','20 × 500 g case',1550],
  ['Cumin seeds','Spices','10 kg sack',2450], ['Coriander powder','Spices','20 × 500 g case',1220],
  ['Tea leaves','Beverages','24 × 250 g case',1580], ['Mango drink','Beverages','24 × 250 mL case',398],
  ['Salted biscuits','Packaged foods','48 × 100 g case',625], ['Dry pasta','Packaged foods','20 × 500 g case',835],
  ['Tomato puree','Canned foods','24 × 400 g case',895], ['Canned sweet corn','Canned foods','24 × 400 g case',1140],
  ['Granulated sugar','Sweeteners','50 kg sack',2200], ['Jaggery','Sweeteners','20 kg carton',1175],
  ['Almond kernels','Dry fruits','10 kg carton',6780], ['Raisins','Dry fruits','10 kg carton',2680],
];
const cities = ['Delhi','Ludhiana','Jaipur','Lucknow'];
const channels = ['Retail chain','Distributor','Food service'];
const prefixes = ['Orchard','Maple','Brookside','Greenway','Cedar','Eastgate','Westfield','Lakeview'];
const id = (prefix, n) => prefix + String(n).padStart(4, '0');
const day = n => new Date(Date.UTC(2026, 8, 1 + n));
const rows = {};
function sheet(name, headers) { rows[name] = { headers: headers.split(' '), data: [] }; return rows[name].data; }
const suppliers = sheet('suppliers','supplier_id supplier_name city');
const products = sheet('products','sku product_name food_category trade_pack');
const warehouses = sheet('warehouses','warehouse_id warehouse_name city');
const customers = sheet('customers','customer_id customer_name channel city credit_days');
const rates = sheet('rates','rate_id sku channel valid_from valid_to agreed_inr');
const receipts = sheet('receipts','lot_id supplier_id supplier_bill sku warehouse_id received_on packs_received cost_inr');
const dispatches = sheet('dispatches','dispatch_line_id dispatch_no customer_id lot_id rate_id dispatched_on packs_sent');
const invoices = sheet('invoices','invoice_id invoice_no customer_id issued_on due_on');
const lines = sheet('invoice_lines','line_id invoice_id dispatch_line_id packs_billed billed_rate_inr');
const payments = sheet('payments','payment_id invoice_id bank_ref received_on amount_inr');
for (let i=0; i<8; i++) suppliers.push([id('S', i+1), prefixes[i]+' Food Supply', cities[i%4]]);
for (let i=0; i<3; i++) warehouses.push([id('W',i+1),cities[i]+' Distribution Centre',cities[i]]);
for (let i=0; i<24; i++) customers.push([id('C',i+1),prefixes[Math.floor(i/3)]+' '+['Markets','Distribution','Catering'][i%3],channels[i%3],cities[i%4],[21,30,15][i%3]]);
for (const [i, [name, category, pack, price]] of catalog.entries()) {
  const sku = id('F', i+1);
  products.push([sku,name,category,pack]);
  for (let w=0; w<3; w++) receipts.push([id('LOT',receipts.length+1),suppliers[i%8][0],id('PB',receipts.length+1),sku,warehouses[w][0],day(-5+w),1200,Math.round(price*83)/100]);
  for (let j=0; j<3; j++) for (let period=0; period<2; period++)
    rates.push([id('R',rates.length+1),sku,channels[j],day(period ? 61 : 0),day(period ? 121 : 60),Math.round(price*[100,94,97][j]*(period ? 1.03 : 1))/100]);
}
let state = 2367;
function pick(n) {state = (Math.imul(1664525,state)+1013904223)>>>0; return Math.floor(state/4294967296*n);}
function addPayment(invoice, ref, when, paise) {
  payments.push([id('PAY',payments.length+1),invoice,ref,day(when),paise/100]);
}
for (let n=1; n<=240; n++) {
  const d = Math.floor((n-1)*90/240), cust = customers[n===1 ? 0 : pick(24)];
  const inv = id('I',n), shipment=id('DN',n), bill=id('NB-',n);
  let total = 0;
  const count = n===1 ? 1 : 1+pick(4);
  for (let j=0; j<count; j++) {
    const k=n===1 ? 0 : pick(catalog.length), lot=receipts[k*3+pick(3)];
    const contract=rates[k*6+channels.indexOf(cust[2])*2+Number(d>=61)];
    const qty=n===1 ? 20 : 3+pick(30);
    const dispatch=id('D',dispatches.length+1);
    dispatches.push([dispatch,shipment,cust[0],lot[0],contract[0],day(d),qty]);
    if (n===17) continue;
    const billedQty=qty-(n===3 && j===0 ? 2 : 0);
    const rate=Math.round(100*contract[5])-(n===2 && j===0 ? 1000 : 0);
    total+=billedQty*rate;
    lines.push([id('L',lines.length+1),inv,dispatch,billedQty,rate/100]);
  }
  if (n===17) continue;
  invoices.push([inv,bill,cust[0],day(d),day(d+cust[4])]);
  if (n===6 || n%11===0) continue;
  const pday=Math.min(d+5,101), ref=id('UTR-',n);
  if (n===1 || n%7===0) {
    const first=Math.floor(total/2);
    addPayment(inv,ref+'A',pday,first);
    if (n===1 || n%14===0) addPayment(inv,ref+'B',Math.min(pday+4,101),total-first);
  } else {
    addPayment(inv,ref,pday,total);
    if (n===5) addPayment(inv,ref,pday,total);
  }
  if (n===4) {
    const copy=id('I',241);
    invoices.push([copy,bill,cust[0],day(d),day(d+cust[4])]);
    for (const row of lines.filter(x=>x[1]===inv))
      lines.push([id('L',lines.length+1),copy,...row.slice(2)]);
  }
}

const titleCase = name => name.replaceAll('_',' ').replace(/^./, c=>c.toUpperCase());
function heading(s, title, width) {
  s.showGridLines=false;
  s.getRange('A1').format.columnWidth=2.832;
  const row=s.getRangeByIndexes(1,1,1,width);
  row.format.borders={bottom:{style:'thin',color:'#92ADBB'}};
  s.getRange('B2').values=[[title]];
  s.getRange('B2').format.font={name:'Helvetica Neue',bold:true,size:14,color:'#233B50'};
  s.getRange('B3').values=[[s.name]];
  s.getRange('B3').format.font={name:'Helvetica Neue',size:10,color:'#336B87'};
}
for (const [name,{headers,data}] of Object.entries(rows)) {
  const s=workbook.worksheets.add(name);
  const calc=name==='invoice_lines';
  const labels=calc ? [...headers,'line_total_inr'] : headers;
  heading(s,titleCase(name),labels.length);
  const block=s.getRangeByIndexes(4,1,data.length+1,labels.length);
  block.format.font={name:'Helvetica Neue',size:10};
  s.getRangeByIndexes(4,1,1,labels.length).values=[labels];
  s.getRangeByIndexes(5,1,data.length,headers.length).values=data;
  if (calc) s.getRangeByIndexes(5,headers.length+1,data.length,1).formulas=data.map((_,i)=>[`=ROUND(E${i+6}*F${i+6},2)`]);
  for(const [i,label] of labels.entries()) {
    const col=s.getRangeByIndexes(5,i+1,data.length,1);
    const sample=data.map(r=>r[i]).filter(x=>typeof x==='string');
    col.format.columnWidth=Math.max(15,label.length+4,...sample.map(x=>x.length+4));
    if (label.endsWith('_inr')) col.setNumberFormat('#,##0.00');
    if (data[0][i] instanceof Date) col.setNumberFormat('dd mmm yyyy');
  }
  const table=s.tables.add(block.address.split('!').pop(),true,'tbl_'+name);
  table.style='TableStyleLight9';
  s.freezePanes.freezeRows(5);
}
heading(summary,'Northbridge Foods Trading',3);
summary.getRange('B1').format.columnWidth=38;
summary.getRange('C1').format.columnWidth=25;
summary.getRange('D1').format.columnWidth=65;
summary.getRange('B5:D5').values=[['Trading ledger','As of 11 Dec 2026','Basis']];
const desc=[
 ['Sales invoices', 'Source records, including entries marked for later review.'],
 ['Invoiced value (₹)','Sum of billed packs multiplied by the invoiced pack rate.'],
 ['Payments posted (₹)','All posted receipts, including the seeded duplicate entry.'],
 ['Net receivables (₹)','Invoiced value less posted payments, including credit balances.'],
 ['Products traded','Each SKU has one purchase and sale pack size.'],
 ['Warehouse receipts','Each lot identifies its supplier bill and receiving warehouse.'],
];
for(const [i,[label,note]] of desc.entries()) {
  summary.getCell(i+5,1).values=[[label]]; summary.getCell(i+5,3).values=[[note]];
}
summary.getRange('C6:C11').formulas=[
 [`=COUNTA(invoices!B6:B${invoices.length+5})`],[`=ROUND(SUM(invoice_lines!G6:G${lines.length+5}),2)`],
 [`=ROUND(SUM(payments!F6:F${payments.length+5}),2)`],['=ROUND(C7-C8,2)'],
 [`=COUNTA(products!B6:B${products.length+5})`],[`=COUNTA(receipts!B6:B${receipts.length+5})`]];
summary.getRange('C7:C9').setNumberFormat('#,##0.00');
summary.getRange('B13').values=[['Example invoice']];
summary.getRange('C13').values=[['NB-0001']];
summary.getRange('D13').values=[['20 sacks of basmati rice, settled in two bank receipts.']];
summary.getRange('B15').values=[['Source']];
summary.getRange('C15').values=[['Fictional transactions']];
summary.getRange('D15').values=[['INR per trade pack, excluding tax and freight.']];
summary.getRange('B5:D15').format.font={name:'Helvetica Neue',size:10};
summary.getRange('B5:D5').format={fill:'#233B50',font:{name:'Helvetica Neue',size:10,color:'#FFFFFF',bold:true}};
summary.getRange('B9:D9').format.fill='#E6EFF2';
workbook.recalculate();
const expected=lines.reduce((sum,r)=>sum+r[3]*Math.round(r[4]*100),0);
if (Math.round(summary.getRange('C7').values[0][0]*100)!==expected) throw Error('Invoice total failed independent check');
const testCell=workbook.worksheets.getItem('invoice_lines').getRange('E6');
testCell.values=[[21]];
if (Math.round(summary.getRange('C7').values[0][0]*100)!==expected+215000) throw Error('Quantity edit did not reach total');
testCell.values=[[20]];
workbook.recalculate();
await (await SpreadsheetFile.exportXlsx(workbook)).save(output);
if (process.argv[3]) {
  const png=await workbook.render({sheetName:'Overview',range:'A1:D16',scale:1,format:'png'});
  await fs.writeFile(process.argv[3],new Uint8Array(await png.arrayBuffer()));
}
