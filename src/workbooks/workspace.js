import { installAccounts, requireAccount } from './accounts.js';
import { installReviews } from './reviews.js';
import express from 'express';
import { python } from '../python.js';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLedger } from '../api/database.js';
import { analyticsService } from '../analytics/service.js';

const execute = promisify(execFile);
const importer = fileURLToPath(new URL('./import_workbook.py', import.meta.url));
const sampleBook = fileURLToPath(new URL('../../examples/ledger/Food_Trading.xlsx', import.meta.url));
const defaultRoot = fileURLToPath(new URL('../../.runtime/workbooks/', import.meta.url));
const isId = value => /^[a-f0-9]{64}$/.test(value);
const failure = (message, status) => Object.assign(Error(message), { status });

function localWrite(req, res, next) {
  if (req.get('x-leakguard-action') !== 'workspace' || req.get('sec-fetch-site') === 'cross-site' ||
      (req.get('origin') && req.get('origin') !== (process.env.LEAKGUARD_PUBLIC_ORIGIN || req.protocol + '://' + req.get('host')))) {
    return next(failure('Use the local workspace to make changes.', 403));
  }
  next();
}

export function installWorkspace(app, base, root = process.env.LEAKGUARD_WORKBOOK_DIR || defaultRoot, accounts = JSON.parse(process.env.LEAKGUARD_ACCOUNTS || '[]')) {
  const maxUploadMB = Number(process.env.LEAKGUARD_UPLOAD_MB || 16);
  if (!Number.isInteger(maxUploadMB) || maxUploadMB < 1 || maxUploadMB > 64) throw Error("LEAKGUARD_UPLOAD_MB must be 1–64");
  installAccounts(app, accounts, localWrite, maxUploadMB);
  const companyDir = res => join(root,"companies",res.locals.tenant);
  const defaultSource = { ledger: base, analysis: analyticsService(base), id: 'default', name: 'Project ledger' };
  // A configured business database belongs to one company. Everyone else sees the sample.
  const customLedger = Boolean(process.env.LEAKGUARD_SQLITE || process.env.LEAKGUARD_DB === 'mysql');
  const owner = process.env.LEAKGUARD_LEDGER_COMPANY;
  if (customLedger && !owner) throw Error('Set LEAKGUARD_LEDGER_COMPANY to the owner of the configured database.');
  let publicSource;
  const sourceFor = async res => {
    if (!customLedger || res.locals.account?.company === owner) return defaultSource;
    publicSource ??= openLedger({}).then(ledger=>({id:'default',name:'Sample ledger',ledger,analysis:analyticsService(ledger)}));
    return publicSource;
  };
  const sources = new Map();
  async function metadata(root,id) {
    if (!isId(id)) throw failure('Workbook not found.', 404);
    try { return JSON.parse(await readFile(join(root, id, 'metadata.json'), 'utf8')); }
    catch (err) { if (err.code === 'ENOENT') throw failure('Workbook not found.', 404); throw err; }
  }
  app.get('/api/workbooks/template', (_req,res) => res.download(sampleBook));
  app.get('/api/workbooks', async (_req,res) => {
    const active = await sourceFor(res);
    const demo = {id:'default', name:active.name,driver:active.ledger.driver};
    if (!res.locals.account) return res.json([demo]);
    const root = companyDir(res);
    let entries;
    try { entries = await readdir(root); } catch (e) { if (e.code !== 'ENOENT') throw e; entries = []; }
    const books = await Promise.all(entries.filter(isId).map(id=>metadata(root,id)));
    res.json([demo, ...books.sort((a,b) => b.created.localeCompare(a.created))]);
  });
  app.post('/api/workbooks', requireAccount, localWrite, express.raw({ type:['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/zip'], limit:maxUploadMB*1024*1024 }), async (req,res) => {
    const root = companyDir(res);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw failure('Select a .xlsx workbook.', 415);
    const id = createHash('sha256').update(req.body).digest('hex');
    let name;
    try { name = decodeURIComponent(req.get('x-workbook-name') || 'Ledger.xlsx'); } catch { throw failure('Invalid filename.',400); }
    if (!/^[^/\\\x00-\x1f]{1,180}\.(xlsx|zip)$/i.test(name)) throw failure('Choose an .xlsx workbook or a CSV register ZIP.',400);
    if (existsSync(join(root,id,'metadata.json'))) return res.json(await metadata(root,id));
    await mkdir(root,{ recursive:true });
    const temp = await mkdtemp(join(root,'import-'));
    try {
      const source = join(temp,/\.zip$/i.test(name)?'source.zip':'source.xlsx');
      await writeFile(source,req.body);
      try {
        await execute(python,[importer,source,temp],{ timeout:60000, maxBuffer:64000 });
      } catch (e) {
        if (e.code === 'ENOENT') throw failure('Python is unavailable for workbook import.',503);
        throw failure('Import failed. ' + (e.stderr?.trim().split('\n').pop()?.slice(0,300) || 'Check the workbook layout and saved formulas.'),422);
      }
      const ledger = await openLedger({ LEAKGUARD_SQLITE: join(temp,'Food_Trading.sqlite3') });
      const [stats] = await ledger.read(q => q(`SELECT COUNT(*) AS invoices, (SELECT MAX(event_date) FROM
        (SELECT MAX(issued_on) AS event_date FROM invoices UNION ALL SELECT MAX(received_on) FROM payments
         UNION ALL SELECT MAX(dispatched_on) FROM dispatches) dates) AS latest_date FROM invoices`));
      const book = { id, name, driver:'sqlite', created:new Date().toISOString(), ...stats };
      await writeFile(join(temp,'metadata.json'),JSON.stringify(book));
      try { await rename(temp,join(root,id)); } catch (e) {
        if (!['EEXIST','ENOTEMPTY'].includes(e.code)) throw e;
        return res.json(await metadata(root,id));
      }
      res.status(201).json(book);
    } finally { await rm(temp,{ recursive:true,force:true }); }
  });
  app.use('/api', async (req,res,next) => {
    const id = req.get('x-leakguard-workbook') || 'default';
    if (id === 'default') res.locals.source = await sourceFor(res);
    else {
      if (!res.locals.account) throw failure("Workbook not found.",404);
      const root = companyDir(res);
      const cacheKey = join(root,id);
      const book = await metadata(root,id);
      if (!sources.has(cacheKey)) {
        const ledger = await openLedger({ LEAKGUARD_SQLITE: join(root,id,'Food_Trading.sqlite3') });
        sources.set(cacheKey,{ id, name: book.name, ledger, analysis:analyticsService(ledger) });
        if (sources.size > 4) sources.delete(sources.keys().next().value);
      }
      res.locals.source = sources.get(cacheKey);
    }
    next();
  });
  installReviews(app, companyDir, localWrite);
}
