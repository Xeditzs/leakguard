import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openLedger } from '../src/api/database.js';
import { createApp } from '../src/api/app.js';
import { findings, sampleDate } from '../src/api/audit.js';

let ledger, server, base;
before(async () => {
  ledger = await openLedger({ LEAKGUARD_DB: 'sqlite' });
  server = createApp(ledger).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await ledger?.close();
});
async function get(path, status = 200) {
  const res = await fetch(base + path);
  assert.equal(res.status, status);
  return res.json();
}
const finding = (rule, id) => get('/api/audit/findings/' + rule + '/' + id);

test('HTTP summary reconciles all six rule totals in integer paise', async () => {
  assert.equal((await get('/api/health')).driver, 'sqlite');
  const data = await get('/api/audit/summary');
  assert.equal(data.finding_count, 41);
  assert.deepEqual(data.by_rule, {
    'rate-mismatch': { count: 1, amount_paise: 16000 },
    'quantity-mismatch': { count: 1, amount_paise: 483060 },
    'duplicate-invoice': { count: 1, amount_paise: 5968410 },
    'duplicate-payment': { count: 1, amount_paise: 13230970 },
    'unbilled-dispatch': { count: 4, amount_paise: 4853220 },
    'overdue-balance': { count: 33, amount_paise: 227820966 },
  });
});

test('rate and quantity evidence reproduces each reported difference', async () => {
  const rate = await finding('rate-mismatch', 'L0002');
  const line = rate.evidence.invoice_lines.find(l => l.line_id === rate.source_id);
  assert.equal(rate.evidence.product_name, 'Rajma');
  assert.equal(line.packs_billed * (rate.evidence.agreed_paise - line.billed_rate_paise), rate.difference_paise);
  const qty = await finding('quantity-mismatch', 'D0005');
  assert.equal(qty.evidence.product_name, 'Groundnut oil');
  assert.equal((qty.evidence.packs_sent - qty.evidence.invoice_lines[0].packs_billed) * qty.evidence.agreed_paise, 483060);
  const missing = await get('/api/audit/findings?rule=unbilled-dispatch');
  for (const r of missing.items) {
    assert.equal(r.document_no, 'DN0017');
    assert.deepEqual((await finding(r.rule_id, r.source_id)).evidence.invoice_lines, []);
  }
});

test('duplicate records link to both original and repeated documents', async () => {
  const inv = await finding('duplicate-invoice', 'I0241');
  assert.equal(inv.evidence.first.invoice_id, 'I0004');
  assert.equal(inv.evidence.repeated.invoice_no, 'NB-0004');
  const pay = await finding('duplicate-payment', 'PAY0007');
  assert.deepEqual(pay.evidence.payments.map(p => p.payment_id), ['PAY0006', 'PAY0007']);
  assert.equal(pay.evidence.payments[1].amount_paise, pay.amount_paise);
});

test('valid installments and receipts after cutoff are handled by date', async () => {
  const paid = await get('/api/invoices/I0001');
  assert.equal(paid.lines[0].product_name, 'Basmati rice');
  assert.deepEqual(paid.payments.map(p => p.amount_paise), [2150000, 2150000]);
  assert.equal((await get('/api/invoices/I0001?as_of=2026-09-09')).payments.length, 1);
  await get('/api/audit/findings/overdue-balance/I0001', 404);
  assert.equal((await get('/api/audit/summary?as_of=2026-08-31')).finding_count, 0);
  await get('/api/invoices/I0001?as_of=2026-08-31', 404);
  await get('/api/audit/findings/overdue-balance/I0006?as_of=2026-09-17', 404);
  const pastDue = await get('/api/audit/findings/overdue-balance/I0006?as_of=2026-09-18');
  assert.equal(pastDue.amount_paise, 8406505);
  const partial = await finding('overdue-balance', 'I0007');
  assert.equal(partial.amount_paise, 3695140);
  assert.equal(partial.evidence.payments[0].included, true);
});

test('pagination, filtering, errors and parallel readers', async () => {
  const [a, b] = await Promise.all([1, 2].map(p => get('/api/audit/findings?rule=overdue-balance&limit=2&page=' + p)));
  assert.equal(a.total, 33);
  assert.equal(a.items.length, 2);
  assert.notEqual(a.items[0].source_id, b.items[0].source_id);
  const buyer = await get('/api/audit/findings?customer_id=C0021');
  assert.ok(buyer.total > 0);
  assert.ok(buyer.items.every(r => r.customer_id === 'C0021'));
  for (const q of ['limit=0', 'page=-1', 'rule=missing', 'as_of=2026-02-30', 'limit=1&limit=2', 'extra=x'])
    await get('/api/audit/findings?' + q, 400);
  await get('/api/audit/findings/rate-mismatch/missing', 404);
  await get('/api/missing', 404);
});

test('split billing, overbilling, duplicate installments and future dates use transaction evidence', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leakguard-audit-'));
  const file = join(dir, 'fixture.sqlite3');
  copyFileSync(new URL('../examples/ledger/Food_Trading.sqlite3', import.meta.url), file);
  const copy = await openLedger({ LEAKGUARD_SQLITE: file });
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA foreign_keys=ON;
      INSERT INTO invoices VALUES ('I-TEST','NB-SPLIT','C0021','2026-12-10','2026-12-20');
      INSERT INTO invoice_lines VALUES ('L-TEST','I-TEST','D0005',2,241530);
      INSERT INTO payments SELECT 'P-TEST',invoice_id,bank_ref,received_on,amount_paise FROM payments WHERE payment_id='PAY0008';`);
    const read = date => copy.read(q => findings(q, date));
    const early = await read('2026-12-09');
    assert.ok(early.some(r => r.rule_id === 'quantity-mismatch' && r.source_id === 'D0005'));
    const split = await read(sampleDate);
    assert.ok(!split.some(r => r.rule_id === 'quantity-mismatch' && r.source_id === 'D0005'));
    assert.equal(split.find(r => r.rule_id === 'overdue-balance' && r.source_id === 'I0007').amount_paise, 3695140);
    db.exec("UPDATE invoice_lines SET packs_billed=3, billed_rate_paise=241630 WHERE line_id='L-TEST'");
    const excess = await read(sampleDate);
    const quantity = excess.find(r => r.rule_id === 'quantity-mismatch' && r.source_id === 'D0005');
    const rate = excess.find(r => r.rule_id === 'rate-mismatch' && r.source_id === 'L-TEST');
    assert.equal(quantity.difference_paise, -241530);
    assert.equal(rate.difference_paise, -300);
    assert.equal(quantity.difference_paise + rate.difference_paise, 9*241530 - (7*241530 + 3*241630));
  } finally {
    db.close();
    await copy.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
