import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openLedger } from '../src/api/database.js';
import { createApp } from '../src/api/app.js';

test('Python report reconciles to audit records and screens only later invoices', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lg-analysis-'));
  const file = join(dir, 'ledger.sqlite3');
  copyFileSync(new URL('../examples/ledger/Food_Trading.sqlite3', import.meta.url), file);
  const ledger = await openLedger({ LEAKGUARD_SQLITE: file });
  const server = createApp(ledger).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    async function get(path) {
      const response = await fetch('http://127.0.0.1:' + server.address().port + path);
      assert.equal(response.status, 200);
      return response.json();
    }
    const report = await get('/api/analytics');
    const { financial, screening } = report;
    assert.deepEqual(financial.by_rule, (await get('/api/audit/summary')).by_rule);
    assert.deepEqual(financial.billing, { underbilled_paise: 5352280, overbilled_paise: 0, net_billing_gap_paise: 5352280 });
    assert.equal(Object.values(financial.overdue_by_days).reduce((sum,b) => sum + b.amount_paise, 0), 227820966);
    for (const row of financial.findings) assert.equal((await get(row.evidence_url)).difference_paise, row.difference_paise);
    assert.equal(screening.model.training_invoices, 119);
    assert.equal(screening.model.scored_invoices, 120);
    assert.equal(screening.alert_count, 5);
    for (const alert of screening.alerts) {
      assert.ok(alert.issued_on >= screening.model.scoring_starts);
      assert.ok(alert.anomaly_score > screening.model.threshold);
      assert.equal(alert.kind, 'model_review');
      assert.equal((await get(alert.evidence_url)).invoice_id, alert.invoice_id);
      assert.ok(!('amount_paise' in alert));
    }
    const empty = await get('/api/analytics?as_of=2026-08-31');
    assert.equal(empty.financial.finding_count, 0);
    assert.equal(empty.screening.model.status, 'insufficient_history');
    const db = new DatabaseSync(file);
    try {
      db.exec("INSERT INTO invoices VALUES ('IEXT','EXT','C0001','2026-12-12','2027-01-02'); INSERT INTO invoice_lines VALUES ('LEXT','IEXT','D0001',50000,215000)");
    } finally { db.close(); }
    const later = await get('/api/analytics?as_of=2026-12-12');
    assert.equal(later.financial.billing.overbilled_paise, 50000*215000);
    assert.equal(later.screening.model.threshold, screening.model.threshold);
    assert.ok(later.screening.alerts.some(row => row.invoice_id === 'IEXT'));
    assert.deepEqual(await get('/api/analytics'), report);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await ledger.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
