import { runWorker } from '../python.js';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { findings, rules } from '../api/audit.js';

const featureSql = readFileSync(new URL('./invoice_features.sql', import.meta.url), 'utf8');
const worker = new URL('./analysis.py', import.meta.url);

async function runPython(input) {
  const bytes = await runWorker(worker, input);
  return JSON.parse(bytes.toString('utf8'), (key, value) => {
    if (key.endsWith('_paise') && !Number.isSafeInteger(value)) throw new Error('Amount exceeds integer precision');
    return value;
  });
}

export function analyticsService(ledger) {
  let cached;
  return async function report(asOf) {
    const snapshot = await ledger.read(async query => ({
      as_of: asOf, rules: Object.keys(rules), findings: await findings(query, asOf),
      invoices: await query(featureSql, [asOf]),
    }));
    const input = JSON.stringify(snapshot);
    const key = createHash('sha256').update(input).digest('hex');
    if (cached?.key === key) return cached.report;
    const report = runPython(input);
    cached = { key, report };
    try { return await report; }
    catch (err) { if (cached?.key === key) cached = undefined; throw err; }
  };
}
