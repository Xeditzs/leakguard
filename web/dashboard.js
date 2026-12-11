import {esc,icon,labels,pages,rowKey,ordered,overview,table} from './views.js';
import {detail} from './evidence.js';

const $ = id=>document.getElementById(id);
const statusOptions=['Open','In review','Resolved'];
const page=()=>Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'overview';
const state={book:localStorage.getItem('lg.workbook')||'default',books:[],report:null,rows:[],
  asOf:localStorage.getItem('lg.date')||'2026-12-11',search:'',rule:'',status:'',pageNo:1};
let session, sharedReviews={};
let generation=0,detailVersion=0,exporting=false;
const savedKey=key=>'lg.case.'+state.book+'.'+key;
function review(key) {
  if (session?.account) return sharedReviews[key] || {status:"Open",note:"",version:0};
  try {return JSON.parse(localStorage.getItem(savedKey(key)))||{status:'Open',note:''};}
  catch {return {status:'Open',note:''};}
}
async function api(url, options={}) {
  const response=await fetch(url,{...options,headers:{'X-LeakGuard-Workbook':state.book,...options.headers}});
  const data=await response.json();
  if(!response.ok) throw Error(data.error||'Could not read the workspace.');
  return data;
}
function resetFilters(){state.search='';state.rule='';state.status='';state.pageNo=1;}
function nav() {
  const active=page();
  $('navigation').innerHTML=Object.entries(pages).map(([id,[name,mark]])=>{
    const count=id==='findings'?state.report?.financial.finding_count:id==='alerts'?state.report?.screening.alert_count:undefined;
    return `<a href="#${id}" title="${name}" aria-label="${name}" ${id===active?'aria-current="page"':''}>${icon(mark)}<span>${name}</span>${count!==undefined?`<small class="navnum">${count}</small>`:''}</a>`;
  }).join('');
  $('crumb').textContent=pages[active][0];$('title').textContent=pages[active][2];$('subtitle').textContent=pages[active][3];
}
function bookList() {
  return '<section class="panel"><h2>Available ledgers</h2>'+state.books.map(b=>`<div class="book">${icon('FileSpreadsheet')}<div><b>${esc(b.name)}</b><small>${b.id==='default'?'Configured project database':esc(b.invoices)+' invoice records · Imported '+esc(b.created.slice(0,10))}</small></div>${b.id===state.book?'<span class="pill teal">Active</span>':`<button class="secondary" data-book="${esc(b.id)}">Use workbook</button>`}</div>`).join('')+'</section>';
}
function filteredTable() {
  const model=page()==='alerts', report=state.report;
  const all=model?report.screening.alerts:ordered(report);
  const query=state.search.trim().toLowerCase();
  const visible=all.filter(r=>(!state.rule||r.rule_id===state.rule)&&(!state.status||review(rowKey(r)).status===state.status)&&
    [r.document_no,r.invoice_no,r.customer_name,r.customer_id,r.source_id,labels[r.rule_id]].some(v=>v?.toLowerCase().includes(query)));
  const max=Math.max(1,Math.ceil(visible.length/12));
  state.pageNo=Math.min(max,state.pageNo);
  const offset=(state.pageNo-1)*12;state.rows=visible.slice(offset,offset+12);
  $('results').innerHTML=table(state.rows,model,review,model && !all.length && report.screening.model.status!=='scored'?'No invoices eligible for model screening at this date.':'No matching records.')+
    `<div class="pages"><span>${visible.length?offset+1:0}–${offset+state.rows.length} of ${visible.length}</span><div><button class="secondary" data-page="-1" ${state.pageNo<=1?'disabled':''}>Previous</button> <button class="secondary" data-page="1" ${state.pageNo>=max?'disabled':''}>Next</button></div></div>`;
}
function render() {
  nav();
  $('export').disabled=exporting || !state.report;
  if(page()==='books') {$('content').innerHTML=bookList();return;}
  if(!state.report) {$('content').innerHTML='<p class="loading">Loading the ledger…</p>';return;}
  if(page()==='overview') {
    state.rows=ordered(state.report).slice(0,5);
    $('content').innerHTML=overview(state.report)+`<section class="panel tablepanel"><div class="sectionhead"><div><h2>Findings to review</h2><p class="sub">Audit exceptions and supporting documents</p></div><a class="textbutton" href="#findings">All findings ${icon('ArrowRight')}</a></div>${table(state.rows,false,review)}</section>`;
  } else {
    const model=page()==='alerts';
    $('content').innerHTML=`<section class="panel tablepanel"><div class="sectionhead"><div><h2>${model?'Invoices flagged for review':'Investigation queue'}</h2><p class="sub">${model?'Score and invoice value for each model alert':'Select a finding to review its calculation and source records.'}</p></div></div><div class="filters"><input class="filter" id="search" aria-label="Search records" placeholder="Search document or customer" value="${esc(state.search)}">${model?'':`<select class="filter" id="rule" aria-label="Filter by rule"><option value="">All rules</option>${Object.entries(labels).map(([k,v])=>`<option value="${k}" ${k===state.rule?'selected':''}>${v}</option>`).join('')}</select>`}<select class="filter" id="status-filter" aria-label="Filter by review status"><option value="">All statuses</option>${statusOptions.map(s=>`<option ${s===state.status?'selected':''}>${s}</option>`).join('')}</select></div><div id="results"></div></section>`;
    filteredTable();
  }
  const book=state.books.find(b=>b.id===state.book);
  const foot=document.createElement('p');foot.className='active-source';foot.textContent='Source · '+(book?.name||'Project ledger');$('content').append(foot);
}
async function load() {
  const version=++generation;
  state.report=null;render();
  try {
    const [report,reviews]=await Promise.all([api('/api/analytics?as_of='+encodeURIComponent(state.asOf)),
      session?.account ? api('/api/reviews') : {}]);
    if(version!==generation) return;
    sharedReviews=reviews;state.report=report;render();
  } catch(e) {
    if(version===generation) $('content').innerHTML='<p class="empty error">'+esc(e.message)+' <button class="secondary" data-retry>Retry</button></p>';
  }
}
function setBook(id) {
  const b=state.books.find(b=>b.id===id);if(!b)return;
  state.book=id;localStorage.setItem('lg.workbook',id);
  if(b.latest_date && b.latest_date>state.asOf) state.asOf=b.latest_date;
  $('date').value=state.asOf;localStorage.setItem('lg.date',state.asOf);
  resetFilters();location.hash='overview';load();
}
async function inspect(row) {
  const version=++detailVersion, dialog=$('details'), key=savedKey(rowKey(row));
  $('detail-type').textContent=row.kind==='model_review'?'Model alert':'Finding investigation';
  $('detail-content').innerHTML='<p class="loading">Loading supporting records…</p>';dialog.showModal();
  try {
    const response=await api(row.evidence_url);
    if(version!==detailVersion || !dialog.open)return;
    const saved=review(rowKey(row));
    $('detail-content').innerHTML=detail(row,response)+`<h3>Investigation notes</h3><p class="sub">${session?.account ? 'Shared with your company.' : 'Saved in this browser.'}</p><form class="notes" id="review-form"><label for="case-status">Review status</label><select id="case-status">${statusOptions.map(s=>`<option ${s===saved.status?'selected':''}>${s}</option>`).join('')}</select><label for="case-note">Notes</label><textarea id="case-note" maxlength="2000" placeholder="Record what you checked">${esc(saved.note)}</textarea><button class="primary">Save review</button><small role="status" id="saved"></small></form>`;
    if (session?.account) {
      const history=await api('/api/reviews/'+encodeURIComponent(rowKey(row))+'/history');
      if(version!==detailVersion || !dialog.open)return;
      $('detail-content').insertAdjacentHTML('beforeend','<details><summary>Review history</summary>'+history.map(r=>'<p>'+esc(r.updated)+' · '+esc(r.author)+' · '+esc(r.status)+'<br>'+esc(r.note)+'</p>').join('')+'</details>');
    }
    let revision=saved.version || 0;
    $('review-form').onsubmit=async e=>{
      e.preventDefault();
      try{
        const value={status:$('case-status').value,note:$('case-note').value};
        if (session?.account) {
          const result=await api('/api/reviews/'+encodeURIComponent(rowKey(row)),{method:'PUT',
            headers:{'Content-Type':'application/json','X-LeakGuard-Action':'workspace'},body:JSON.stringify({...value,version:revision})});
          revision=result.version;
          sharedReviews[rowKey(row)]=result;
        } else localStorage.setItem(key,JSON.stringify(value));
        $('saved').textContent='Review saved.';render();}
      catch(err){$('saved').textContent=err.message;}
    };
  }catch(e){if(version===detailVersion)$('detail-content').innerHTML='<p class="error">'+esc(e.message)+'</p>';}
}
$('content').addEventListener('click',e=>{
  const target=e.target.closest('button,tr[data-index]');
  if(!target)return;
  const row=target.closest('tr[data-index]');
  if(row)inspect(state.rows[Number(row.dataset.index)]);
  else if(target.dataset.book)setBook(target.dataset.book);
  else if(target.dataset.page){state.pageNo+=Number(target.dataset.page);filteredTable();}
  else if(target.hasAttribute('data-retry'))load();
});
$('content').addEventListener('input',e=>{
  const key={search:'search',rule:'rule','status-filter':'status'}[e.target.id];
  if(key){state[key]=e.target.value;state.pageNo=1;filteredTable();}
});
window.addEventListener('hashchange',()=>{resetFilters();$('sidebar').classList.remove('open');$('menu').setAttribute('aria-expanded','false');render();});
$('menu').onclick=()=>{$('menu').setAttribute('aria-expanded',String($('sidebar').classList.toggle('open')));};
$('date').value=state.asOf;
$('date').onchange=()=>{if(!$('date').value)return;state.asOf=$('date').value;localStorage.setItem('lg.date',state.asOf);load();};
$('export').onclick=async ()=>{
  if (!state.report || exporting) return;
  const {book,asOf,report}=state;
  const annotations={};
  for (const row of [...report.financial.findings,...report.screening.alerts]) {
    const key=rowKey(row), entry=review(key);
    if(entry.note || entry.status!=='Open') annotations[key]=entry;
  }
  exporting=true;$('export').disabled=true;$('export-message').textContent='Preparing the Excel report…';
  try {
    const response=await fetch('/api/reports/audit.xlsx?as_of='+encodeURIComponent(asOf),{
      method:'POST',headers:{'Content-Type':'application/json','X-LeakGuard-Workbook':book},
      body:JSON.stringify({reviews:annotations})
    });
    if(!response.ok) throw Error((await response.json()).error || 'Report download failed.');
    const url=URL.createObjectURL(await response.blob());
    const link=document.createElement('a');link.href=url;link.download='LeakGuard_Audit_'+asOf+'.xlsx';
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    $('export-message').textContent='Excel report downloaded.';
  } catch(err) { $('export-message').textContent=err.message; }
  finally {exporting=false;$('export').disabled=!state.report;}
};
$('import').onclick=()=>{if(!session?.account){$('login').showModal();return;}$('upload-form').reset();$('upload-message').textContent='';$('upload').showModal();};
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('upload-form').onsubmit=async e=>{
  e.preventDefault();const file=$('file').files[0];if(!file)return;
  if(file.size>session.maxUploadMB*1024*1024){$('upload-message').textContent='Upload limit is '+session.maxUploadMB+' MB.';return;}
  $('upload-submit').disabled=true;$('upload-message').textContent='Validating the workbook and reconciling totals…';
  try {
    const b=await api('/api/workbooks',{method:'POST',headers:{'Content-Type':/\.zip$/i.test(file.name)?'application/zip':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'X-LeakGuard-Action':'workspace','X-Workbook-Name':encodeURIComponent(file.name)},body:file});
    state.books=await api('/api/workbooks');$('upload').close();setBook(b.id);
  }catch(err){$('upload-message').textContent=err.message;}
  finally{$('upload-submit').disabled=false;}
};
document.querySelectorAll('.upicon').forEach(n=>n.innerHTML=icon('Upload'));
document.querySelector('.dateicon').innerHTML=icon('CalendarDays');
async function changeSession(path,body) {
  const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-LeakGuard-Action':'workspace'},body:JSON.stringify(body)});
  if (!response.ok) throw Error((await response.json()).error);
  location.reload();
}
$('login-form').onsubmit=async e=>{
  e.preventDefault();
  try {await changeSession('login',{key:$('access-key').value.trim()});}
  catch(err){$('login-message').textContent=err.message;}
};
$('account-action').onclick=async ()=>{
  if (!session?.account) return $('login').showModal();
  try {await changeSession('logout',{});} catch(err){$('export-message').textContent=err.message;}
};
nav();
try {
  session=await api('/api/session');
  $('upload-limit').textContent=session.maxUploadMB+' MB maximum';
  if (session.account) {
    $('account-name').textContent=session.account.company+' · '+session.account.user;
    $('account-action').textContent='Sign out';
  }
  state.books=await api('/api/workbooks');
  if(!state.books.some(b=>b.id===state.book)){state.book='default';localStorage.removeItem('lg.workbook');}
  await load();
} catch(e){$('content').textContent=e.message;}
