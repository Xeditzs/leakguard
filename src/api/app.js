import express from 'express';
import { exportReport } from '../reports/report.js';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import { installWorkspace } from '../workbooks/workspace.js';
import { evidence, findings, invoice, rules, sampleDate, summarize } from './audit.js';

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function inputs(parameters, allowed = []) {
  for (const [key, value] of Object.entries(parameters)) {
    if (!['as_of', ...allowed].includes(key) || typeof value !== 'string' || value.length > 100)
      throw invalid('Invalid query parameter: ' + key);
  }
  const date = parameters.as_of ?? sampleDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) throw invalid('Use a valid YYYY-MM-DD reporting date.');
  if (parameters.rule !== undefined && !Object.hasOwn(rules, parameters.rule)) throw invalid('Unknown rule.');
  for (const key of ['page', 'limit']) {
    if (parameters[key] !== undefined && !/^[1-9]\d{0,5}$/.test(parameters[key])) throw invalid('Invalid ' + key);
  }
  if (Number(parameters.limit) > 100) throw invalid('The maximum page size is 100.');
  return date;
}

export function createApp(ledger, options = {}) {
  const app = express();
  const web = fileURLToPath(new URL('../../web/', import.meta.url));
  app.disable('x-powered-by');
  app.use(helmet());
  app.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  installWorkspace(app, ledger, options.workspaceDir, options.accounts);
  app.use('/ui', express.static(web));
  app.get('/', (req,res,next) => req.accepts(['html','json']) === 'html' ? res.sendFile(web + 'index.html') : next());
  app.get(['/', '/api'], (_req, res) => res.json({
    name: 'LeakGuard', company: 'Northbridge Foods Trading', default_as_of: sampleDate,
    endpoints: ['/api/health', '/api/audit/summary', '/api/audit/findings',
      '/api/audit/findings/rate-mismatch/L0002', '/api/invoices/I0001', '/api/analytics'],
  }));
  app.get('/api/health', async (_req, res) => {
    await res.locals.source.ledger.read(q => q('SELECT invoice_id FROM invoices LIMIT 1'));
    res.json({ status: 'ok', driver: res.locals.source.ledger.driver });
  });
  app.get('/api/analytics', async (req, res) => {
    const asOf = inputs(req.query);
    res.json(await res.locals.source.analysis(asOf));
  });
  app.post('/api/reports/audit.xlsx', express.json({limit:'4mb'}), async (req, res) => {
    if (!req.is('application/json')) throw invalid('Send JSON for an Excel report.', 415);
    const asOf = inputs(req.query);
    const file = await exportReport(res.locals.source, asOf, req.body);
    res.attachment('LeakGuard_Audit_' + asOf + '.xlsx').send(file);
  });
  app.get('/api/audit/summary', async (req, res) => {
    const asOf = inputs(req.query);
    const rows = await res.locals.source.ledger.read(q => findings(q, asOf));
    res.json({ as_of: asOf, currency: 'INR', ...summarize(rows) });
  });
  app.get('/api/audit/findings', async (req, res) => {
    const asOf = inputs(req.query, ['rule', 'customer_id', 'page', 'limit']);
    const rows = await res.locals.source.ledger.read(q => findings(q, asOf));
    const filtered = rows.filter(row => (!req.query.rule || row.rule_id === req.query.rule) &&
      (req.query.customer_id === undefined || row.customer_id === req.query.customer_id));
    const page = Number(req.query.page || 1), limit = Number(req.query.limit || 50);
    const start = (page - 1) * limit;
    res.json({ as_of: asOf, currency: 'INR', total: filtered.length, page, limit, items: filtered.slice(start, start + limit) });
  });
  app.get('/api/audit/findings/:rule/:id', async (req, res) => {
    const asOf = inputs(req.query);
    if (!Object.hasOwn(rules, req.params.rule)) throw invalid('Unknown rule.', 404);
    const result = await res.locals.source.ledger.read(async q => {
      const rows = await findings(q, asOf);
      const row = rows.find(r => r.rule_id === req.params.rule && r.source_id === req.params.id);
      if (!row) throw invalid('Finding not found at this reporting date.', 404);
      return { ...row, evidence: await evidence(q, row, asOf) };
    });
    res.json({ as_of: asOf, currency: 'INR', ...result });
  });
  app.get('/api/invoices/:id', async (req, res) => {
    const asOf = inputs(req.query);
    const record = await res.locals.source.ledger.read(q => invoice(q, req.params.id, asOf));
    if (!record) throw invalid('Invoice not found at this reporting date.', 404);
    res.json({ as_of: asOf, currency: 'INR', ...record });
  });
  app.use((_req, _res, next) => next(invalid('Endpoint not found.', 404)));
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err.message);
    res.status(status).json({ error: status >= 500 ? 'Unable to read the food-trading ledger.' : err.message });
  });
  return app;
}
