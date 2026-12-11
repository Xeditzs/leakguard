import { createHash, randomBytes } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { python } from '../src/python.js';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { openLedger } from '../src/api/database.js';
import { createApp } from '../src/api/app.js';

test('Excel import, investigation and report download reconcile end to end on an isolated ledger', async () => {
  const root=await mkdtemp(join(tmpdir(),'lg-workspace-'));
  const ledger=await openLedger({ LEAKGUARD_DB:'sqlite' });
  const key=randomBytes(32).toString('hex');
  const hash=s=>createHash('sha256').update(s).digest('hex');
  const accounts=[{company:'Example',user:'Reviewer',keyHash:hash(key)}];
  const otherKey=randomBytes(32).toString('hex');
  accounts.push({company:'Other',user:'Reviewer',keyHash:hash(otherKey)});
  const server=createApp(ledger,{workspaceDir:join(root,'imports'),accounts}).listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port;
    const login=await globalThis.fetch(base+'/api/login',{method:'POST',headers:{'content-type':'application/json','x-leakguard-action':'workspace'},body:JSON.stringify({key})});
    assert.equal(login.status,204);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const fetch=(url,options={})=>globalThis.fetch(url,{...options,headers:{cookie,...options.headers}});
    const home=await fetch(base);
    assert.match(await home.text(),/Audit overview/);
    assert.equal((await fetch(base+'/ui/dashboard.js')).status,200);
    assert.equal((await fetch(base+'/api/workbooks/template')).status,200);
    const sample=fileURLToPath(new URL('../examples/ledger/Food_Trading.xlsx',import.meta.url));
    const variant=join(root,'Variant.xlsx');
    // Alter one buyer in a disposable workbook and retain Excel's cached formula results.
    execFileSync('python3',['-c',`import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as src, zipfile.ZipFile(sys.argv[2],"w") as out:
 for item in src.infolist():
  data=src.read(item)
  if item.filename.endswith(".xml"): data=data.replace(b"Lakeview Catering",b"Lakeview Wholesale")
  out.writestr(item,data)`,sample,variant]);
    const headers={'x-leakguard-action':'workspace','x-workbook-name':'Variant.xlsx','content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
    const post=body=>fetch(base+'/api/workbooks',{method:'POST',headers,body});
    assert.equal((await post('invalid file')).status,422);
    const bytes=await readFile(variant);
    const imported=await post(bytes);
    assert.equal(imported.status,201,await imported.clone().text());
    const book=await imported.json();assert.equal(book.invoices,240);
    assert.equal((await (await post(bytes)).json()).id,book.id);
    assert.equal((await (await fetch(base+'/api/workbooks')).json()).length,2);
    const route=base+'/api/audit/findings/rate-mismatch/L0002';
    const scoped={'x-leakguard-workbook':book.id};
    assert.equal((await (await fetch(route,{headers:scoped})).json()).customer_name,'Lakeview Wholesale');
    assert.equal((await (await fetch(route)).json()).customer_name,'Lakeview Catering');
    assert.equal((await fetch(route,{headers:{'x-leakguard-workbook':'unknown'}})).status,404);
    for(const headers of [{},{cookie:'lg_access='+otherKey}]) {
      assert.equal((await (await globalThis.fetch(base+'/api/workbooks',{headers})).json()).length,1);
      assert.equal((await globalThis.fetch(route,{headers:{...headers,...scoped}})).status,404);
    }
    const reviewHeaders={...scoped,'content-type':'application/json','x-leakguard-action':'workspace'};
    const update=()=>fetch(base+'/api/reviews/rate-mismatch:L0002',{method:'PUT',headers:reviewHeaders,body:JSON.stringify({status:'In review',note:'Trace checked',version:0})});
    assert.equal((await update()).status,200);
    assert.equal((await update()).status,409);
    const history=await (await fetch(base+'/api/reviews/rate-mismatch:L0002/history',{headers:scoped})).json();
    assert.equal(history[0].author,'Reviewer');
    const report=await (await fetch(base+'/api/analytics',{headers:scoped})).json();
    assert.equal(report.financial.findings.find(r=>r.source_id==='L0002').customer_name,'Lakeview Wholesale');
    assert.equal(report.financial.billing.net_billing_gap_paise,5352280);
    const exportUrl=base+'/api/reports/audit.xlsx?as_of=2026-12-11';
    const notes={'rate-mismatch:L0002':{status:'In review',note:'=Checked against contract'},
      'model:I0125':{status:'Resolved',note:'Buyer confirmed a small order.'}};
    const excel=await fetch(exportUrl,{method:'POST',headers:{...scoped,'Content-Type':'application/json'},
      body:JSON.stringify({reviews:notes})});
    assert.equal(excel.status,200);
    assert.match(excel.headers.get('content-disposition'),/LeakGuard_Audit_2026-12-11.xlsx/);
    const downloaded=join(root,'Audit.xlsx');
    await writeFile(downloaded, Buffer.from(await excel.arrayBuffer()));
    execFileSync(python,['-c',`from openpyxl import load_workbook
import sys
b=load_workbook(sys.argv[1],read_only=True)
assert b.sheetnames==['Summary','Audit findings','Model alerts','Model comparisons','Receivables aging']
s=dict(b['Summary'].values)
assert s['Workbook']=='Variant.xlsx' and s['Net billing gap']==53522.80
assert s['SQL findings']==41 and s['Model alerts']==5 and s['Reporting date'].date().isoformat()=='2026-12-11'
rows=list(b['Audit findings'].rows)
assert len(rows)==42
row=next(r for r in rows if r[1].value=='L0002')
assert row[4].value=='Lakeview Wholesale' and row[7].value==160
assert row[-2].value=='In review' and row[-1].value=='=Checked against contract' and row[-1].data_type=='s'
alert=next(r for r in b['Model alerts'].values if r[1]=='I0125')
assert alert[-2:]==('Resolved','Buyer confirmed a small order.')
assert round(sum(r[2] for r in list(b['Receivables aging'].values)[1:]),2)==s['Overdue balance']
b.close()`,downloaded]);
    const empty=await fetch(base+'/api/reports/audit.xlsx?as_of=2026-08-01',{method:'POST',
      headers:{'Content-Type':'application/json'},body:'{}'});
    assert.equal(empty.status,200);
    await writeFile(downloaded,Buffer.from(await empty.arrayBuffer()));
    execFileSync(python,['-c',`from openpyxl import load_workbook
import sys
b=load_workbook(sys.argv[1],read_only=True)
assert b['Audit findings'].max_row==1 and b['Model alerts'].max_row==1
assert dict(b['Summary'].values)['Net billing gap']==0
b.close()`,downloaded]);
    assert.ok(existsSync(join(root,'imports','companies',hash('Example'),book.id,'metadata.json')));
  } finally {
    if(server.listening) await new Promise(resolve=>server.close(resolve));
    await ledger.close();await rm(root,{recursive:true,force:true});
  }
});
