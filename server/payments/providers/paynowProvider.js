'use strict';

const axios  = require('axios');
const BasePaymentProvider = require('./baseProvider');
const protocol = require('../paynowProtocol');

const INTEGRATION_ID  = process.env.PAYNOW_INTEGRATION_ID;
const INTEGRATION_KEY = process.env.PAYNOW_INTEGRATION_KEY;

const PAYNOW_URL = 'https://www.paynow.co.zw/interface/initiatetransaction';
const INITIATE_FIELD_ORDER = [
  'id', 'reference', 'amount', 'additionalinfo', 'returnurl', 'resulturl',
  'authemail', 'authname', 'authphone', 'status',
];

// In-memory sandbox state: invoice_reference → { createdAt, amount, paid }
const _state = new Map();

class PaynowProvider extends BasePaymentProvider {
  get name() { return 'paynow'; }

  // Sandbox when no credentials are set, or PAYNOW_SANDBOX != 'false'
  get sandboxMode() {
    return !INTEGRATION_ID || process.env.PAYNOW_SANDBOX !== 'false';
  }

  // Sandbox payments can be confirmed via an unauthenticated mock route, so
  // they must never run in production.
  get sandboxBlocked() {
    return this.sandboxMode && process.env.NODE_ENV === 'production'
      && process.env.PAYNOW_ALLOW_MOCK !== 'true';
  }

  _hash(orderedValues) {
    return protocol.computeHash(orderedValues, INTEGRATION_KEY || 'sandbox-key');
  }

  _hashFields(fields, order) {
    return this._hash(order
      .filter((field) => Object.prototype.hasOwnProperty.call(fields, field))
      .map((field) => String(fields[field] ?? '')));
  }

  // Returns the decoded fields (lowercased keys), or {} for a malformed message.
  _parse(text) {
    const parsed = protocol.parseMessage(text);
    return parsed.ok ? parsed.fields : {};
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

    if (this.sandboxBlocked) {
      console.error('[PaynowProvider] refusing sandbox payment in production', { reference });
      return { success: false, error: 'Payments are temporarily unavailable — please contact support' };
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
    return protocol.parseAndVerify(rawResponse, INTEGRATION_KEY).valid;
  }

  /**
   * Ask Paynow for the authoritative status of a transaction.
   * 'paid' / 'failed' are only returned for a hash-verified poll response;
   * anything unverifiable is reported as 'pending' so callers never act on it.
   *
   * @returns {Promise<{ status: 'paid'|'failed'|'pending', verified: boolean,
   *   reference?: string, amount?: string, paynowReference?: string, reason?: string }>}
   */
  async pollStatus({ pollUrl, gatewayReference }) {
    const url = pollUrl || gatewayReference;
    if (!url) return { status: 'pending', verified: false, reason: 'no_poll_url' };
    if (this.sandboxMode) return this._sandboxPoll(url);
    if (!protocol.isPaynowUrl(url)) {
      console.error('[PaynowProvider] refusing to poll non-Paynow URL');
      return { status: 'pending', verified: false, reason: 'invalid_poll_url' };
    }

    let raw;
    try {
      const resp = await axios.post(url, '', {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 10000,
        responseType: 'text',
        transformResponse: [(d) => d],
      });
      raw = resp.data;
    } catch {
      return { status: 'pending', verified: false, reason: 'network_error' }; // still pending
    }

    const result = protocol.parseAndVerify(raw, INTEGRATION_KEY);
    if (!result.valid) {
      console.error('[PaynowProvider] poll response failed verification', { error: result.error });
      return { status: 'pending', verified: false, reason: result.error };
    }
    const f = result.fields;
    return {
      status:          protocol.normaliseStatus(f.status),
      verified:        true,
      reason:          f.status,
      reference:       f.reference,
      amount:          f.amount,
      paynowReference: f.paynowreference,
    };
  }

  /**
   * Verify a result-URL status update.
   * @param {{ rawBody: string|Buffer }} params  the unparsed POST body
   * @returns {{ valid: boolean, fields?: object, error?: string }}
   */
  verifyWebhook({ rawBody } = {}) {
    if (this.sandboxBlocked) return { valid: false, error: 'sandbox_blocked' };
    if (typeof rawBody !== 'string' && !Buffer.isBuffer(rawBody)) {
      return { valid: false, error: 'raw_body_required' };
    }
    if (this.sandboxMode) {
      // Sandbox status updates are not signed; still require a well-formed body.
      const parsed = protocol.parseMessage(rawBody);
      return parsed.ok ? { valid: true, fields: parsed.fields } : { valid: false, error: parsed.error };
    }
    if (!INTEGRATION_KEY) return { valid: false, error: 'no_integration_key' };
    return protocol.parseAndVerify(rawBody, INTEGRATION_KEY);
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
    if (!entry) return { status: 'pending', verified: false };
    return entry.paid
      ? { status: 'paid', verified: true, reference: ref, amount: Number(entry.amount).toFixed(2), paynowReference: `SANDBOX-${ref}` }
      : { status: 'pending', verified: true };
  }

  /** Called by the mock-confirm route to simulate the user completing payment. */
  sandboxConfirm(reference) {
    if (this.sandboxBlocked) return false;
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
