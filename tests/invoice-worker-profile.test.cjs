const assert = require('node:assert/strict');
const test = require('node:test');
const createLoader = require('./helpers/load-ts.cjs');

const profile = (overrides = {}) => ({
  id: 'worker-one', name: 'Sam Worker', address: '10 Test Street',
  phone: '0400000000', email: 'sam@example.test', abn: '12345678901',
  accountName: 'Sam Savings', bsb: '001234', accountNumber: '000123456',
  ...overrides,
});
const row = (overrides = {}) => ({
  reviewId: 'review-one', id: 'JOB-1', type: 'House', status: 'completed',
  date: '2026-11-11', displayDate: '11 Nov 2026', projectAddress: 'Work site',
  scheduledHours: 2, workedHours: 2, approvedHours: null, hourlyRate: 30,
  workerId: 'worker-one', workerName: 'Old name', workerAccountName: 'Old account',
  clientId: '', clientName: '', clientAddress: '', icon: 'house', ...overrides,
});

function fixture({ token = 'fixture-token', result = { data: { success: true, data: profile() }, error: null } } = {}) {
  const calls = [];
  let cleared = false;
  const { load } = createLoader({
    '../lib/supabase': { supabase: { rpc: async (name, args) => { calls.push([name, args]); return result; } } },
    '../utils/currentUser': {
      getMobileSessionToken: async () => token,
      clearCurrentSession: async () => { cleared = true; },
    },
  });
  return { service: load('src/services/invoiceProfileService.ts'), load, calls, wasCleared: () => cleared };
}

test('invoice profile RPC uses only the current session and preserves leading bank zeroes', async () => {
  const { service, calls } = fixture();
  assert.deepEqual(await service.loadInvoiceWorkerProfile(), profile());
  assert.deepEqual(calls, [['mobile_get_invoice_worker_profile', { p_token: 'fixture-token' }]]);
});

test('missing or expired sessions cannot retrieve invoice bank details', async () => {
  const missing = fixture({ token: null });
  await assert.rejects(missing.service.loadInvoiceWorkerProfile(), /session has expired/);
  assert.deepEqual(missing.calls, []);
  const expired = fixture({ result: { error: { message: 'Invalid or expired mobile session.' } } });
  await assert.rejects(expired.service.loadInvoiceWorkerProfile(), /session has expired/);
  assert.equal(expired.wasCleared(), true);
});

test('a response from a previous mobile session cannot populate an invoice', async () => {
  let token = 'old-token';
  const { load } = createLoader({
    '../lib/supabase': { supabase: { rpc: async () => {
      token = 'new-token';
      return { data: { success: true, data: profile() }, error: null };
    } } },
    '../utils/currentUser': { getMobileSessionToken: async () => token },
  });
  await assert.rejects(load('src/services/invoiceProfileService.ts').loadInvoiceWorkerProfile(), /session has changed/);
});

test('missing migration, server failures and malformed profiles reject instead of returning cached details', async () => {
  for (const code of ['PGRST202', '42883']) {
    await assert.rejects(fixture({ result: { error: { code } } }).service.loadInvoiceWorkerProfile(), /migration/);
  }
  await assert.rejects(fixture({ result: { error: { message: 'Network unavailable' } } }).service.loadInvoiceWorkerProfile(), /Network unavailable/);
  for (const invalid of [null, { success: false }, { success: true, data: profile({ id: 42 }) },
    { success: true, data: profile({ name: ' ' }) }, { success: true, data: profile({ bsb: 1234 }) }]) {
    await assert.rejects(fixture({ result: { data: invalid, error: null } }).service.loadInvoiceWorkerProfile());
  }
});

test('current register details populate the document without mutating or persisting the saved selection', () => {
  const { service, load } = fixture();
  const saved = [row()];
  const enriched = service.applyInvoiceWorkerProfile(saved, profile());
  const doc = load('src/utils/invoiceDocument.ts').createInvoiceDocument(enriched);
  assert.equal(saved[0].workerName, 'Old name');
  assert.equal(saved[0].workerAccountName, 'Old account');
  const { accountName, ...expectedWorker } = profile();
  assert.deepEqual(doc.worker, expectedWorker);
  assert.ok(!doc.html.includes(accountName));
  for (const value of ['Sam Worker', '10 Test Street', '0400000000', 'sam@example.test',
    '12345678901', '001234', '000123456']) assert.ok(doc.html.includes(value));
  assert.doesNotMatch(doc.html, /Zevvers|draft/i);
  assert.match(doc.html, /<h1>INVOICE<\/h1>/);
  assert.equal(doc.invoiceNumber, undefined);
  assert.match(doc.referenceNumber, /^ZAV-REF-\d{8}-[A-Z0-9]+$/);
});

test('profile enrichment rejects another worker and mixed workers without rewriting their identities', () => {
  const { service } = fixture();
  assert.throws(() => service.applyInvoiceWorkerProfile([row({ workerId: 'other' })], profile()), /another worker/);
  assert.throws(() => service.applyInvoiceWorkerProfile([row(), row({ reviewId: 'two', workerId: 'other' })], profile()), /only one worker/);
  assert.deepEqual(service.applyInvoiceWorkerProfile([], profile()), []);
});

test('missing current bank fields clear stale saved values and dynamic profile text is escaped', async () => {
  const { service, load } = fixture({ result: { data: { success: true, data: profile({
    accountName: null, accountNumber: null, bsb: ' ', address: '<script>unsafe</script>',
  }) }, error: null } });
  const current = await service.loadInvoiceWorkerProfile();
  assert.equal(current.bsb, null);
  const doc = load('src/utils/invoiceDocument.ts').createInvoiceDocument(service.applyInvoiceWorkerProfile([row()], current));
  assert.equal(doc.worker.accountName, undefined);
  assert.equal(doc.worker.accountNumber, 'Not provided');
  assert.equal(doc.worker.bsb, 'Not provided');
  assert.ok(!doc.html.includes('Old account'));
  assert.ok(!doc.html.includes('<script>'));
  assert.match(doc.html, /&lt;script&gt;unsafe/);
});
