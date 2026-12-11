import { openLedger } from '../api/database.js';
import { sampleDate } from '../api/audit.js';
import { analyticsService } from './service.js';

const date = process.argv[2] ?? sampleDate;
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date) throw Error('Expected a valid YYYY-MM-DD date');
const ledger = await openLedger();
try {
  const report = await analyticsService(ledger)(date);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await ledger.close();
}
