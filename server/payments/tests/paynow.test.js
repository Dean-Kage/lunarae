'use strict';
/**
 * Paynow payment integration tests
 *
 * Run:  node server/payments/tests/paynow.test.js
 *
 * Self-contained: server/db.js is replaced with an in-memory fake and
 * axios.post is stubbed, so no live DB, network or real Paynow credentials
 * are touched. No real charges are made.
 *
 * Messages are built exactly as Paynow sends them: values URL-encoded with
 * '+' for spaces, hash = SHA512(decoded values in order + key), uppercase hex.
 */

const crypto = require('crypto');
const assert = require('assert');
const path   = require('path');
const http   = require('http');

const KEY = 'test-integration-key-3e9fed89';
process.env.NODE_ENV               = 'test';
process.env.PAYNOW_INTEGRATION_ID  = '12345';
process.env.PAYNOW_INTEGRATION_KEY = KEY;
process.env.PAYNOW_SANDBOX         = 'false';
process.env.JWT_SECRET             = process.env.JWT_SECRET || 'test-secret';

// ── Fake DB (installed before any module that requires ../db) ───────────────
const db = {
  payments: new Map(), invoices: new Map(), txns: new Map(),
  activations: 0, events: [],
  reset() {
    this.payments.clear(); this.invoices.clear(); this.txns.clear();
    this.activations = 0; this.events = [];
  },
  async query(sql, params = []) {
    await new Promise((r) => setImmediate(r)); // real I/O is async — exercise races
    const q = sql.replace(/\s+/g, ' ').trim();
    const ok = (n) => [{ affectedRows: n }];

    if (/^SELECT p\.id, p\.company_id, p\.status, p\.amount, p\.paynow_reference FROM payments p JOIN invoices i/.test(q)) {
      const inv = [...this.invoices.values()].find((i) => i.invoice_number === params[0]);
      const rows = inv ? [...this.payments.values()].filter((p) => p.invoice_id === inv.id && p.payment_method === 'paynow') : [];
      return [rows.slice(-1).map((p) => ({ ...p }))];
    }
    if (/^SELECT p\.\*, i\.plan/.test(q)) {
      const p = this.payments.get(params[0]);
      if (!p || p.company_id !== params[1]) return [[]];
      const i = this.invoices.get(p.invoice_id);
      return [[{ ...p, plan: i.plan, plan_id: i.plan_id, billing_cycle: i.billing_cycle, inv_amount: i.amount, invoice_number: i.invoice_number }]];
    }
    if (/^UPDATE payments SET status = 'completed', completed_at = NOW\(\), updated_at = NOW\(\)/.test(q)) {
      const p = this.payments.get(params[1]);
      if (!p || p.status !== 'processing') return ok(0);
      p.status = 'completed'; return ok(1);
    }
    if (/^UPDATE payments SET status = 'failed'/.test(q)) {
      const p = this.payments.get(params[1]);
      if (!p || p.status !== 'processing') return ok(0);
      p.status = 'failed'; p.failure_reason = params[0]; return ok(1);
    }
    if (/^SELECT \* FROM paynow_transactions WHERE reference = \?/.test(q)) {
      const t = this.txns.get(params[0]); return [t ? [{ ...t }] : []];
    }
    if (/^UPDATE paynow_transactions SET status = '(completed|cancelled)'/.test(q)) {
      const target = q.match(/status = '(completed|cancelled)'/)[1];
      const id = params[params.length - 1];
      const t = [...this.txns.values()].find((x) => x.id === id);
      if (!t || t.status !== 'processing') return ok(0);
      t.status = target; return ok(1);
    }
    if (/^SELECT \* FROM payments WHERE gateway_reference IN/.test(q)) {
      const keys = params[0];
      return [[...this.payments.values()].filter((p) => keys.includes(p.gateway_reference)).slice(-1).map((p) => ({ ...p }))];
    }
    if (/^UPDATE payments SET status = 'completed', completed_at = NOW\(\) WHERE id = \? AND status = 'processing'/.test(q)) {
      const p = this.payments.get(params[0]);
      if (!p || p.status !== 'processing') return ok(0);
      p.status = 'completed'; return ok(1);
    }
    if (/^SELECT plan FROM invoices/.test(q)) return [[{ plan: 'professional' }]];
    if (/^INSERT INTO subscriptions/.test(q)) { this.activations++; return [{ insertId: this.activations }]; }
    if (/^INSERT INTO payment_events/.test(q)) { this.events.push(params[1]); return ok(1); }
    if (/^SELECT name FROM subscription_plans/.test(q)) return [[{ name: 'Professional' }]];
    return ok(1); // logs, invoice updates, subscription cancellations
  },
  getConnection: async () => ({ release() {} }),
};
require.cache[path.resolve(__dirname, '../../db.js')] = {
  id: 'fake-db', filename: path.resolve(__dirname, '../../db.js'), loaded: true, exports: db,
};

// ── axios stub: poll responses are served from `pollReplies` ────────────────
const axios = require('axios');
const pollReplies = new Map(); // url → raw response body
axios.post = async (url) => {
  if (!pollReplies.has(url)) throw new Error('unexpected network call to ' + url);
  return { data: pollReplies.get(url) };
};

const protocol     = require('../paynowProtocol');
const provider     = require('../providers/paynowProvider');
const service      = require('../paynowService');
const txnWebhook   = require('../paynowWebhook');

// ── Harness ─────────────────────────────────────────────────────────────────
const tests = [];
function run(name, fn) { tests.push([name, fn]); }

// ── Message builders (mirror Paynow) ────────────────────────────────────────
function enc(v) { return encodeURIComponent(v).replace(/%20/g, '+'); }
function sign(fields, key = KEY) {
  return crypto.createHash('sha512').update(Object.values(fields).join('') + key, 'utf8').digest('hex').toUpperCase();
}
function message(fields, key = KEY) {
  return Object.entries({ ...fields, hash: sign(fields, key) }).map(([k, v]) => `${k}=${enc(v)}`).join('&');
}
const POLL = 'https://www.paynow.co.zw/Interface/CheckPayment/?guid=abc-123';
function update(status, extra = {}) {
  return {
    reference: 'INV-2026-0001', amount: '149.00', paynowreference: '987654',
    pollurl: POLL, status, ...extra,
  };
}

// ════════════════════════════════════════════════════════════════════════════
console.log('\nPaynow Integration Tests\n');

// ── A. Decoding / hash verification (protocol) ──────────────────────────────

run('A0. official Paynow "Generating Hash" worked example reproduces exactly', () => {
  const docKey = '3e9fed89-60e1-4ce5-ab6e-6b1eb2d4f977';
  const fields = {
    id: '1201', reference: 'TEST REF', amount: '99.99', additionalinfo: 'A test ticket transaction',
    returnurl: 'http://www.google.com/search?q=returnurl', resulturl: 'http://www.google.com/search?q=resulturl',
    status: 'Message',
  };
  const expected = '2A033FC38798D913D42ECB786B9B19645ADEDBDE788862032F1BD82CF3B92DEF'
                 + '84F316385D5B40DBB35F1A4FD7D5BFE73835174136463CDD48C9366B0749C689';
  assert.strictEqual(protocol.computeHash(Object.values(fields), docKey), expected);
  const raw = Object.entries(fields).map(([k, v]) => `${k}=${enc(v)}`).join('&') + '&hash=' + expected;
  assert.strictEqual(protocol.parseAndVerify(raw, docKey).valid, true);
});

run('A1. valid Paid status update verifies', () => {
  const r = protocol.parseAndVerify(message(update('Paid')), KEY);
  assert.strictEqual(r.valid, true);
  assert.strictEqual(r.fields.status, 'Paid');
  assert.strictEqual(r.fields.pollurl, POLL);
  assert.strictEqual(protocol.normaliseStatus(r.fields.status), 'paid');
});

run('A2. valid "Awaiting+Delivery" decodes to a space and verifies', () => {
  const raw = message(update('Awaiting Delivery'));
  assert.ok(raw.includes('status=Awaiting+Delivery'));
  const r = protocol.parseAndVerify(raw, KEY);
  assert.strictEqual(r.valid, true);
  assert.strictEqual(r.fields.status, 'Awaiting Delivery');
  assert.strictEqual(protocol.normaliseStatus(r.fields.status), 'paid');
});

run('A3. valid Cancelled status update verifies and maps to failed', () => {
  const r = protocol.parseAndVerify(message(update('Cancelled')), KEY);
  assert.strictEqual(r.valid, true);
  assert.strictEqual(protocol.normaliseStatus(r.fields.status), 'failed');
});

run('A4. valid Failed status update verifies and maps to failed', () => {
  const r = protocol.parseAndVerify(message(update('Failed')), KEY);
  assert.strictEqual(r.valid, true);
  assert.strictEqual(protocol.normaliseStatus(r.fields.status), 'failed');
});

run('A5. literal "+" (%2B), "%" (%25), %20 and UTF-8 values are decoded once, then hashed', () => {
  const fields = update('Paid', { paymentinstrumentname: 'A+B 50% Café' });
  const raw = message(fields);
  assert.ok(raw.includes('A%2BB+50%25+Caf%C3%A9'));
  const r = protocol.parseAndVerify(raw, KEY);
  assert.strictEqual(r.valid, true);
  assert.strictEqual(r.fields.paymentinstrumentname, 'A+B 50% Café');
  // %20 is equivalent to '+'
  assert.strictEqual(protocol.parseAndVerify(raw.replace('Caf%C3%A9', 'Caf%C3%A9').replace(/\+50/, '%2050'), KEY).valid, true);
});

run('A6. double-decoding is not applied (old bug: "+" from %2B became a space)', () => {
  const fields = update('Paid', { paymentinstrumentname: 'x+y' });
  const r = protocol.parseAndVerify(message(fields), KEY);
  assert.strictEqual(r.fields.paymentinstrumentname, 'x+y');
  assert.strictEqual(r.valid, true);
});

run('A7. stray "%" not followed by hex is kept literally (official SDK behaviour)', () => {
  const r = protocol.parseMessage('status=Ok&error=100%+sure');
  assert.ok(r.ok);
  assert.strictEqual(r.fields.error, '100% sure');
});

run('A8. malformed: invalid UTF-8 escape is rejected, not thrown', () => {
  const raw = message(update('Paid')).replace('status=Paid', 'status=%E0%A4%A');
  assert.doesNotThrow(() => protocol.parseAndVerify(raw, KEY));
  assert.deepStrictEqual(protocol.parseAndVerify(raw, KEY), { valid: false, error: 'invalid_encoding' });
});

run('A9. malformed: pair without "=", empty key, empty body, non-string, oversized', () => {
  assert.strictEqual(protocol.parseMessage('status=Paid&noequals').error, 'malformed_pair');
  assert.strictEqual(protocol.parseMessage('status=Paid&=x').error, 'malformed_pair');
  assert.strictEqual(protocol.parseMessage('').error, 'empty');
  assert.strictEqual(protocol.parseMessage('&&&').error, 'empty');
  assert.strictEqual(protocol.parseMessage({ status: 'Paid' }).error, 'not_a_string');
  assert.strictEqual(protocol.parseMessage('a=' + 'x'.repeat(17000)).error, 'too_large');
});

run('A10. malformed: duplicate field (e.g. two status values) is rejected', () => {
  const raw = message(update('Cancelled')) + '&status=Paid';
  assert.strictEqual(protocol.parseAndVerify(raw, KEY).error, 'duplicate_field');
  assert.strictEqual(protocol.parseMessage('Status=Paid&status=Paid').error, 'duplicate_field');
});

run('A11. tampered status (signed Awaiting Payment, sent Paid) is rejected', () => {
  const raw = message(update('Awaiting Payment')).replace('status=Awaiting+Payment', 'status=Paid');
  assert.strictEqual(protocol.parseAndVerify(raw, KEY).valid, false);
});

run('A12. tampered amount / reordered fields / wrong key are rejected', () => {
  const raw = message(update('Paid'));
  assert.strictEqual(protocol.parseAndVerify(raw.replace('149.00', '1.00'), KEY).valid, false);
  const [a, b, ...rest] = raw.split('&');
  assert.strictEqual(protocol.parseAndVerify([b, a, ...rest].join('&'), KEY).valid, false);
  assert.strictEqual(protocol.parseAndVerify(raw, 'other-key').valid, false);
});

run('A13. missing hash, non-hex hash, and empty key are rejected', () => {
  const noHash = message(update('Paid')).replace(/&hash=[0-9A-F]+$/, '');
  assert.strictEqual(protocol.parseAndVerify(noHash, KEY).valid, false);
  assert.strictEqual(protocol.parseAndVerify(noHash + '&hash=NOTHEX', KEY).valid, false);
  assert.strictEqual(protocol.parseAndVerify(message(update('Paid')), '').valid, false);
});

run('A14. lowercase hash in message is accepted (comparison is case-insensitive hex)', () => {
  const raw = message(update('Paid')).replace(/hash=([0-9A-F]+)$/, (_, h) => 'hash=' + h.toLowerCase());
  assert.strictEqual(protocol.parseAndVerify(raw, KEY).valid, true);
});

run('A15. Delivered / Refunded / Created / Sent statuses map correctly', () => {
  assert.strictEqual(protocol.normaliseStatus('Delivered'), 'paid');
  assert.strictEqual(protocol.normaliseStatus('Refunded'), 'failed');
  assert.strictEqual(protocol.normaliseStatus('Disputed'), 'failed');
  assert.strictEqual(protocol.normaliseStatus('Created'), 'pending');
  assert.strictEqual(protocol.normaliseStatus('Sent'), 'pending');
  assert.strictEqual(protocol.normaliseStatus(undefined), 'pending');
});

run('A16. initiate response: valid Ok response verifies via provider.verifyResponse()', () => {
  const raw = message({ status: 'Ok', browserurl: 'https://www.paynow.co.zw/Payment/ConfirmPayment/1', pollurl: POLL, paynowreference: '987654' });
  assert.strictEqual(provider.verifyResponse(raw), true);
  assert.strictEqual(provider.verifyResponse(raw.replace('987654', '987655')), false);
  assert.strictEqual(provider._parse(raw).browserurl, 'https://www.paynow.co.zw/Payment/ConfirmPayment/1');
  assert.deepStrictEqual(provider._parse('status=%E0%A4%A'), {});
});

// ── B. Provider: webhook + poll ─────────────────────────────────────────────

run('B1. verifyWebhook() accepts a signed raw body and returns decoded fields', () => {
  const r = provider.verifyWebhook({ rawBody: message(update('Paid')) });
  assert.strictEqual(r.valid, true);
  assert.strictEqual(r.fields.reference, 'INV-2026-0001');
});

run('B2. verifyWebhook() rejects pre-parsed objects (order/encoding unknown)', () => {
  assert.strictEqual(provider.verifyWebhook({ body: update('Paid') }).valid, false);
  assert.strictEqual(provider.verifyWebhook({ rawBody: undefined }).error, 'raw_body_required');
});

run('B3. pollStatus() returns paid only for a hash-verified poll response', async () => {
  pollReplies.set(POLL, message(update('Paid')));
  const ok = await provider.pollStatus({ pollUrl: POLL });
  assert.deepStrictEqual([ok.status, ok.verified, ok.reference, ok.amount], ['paid', true, 'INV-2026-0001', '149.00']);

  pollReplies.set(POLL, message(update('Paid')).replace('149.00', '1.00'));
  const bad = await provider.pollStatus({ pollUrl: POLL });
  assert.deepStrictEqual([bad.status, bad.verified, bad.reason], ['pending', false, 'hash_mismatch']);
});

run('B4. pollStatus() refuses non-Paynow / non-https poll URLs', async () => {
  for (const url of ['https://evil.example/poll', 'http://www.paynow.co.zw/x', 'https://paynow.co.zw.evil.com/x']) {
    const r = await provider.pollStatus({ pollUrl: url });
    assert.strictEqual(r.reason, 'invalid_poll_url', url);
  }
});

// ── C. Subscription webhook (paynowService.processWebhook) ──────────────────

function seedPayment({ status = 'processing', amount = 149 } = {}) {
  db.reset(); pollReplies.clear();
  db.invoices.set(10, { id: 10, invoice_number: 'INV-2026-0001', plan: 'professional', plan_id: 2, billing_cycle: 'monthly', amount });
  db.payments.set(77, { id: 77, invoice_id: 10, company_id: 5, payment_method: 'paynow', status, amount, poll_url: POLL, gateway_reference: '987654', paynow_reference: '987654' });
}

run('C1. Paid callback + confirming poll activates the subscription once', async () => {
  seedPayment();
  pollReplies.set(POLL, message(update('Paid')));
  const r = await service.processWebhook({ rawBody: message(update('Paid')) });
  assert.deepStrictEqual(r, { accepted: true, action: 'activated' });
  assert.strictEqual(db.payments.get(77).status, 'completed');
  assert.strictEqual(db.activations, 1);
});

run('C2. Awaiting Delivery callback activates (poll also Awaiting Delivery)', async () => {
  seedPayment();
  pollReplies.set(POLL, message(update('Awaiting Delivery')));
  const r = await service.processWebhook({ rawBody: message(update('Awaiting Delivery')) });
  assert.strictEqual(r.action, 'activated');
  assert.strictEqual(db.activations, 1);
});

run('C3. repeated callbacks (sequential and concurrent) never duplicate activation', async () => {
  seedPayment();
  pollReplies.set(POLL, message(update('Paid')));
  const raw = message(update('Paid'));
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => service.processWebhook({ rawBody: raw })));
  const again = await service.processWebhook({ rawBody: raw });
  assert.strictEqual(db.activations, 1, `activations=${db.activations}`);
  assert.strictEqual(results.filter((x) => x.action === 'activated').length, 1);
  assert.strictEqual(again.action, 'already_processed');
});

run('C4. tampered status field is rejected before any DB lookup', async () => {
  seedPayment();
  const raw = message(update('Cancelled')).replace('status=Cancelled', 'status=Paid');
  const r = await service.processWebhook({ rawBody: raw });
  assert.deepStrictEqual(r, { accepted: false, action: 'invalid_signature' });
  assert.strictEqual(db.payments.get(77).status, 'processing');
  assert.strictEqual(db.activations, 0);
});

run('C5. missing hash / malformed body is rejected', async () => {
  seedPayment();
  const noHash = message(update('Paid')).replace(/&hash=[0-9A-F]+$/, '');
  assert.strictEqual((await service.processWebhook({ rawBody: noHash })).accepted, false);
  assert.strictEqual((await service.processWebhook({ rawBody: 'status=%E0%A4%A&hash=x' })).accepted, false);
  assert.strictEqual((await service.processWebhook({ rawBody: undefined })).accepted, false);
  assert.strictEqual(db.activations, 0);
});

run('C6. signed Paid callback is NOT trusted if Paynow poll says otherwise', async () => {
  seedPayment();
  pollReplies.set(POLL, message(update('Awaiting Payment')));
  const r = await service.processWebhook({ rawBody: message(update('Paid')) });
  assert.strictEqual(r.action, 'unconfirmed_pending');
  assert.strictEqual(db.payments.get(77).status, 'processing');
  assert.strictEqual(db.activations, 0);
});

run('C7. poll response with bad hash or wrong reference/amount does not activate', async () => {
  seedPayment();
  pollReplies.set(POLL, message(update('Paid')).replace(/hash=[0-9A-F]{4}/, 'hash=0000'));
  assert.strictEqual((await service.processWebhook({ rawBody: message(update('Paid')) })).action, 'unconfirmed_pending');
  pollReplies.set(POLL, message(update('Paid', { reference: 'INV-OTHER' })));
  assert.strictEqual((await service.processWebhook({ rawBody: message(update('Paid')) })).action, 'unconfirmed_pending');
  pollReplies.set(POLL, message(update('Paid', { amount: '1.00' })));
  assert.strictEqual((await service.processWebhook({ rawBody: message(update('Paid')) })).action, 'unconfirmed_pending');
  assert.strictEqual(db.activations, 0);
});

run('C8. signed callback for a different amount is rejected', async () => {
  seedPayment();
  pollReplies.set(POLL, message(update('Paid', { amount: '1.00' })));
  const r = await service.processWebhook({ rawBody: message(update('Paid', { amount: '1.00' })) });
  assert.deepStrictEqual(r, { accepted: false, action: 'mismatch' });
  assert.strictEqual(db.activations, 0);
});

run('C9. Cancelled and Failed callbacks mark the payment failed, no activation', async () => {
  for (const status of ['Cancelled', 'Failed']) {
    seedPayment();
    const r = await service.processWebhook({ rawBody: message(update(status)) });
    assert.deepStrictEqual(r, { accepted: true, action: 'failed' });
    assert.strictEqual(db.payments.get(77).status, 'failed');
    assert.strictEqual(db.payments.get(77).failure_reason, status);
    assert.strictEqual(db.activations, 0);
  }
});

run('C10. Paid callback after Cancelled does not resurrect the payment', async () => {
  seedPayment();
  await service.processWebhook({ rawBody: message(update('Cancelled')) });
  pollReplies.set(POLL, message(update('Paid')));
  const r = await service.processWebhook({ rawBody: message(update('Paid')) });
  assert.strictEqual(r.action, 'already_processed');
  assert.strictEqual(db.activations, 0);
});

run('C11. verifyAndActivate() (user poll) and webhook racing activate once', async () => {
  seedPayment();
  pollReplies.set(POLL, message(update('Paid')));
  await Promise.all([
    service.verifyAndActivate({ payment_id: 77, company_id: 5 }),
    service.processWebhook({ rawBody: message(update('Paid')) }),
    service.verifyAndActivate({ payment_id: 77, company_id: 5 }),
  ]);
  assert.strictEqual(db.activations, 1);
});

// ── D. General-purpose transactions webhook (paynowWebhook.processResult) ───

function seedTxn(status = 'processing') {
  db.reset(); pollReplies.clear();
  db.txns.set('LN-ABC-123456', { id: 1, reference: 'LN-ABC-123456', amount: '25.00', status, poll_url: POLL, customer_email: 'a@b.co' });
}
const txnUpdate = (status, extra) => update(status, { reference: 'LN-ABC-123456', amount: '25.00', ...extra });

run('D1. signed Paid + confirming poll completes the transaction once', async () => {
  seedTxn();
  pollReplies.set(POLL, message(txnUpdate('Paid')));
  const raw = message(txnUpdate('Paid'));
  const rs = await Promise.all([txnWebhook.processResult(raw), txnWebhook.processResult(raw)]);
  assert.deepStrictEqual(rs.map((r) => r.action).sort(), ['already_processed', 'completed']);
  assert.strictEqual(db.txns.get('LN-ABC-123456').status, 'completed');
});

run('D2. tampered / unsigned / unconfirmed callbacks do not complete', async () => {
  seedTxn();
  const forged = message(txnUpdate('Cancelled')).replace('status=Cancelled', 'status=Paid');
  assert.strictEqual((await txnWebhook.processResult(forged)).accepted, false);
  pollReplies.set(POLL, message(txnUpdate('Created')));
  assert.strictEqual((await txnWebhook.processResult(message(txnUpdate('Paid')))).action, 'unconfirmed');
  assert.strictEqual(db.txns.get('LN-ABC-123456').status, 'processing');
});

run('D3. Cancelled callback cancels; reference is matched exactly (no LIKE)', async () => {
  seedTxn();
  const partial = message(txnUpdate('Cancelled', { reference: 'ABC' }));
  assert.strictEqual((await txnWebhook.processResult(partial)).action, 'not_found');
  assert.strictEqual((await txnWebhook.processResult(message(txnUpdate('Cancelled')))).action, 'cancelled');
  assert.strictEqual(db.txns.get('LN-ABC-123456').status, 'cancelled');
});

// ── E. Legacy checkout gateway (server/services/paymentGateway.js) ──────────

run('E1. legacy gateway verifyWebhook() uses the same raw-body verification', () => {
  const gateway = require('../../services/paymentGateway');
  assert.strictEqual(gateway.verifyWebhook(message(update('Paid'))).valid, true);
  assert.strictEqual(gateway.verifyWebhook(message(update('Cancelled')).replace('Cancelled', 'Paid')).valid, false);
  assert.strictEqual(gateway.verifyWebhook({ status: 'Paid' }).valid, false);
});

run('E2. legacy gateway checkStatus() completes only on a verified poll', async () => {
  const gateway = require('../../services/paymentGateway');
  pollReplies.set(POLL, message(update('Paid')));
  assert.strictEqual((await gateway.checkStatus({ gateway_reference: POLL })).status, 'completed');
  pollReplies.set(POLL, message(update('Paid')).replace('149.00', '0.01'));
  assert.strictEqual((await gateway.checkStatus({ gateway_reference: POLL })).status, 'processing');
  pollReplies.set(POLL, message(update('Failed')));
  assert.strictEqual((await gateway.checkStatus({ gateway_reference: POLL })).status, 'failed');
  assert.strictEqual((await gateway.checkStatus({ gateway_reference: 'https://evil.example/x' })).status, 'processing');
});

// ── F. HTTP routes: the raw body reaches the verifier ───────────────────────

function post(server, url, body, type = 'application/x-www-form-urlencoded') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: url, method: 'POST',
      headers: { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let data = ''; res.on('data', (c) => { data += c; }); res.on('end', () => resolve({ status: res.statusCode, data }));
    });
    req.on('error', reject); req.end(body);
  });
}

run('F1. POST /api/payments/paynow/webhook: 200 valid, 400 tampered, idempotent', async () => {
  const express = require('express');
  const app = express();
  app.use(express.json());                       // same global parser as server/index.js
  app.use('/api/payments', require('../billingRoutes'));
  const server = app.listen(0);
  try {
    seedPayment();
    pollReplies.set(POLL, message(update('Paid')));
    const forged = message(update('Cancelled')).replace('status=Cancelled', 'status=Paid');
    assert.strictEqual((await post(server, '/api/payments/paynow/webhook', forged)).status, 400);
    assert.strictEqual(db.activations, 0);
    assert.strictEqual((await post(server, '/api/payments/paynow/webhook', message(update('Paid')))).status, 200);
    assert.strictEqual((await post(server, '/api/payments/paynow/webhook', message(update('Paid')))).status, 200);
    assert.strictEqual(db.activations, 1);
  } finally { server.close(); }
});

run('F2. POST /api/payments/paynow/result: 200 valid, 400 unsigned', async () => {
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/api/payments/paynow', require('../paynowRoutes'));
  const server = app.listen(0);
  try {
    seedTxn();
    pollReplies.set(POLL, message(txnUpdate('Paid')));
    assert.strictEqual((await post(server, '/api/payments/paynow/result', 'reference=LN-ABC-123456&status=Paid')).status, 400);
    assert.strictEqual((await post(server, '/api/payments/paynow/result', message(txnUpdate('Paid')))).status, 200);
    assert.strictEqual(db.txns.get('LN-ABC-123456').status, 'completed');
  } finally { server.close(); }
});

run('F3. POST /api/payments/webhook (legacy checkout): 400 tampered, completes once', async () => {
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/api/payments', require('../../routes/payments'));
  const server = app.listen(0);
  try {
    db.reset(); pollReplies.clear();
    db.payments.set(90, { id: 90, invoice_id: 11, company_id: 5, payment_method: 'ecocash', status: 'processing', amount: '149.00', gateway_reference: POLL });
    pollReplies.set(POLL, message(update('Paid')));
    const forged = message(update('Cancelled')).replace('status=Cancelled', 'status=Paid');
    assert.strictEqual((await post(server, '/api/payments/webhook', forged)).status, 400);
    assert.strictEqual(db.payments.get(90).status, 'processing');
    const raw = message(update('Paid'));
    const rs = await Promise.all([post(server, '/api/payments/webhook', raw), post(server, '/api/payments/webhook', raw)]);
    assert.deepStrictEqual(rs.map((r) => r.status), [200, 200]);
    assert.strictEqual(db.payments.get(90).status, 'completed');
    assert.strictEqual(db.activations, 1);
  } finally { server.close(); }
});

// ── G. Sandbox ──────────────────────────────────────────────────────────────

run('G1. sandbox createPayment() still returns mock URLs (provider in sandbox env)', async () => {
  const modPath = require.resolve('../providers/paynowProvider');
  const saved = { ...process.env };
  process.env.PAYNOW_SANDBOX = 'true';
  delete require.cache[modPath];
  try {
    const sandbox = require('../providers/paynowProvider');
    const result = await sandbox.createPayment({
      amount: 5, reference: 'TEST-REF-001', description: 'Test plan', email: 'test@test.com', name: 'Test User',
      returnUrl: 'https://ai.lumora.co.zw/return', resultUrl: 'https://ai.lumora.co.zw/result',
    });
    assert.strictEqual(result.success, true);
    sandbox.sandboxConfirm('TEST-REF-001');
    const poll = await sandbox.pollStatus({ pollUrl: result.pollUrl });
    assert.deepStrictEqual([poll.status, poll.reference, poll.amount], ['paid', 'TEST-REF-001', '5.00']);
  } finally {
    Object.assign(process.env, saved);
    delete require.cache[modPath];
  }
});

run('G2. sandbox is blocked in production (no mock activation)', () => {
  const modPath = require.resolve('../providers/paynowProvider');
  const saved = { ...process.env };
  process.env.PAYNOW_SANDBOX = 'true'; process.env.NODE_ENV = 'production'; process.env.PAYNOW_ALLOW_MOCK = '';
  delete require.cache[modPath];
  try {
    const p = require('../providers/paynowProvider');
    assert.strictEqual(p.sandboxBlocked, true);
    assert.strictEqual(p.verifyWebhook({ rawBody: 'reference=X&status=Paid' }).valid, false);
  } finally {
    Object.assign(process.env, saved);
    delete require.cache[modPath];
  }
});

// ── Report (sequential: tests share the fake DB) ────────────────────────────
(async () => {
  const origError = console.error; const origWarn = console.warn; const origInfo = console.info;
  let passed = 0; let failed = 0;
  for (const [name, fn] of tests) {
    console.error = console.warn = console.info = () => {};
    try {
      await fn();
      console.error = origError; console.warn = origWarn; console.info = origInfo;
      console.log(`  ✓ ${name}`); passed++;
    } catch (err) {
      console.error = origError; console.warn = origWarn; console.info = origInfo;
      console.error(`  ✗ ${name}\n    ${err.message}`); failed++;
    }
  }
  console.log(`\n${'─'.repeat(40)}`);
  console.log(`Tests: ${passed + failed}  Passed: ${passed}  Failed: ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
})();
