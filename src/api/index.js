import { openLedger } from './database.js';
import { createApp } from './app.js';
import { findings, sampleDate, summarize } from './audit.js';

const ledger = await openLedger();
const rows = await ledger.read(q => findings(q, sampleDate));
if (process.argv.includes('--summary')) {
  console.log(JSON.stringify({ as_of: sampleDate, currency: 'INR', ...summarize(rows) }, null, 2));
  await ledger.close();
} else {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  const server = createApp(ledger).listen(port, host);
  server.once('listening', () => {
    console.log(`LeakGuard dashboard: http://${host}:${server.address().port}/ [${ledger.driver}]`);
  });
  server.on('error', async err => {
    console.error('LeakGuard could not start:', err.message);
    await ledger.close();
    process.exitCode = 1;
  });
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close(() => ledger.close()));
}
