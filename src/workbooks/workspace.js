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

export function installWorkspace(app, base, root = process.env.LEAKGUARD_WORKBOOK_DIR || defaultRoot) {
  const defaultSource = { ledger: base, analysis: analyticsService(base), id: 'default', name: 'Project ledger' };
  const sources = new Map();
  async function metadata(id) {
    if (!isId(id)) throw failure('Workbook not found.', 404);
    try { return JSON.parse(await readFile(join(root, id, 'metadata.json'), 'utf8')); }
    catch (err) { if (err.code === 'ENOENT') throw failure('Workbook not found.', 404); throw err; }
  }
  app.get('/api/workbooks/template', (_req,res) => res.download(sampleBook));
  app.get('/api/workbooks', async (_req,res) => {
    let entries;
    try { entries = await readdir(root); } catch (e) { if (e.code !== 'ENOENT') throw e; entries = []; }
    const books = await Promise.all(entries.filter(isId).map(metadata));
    res.json([{ id:'default', name:'Project ledger', driver:base.driver }, ...books.sort((a,b) => b.created.localeCompare(a.created))]);
  });
  app.post('/api/workbooks', localWrite, express.raw({ type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', limit:'8mb' }), async (req,res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw failure('Select a .xlsx workbook.', 415);
    const id = createHash('sha256').update(req.body).digest('hex');
    let name;
    try { name = decodeURIComponent(req.get('x-workbook-name') || 'Ledger.xlsx'); } catch { throw failure('Invalid filename.',400); }
    if (!/^[^/\\\x00-\x1f]{1,180}\.xlsx$/i.test(name)) throw failure('Choose an Excel .xlsx file.',400);
    if (existsSync(join(root,id,'metadata.json'))) return res.json(await metadata(id));
    await mkdir(root,{ recursive:true });
    const temp = await mkdtemp(join(root,'import-'));
    try {
      const source = join(temp,'source.xlsx');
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
        return res.json(await metadata(id));
      }
      res.status(201).json(book);
    } finally { await rm(temp,{ recursive:true,force:true }); }
  });
  app.use('/api', async (req,res,next) => {
    const id = req.get('x-leakguard-workbook') || 'default';
    if (id === 'default') res.locals.source = defaultSource;
    else {
      const book = await metadata(id);
      if (!sources.has(id)) {
        const ledger = await openLedger({ LEAKGUARD_SQLITE: join(root,id,'Food_Trading.sqlite3') });
        sources.set(id,{ id, name: book.name, ledger, analysis:analyticsService(ledger) });
        if (sources.size > 4) sources.delete(sources.keys().next().value);
      }
      res.locals.source = sources.get(id);
    }
    next();
  });
}
