'use strict';

const crypto = require('crypto');
const axios  = require('axios');
const BasePaymentProvider = require('./baseProvider');

const INTEGRATION_ID  = process.env.PAYNOW_INTEGRATION_ID;
const INTEGRATION_KEY = process.env.PAYNOW_INTEGRATION_KEY;

const PAYNOW_URL = 'https://www.paynow.co.zw/interface/initiatetransaction';
const INITIATE_FIELD_ORDER = [
  'id', 'reference', 'amount', 'additionalinfo', 'returnurl', 'resulturl',
  'authemail', 'authname', 'authphone', 'status',
];
const STATUS_UPDATE_FIELD_ORDER = ['reference', 'amount', 'paynowreference', 'pollurl', 'status'];

// In-memory sandbox state: invoice_reference → { createdAt, amount, paid }
const _state = new Map();

class PaynowProvider extends BasePaymentProvider {
  get name() { return 'paynow'; }

  // Sandbox when no credentials are set, or PAYNOW_SANDBOX != 'false'
  get sandboxMode() {
    return !INTEGRATION_ID || process.env.PAYNOW_SANDBOX !== 'false';
  }

  _hash(orderedValues) {
    const str = orderedValues.join('') + (INTEGRATION_KEY || 'sandbox-key');
    return crypto.createHash('sha512').update(str).digest('hex').toUpperCase();
  }

  _hashFields(fields, order) {
    return this._hash(order
      .filter((field) => Object.prototype.hasOwnProperty.call(fields, field))
      .map((field) => String(fields[field] ?? '')));
  }

  _parse(text) {
    const map = {};
    String(text).split('&').forEach(pair => {
      const eq = pair.indexOf('=');
      if (eq < 0) return;
      map[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1));
    });
    return map;
  }

  async createPayment({ amount, reference, description, email, name, phone, returnUrl, resultUrl }) {
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return { success: false, error: 'Invalid amount' };
    }
    if (!String(reference || '').trim()) return { success: false, error: 'Missing payment reference' };
    if (!String(description || '').trim()) return { success: false, error: 'Missing payment description' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())) {
      return { success: false, error: 'Missing or invalid customer email' };
    }

    if (this.sandboxMode) return this._sandboxCreate({ amount: numericAmount, reference });

    const fields = {
      id:             INTEGRATION_ID,
      reference,
      amount:         Number(amount).toFixed(2),
      additionalinfo: description || 'Lunarae Subscription',
      returnurl:      returnUrl,
      resulturl:      resultUrl,
      authemail:      String(email).trim().toLowerCase(),
      status:         'Message',
    };
    if (String(name || '').trim()) fields.authname = String(name).trim().slice(0, 255);
    if (String(phone || '').trim()) fields.authphone = String(phone).replace(/\s+/g, '');
    fields.hash = this._hashFields(fields, INITIATE_FIELD_ORDER);

    try {
      const resp = await axios.post(PAYNOW_URL, new URLSearchParams(fields).toString(), {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 15000,
      });
      const data = this._parse(resp.data);

      if (data.status?.toLowerCase() !== 'ok') {
        console.warn('[PaynowProvider] gateway rejected payment', {
          reference, status: data.status, error: data.error || 'Gateway rejected payment',
        });
        return { success: false, error: data.error || 'Gateway rejected payment' };
      }
      if (!this.verifyResponse(resp.data)) {
        console.error('[PaynowProvider] Paynow response hash verification failed', { reference });
        return { success: false, error: 'Hash verification failed' };
      }
      console.info('[PaynowProvider] payment initiated', {
        reference, amount: fields.amount, hasEmail: true, status: data.status,
        hasBrowserUrl: Boolean(data.browserurl), hasPollUrl: Boolean(data.pollurl),
      });
      return {
        success:    true,
        browserUrl: data.browserurl || null,
        pollUrl:    data.pollurl    || null,
        reference:  data.paynowreference || reference,
      };
    } catch (err) {
      const error = err.code === 'ECONNABORTED'
        ? 'Payment gateway timeout'
        : err.response?.status === 401 || err.response?.status === 403
          ? 'Invalid integration credentials'
          : 'Payment gateway unreachable';
      console.error('[PaynowProvider] createPayment failed', {
        reference, error, gatewayStatus: err.response?.status,
        gatewayResponse: err.response?.data || null,
      });
      return { success: false, error };
    }
  }

  verifyResponse(rawResponse) {
    if (this.sandboxMode) return true;
    const pairs = String(rawResponse).split('&').map((pair) => {
      const index = pair.indexOf('=');
      return index < 0 ? null : [
        decodeURIComponent(pair.slice(0, index)).toLowerCase(),
        decodeURIComponent(pair.slice(index + 1)),
      ];
    }).filter(Boolean);
    const hash = pairs.find(([key]) => key === 'hash')?.[1];
    if (!hash) return false;
    return this._hash(pairs.filter(([key]) => key !== 'hash').map(([, value]) => value)) === String(hash).toUpperCase();
  }

  async pollStatus({ pollUrl, gatewayReference }) {
    const url = pollUrl || gatewayReference;
    if (!url) return { status: 'pending' };
    if (this.sandboxMode) return this._sandboxPoll(url);

    try {
      const resp = await axios.post(url, '', {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 10000,
      });
      const data = this._parse(resp.data);
      const s    = data.status?.toLowerCase();

      if (s === 'paid' || s === 'awaiting delivery') {
        return { status: 'paid', paynowReference: data.paynowreference };
      }
      if (s === 'cancelled' || s === 'disputed' || s === 'failed') {
        return { status: 'failed', reason: data.status };
      }
    } catch { /* network failure = still pending */ }
    return { status: 'pending' };
  }

  verifyWebhook({ body }) {
    if (this.sandboxMode) return { valid: true }; // skip hash check in sandbox
    const normalized = Object.fromEntries(
      Object.entries(body || {}).map(([key, value]) => [key.toLowerCase(), value])
    );
    const hash = normalized.hash;
    if (!hash || !INTEGRATION_KEY) return { valid: false };
    if (STATUS_UPDATE_FIELD_ORDER.some((field) => !Object.prototype.hasOwnProperty.call(normalized, field))) {
      return { valid: false };
    }
    const computed = this._hash(STATUS_UPDATE_FIELD_ORDER.map((field) => String(normalized[field] ?? '')));
    return { valid: computed === String(hash).toUpperCase() };
  }

  // ── Sandbox helpers ─────────────────────────────────────────────────────────

  _sandboxCreate({ amount, reference }) {
    _state.set(reference, { createdAt: Date.now(), amount, paid: false });
    const base = process.env.APP_URL || 'http://localhost:4000';
    return {
      success:    true,
      browserUrl: `${base}/api/payments/paynow/mock-confirm/${reference}`,
      pollUrl:    `${base}/api/payments/paynow/mock-poll/${reference}`,
      reference:  `SANDBOX-${reference}`,
    };
  }

  _sandboxPoll(url) {
    const match = String(url).match(/mock-poll\/(.+?)(?:\?|$)/);
    const ref   = match ? match[1] : url;
    const entry = _state.get(ref);
    if (!entry) return { status: 'pending' };
    return entry.paid
      ? { status: 'paid', paynowReference: `SANDBOX-${ref}` }
      : { status: 'pending' };
  }

  /** Called by the mock-confirm route to simulate the user completing payment. */
  sandboxConfirm(reference) {
    const entry = _state.get(reference);
    if (!entry) return false;
    entry.paid = true;
    _state.set(reference, entry);
    return true;
  }

  /** Returns sandbox state for debugging. */
  sandboxState(reference) {
    return _state.get(reference) || null;
  }
}

module.exports = new PaynowProvider();
