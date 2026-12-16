/**
 * Payment Gateway Service
 *
 * Supports Paynow Zimbabwe (EcoCash, ZIPIT, Visa, Mastercard).
 * Falls back to mock mode when PAYNOW_INTEGRATION_ID is not set.
 *
 * Paynow docs: https://developers.paynow.co.zw
 *
 * Required env vars for live mode:
 *   PAYNOW_INTEGRATION_ID   — from Paynow merchant dashboard
 *   PAYNOW_INTEGRATION_KEY  — integration key / secret
 *   PAYNOW_TEST_MODE        — 'true' to use Paynow sandbox
 */

const crypto   = require('crypto')
const axios    = require('axios')
const protocol = require('../payments/paynowProtocol')

const INTEGRATION_ID  = process.env.PAYNOW_INTEGRATION_ID
const INTEGRATION_KEY = process.env.PAYNOW_INTEGRATION_KEY
const TEST_MODE       = process.env.PAYNOW_TEST_MODE === 'true'
// Keep the legacy checkout flow consistent with the shared provider: explicit
// sandbox mode must never contact the live Paynow endpoints.
const MOCK_MODE       = !INTEGRATION_ID || process.env.PAYNOW_SANDBOX !== 'false'
// Mock payments auto-complete after 5s and activate the plan. In production
// that hands out paid plans for free, so fail closed instead.
const MOCK_BLOCKED    = MOCK_MODE && process.env.NODE_ENV === 'production'
  && process.env.PAYNOW_ALLOW_MOCK !== 'true'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

console.info('[GATEWAY] Paynow mode:', MOCK_MODE ? (MOCK_BLOCKED ? 'MOCK (BLOCKED in production)' : 'MOCK') : 'LIVE', {
  hasIntegrationId:  Boolean(INTEGRATION_ID),
  hasIntegrationKey: Boolean(INTEGRATION_KEY),
  PAYNOW_SANDBOX:    process.env.PAYNOW_SANDBOX ?? '(unset)',
  NODE_ENV:          process.env.NODE_ENV ?? '(unset)',
})

/* ── In-memory mock state (dev only) ────────────────────── */
const _mock = new Map() // payment_id → { createdAt, shouldFail }

/* ── Paynow hash helper ─────────────────────────────────── */
// Hash must be computed in the same field insertion order as the POST body.
// Using Object.entries preserves that order exactly — a fixed REMOTE_FIELD_ORDER
// placed 'status' last but the fields object inserts it 8th, causing a mismatch.
function paynowHash(fields) {
  const str = Object.entries(fields)
    .filter(([key]) => key.toLowerCase() !== 'hash')
    .map(([, value]) => String(value ?? ''))
    .join('') + INTEGRATION_KEY
  return crypto.createHash('sha512').update(str).digest('hex').toUpperCase()
}

/* ── Paynow message decoding / verification ─────────────── */
// Shared with the subscription provider — see server/payments/paynowProtocol.js.
function parsePaynowResponse(text) {
  const parsed = protocol.parseMessage(text)
  return parsed.ok ? parsed.fields : {}
}

function verifyResponseHash(text) {
  if (MOCK_MODE) return true
  return protocol.parseAndVerify(text, INTEGRATION_KEY).valid
}

/**
 * Verify a result-URL status update from its raw (unparsed) body.
 * Returns { valid, fields?, error? }.
 */
function verifyWebhook(rawBody) {
  if (MOCK_BLOCKED) return { valid: false, error: 'mock_blocked' }
  if (typeof rawBody !== 'string' && !Buffer.isBuffer(rawBody)) return { valid: false, error: 'raw_body_required' }
  if (MOCK_MODE) {
    const parsed = protocol.parseMessage(rawBody)
    return parsed.ok ? { valid: true, fields: parsed.fields } : { valid: false, error: parsed.error }
  }
  if (!INTEGRATION_KEY) return { valid: false, error: 'no_integration_key' }
  return protocol.parseAndVerify(rawBody, INTEGRATION_KEY)
}

/* ══════════════════════════════════════════════════════════
   initiate — start a payment
   Returns: { success, reference, instructions, redirect_url, error }
════════════════════════════════════════════════════════════ */
async function initiate({ payment_id, payment_method, amount, phone, email, name, reference, description, return_url, result_url }) {
  const numericAmount = Number(amount)
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) return { success: false, error: 'Invalid amount' }
  if (!String(reference || '').trim()) return { success: false, error: 'Missing payment reference' }
  if (!String(description || '').trim()) return { success: false, error: 'Missing payment description' }
  if (!EMAIL_RE.test(String(email || '').trim())) return { success: false, error: 'Missing or invalid customer email' }
  if (String(name || '').trim().length < 2) return { success: false, error: 'Missing customer name' }
  if (phone && !/^\+?[0-9\s-]{8,20}$/.test(String(phone))) return { success: false, error: 'Invalid customer phone number' }
  if (MOCK_BLOCKED) {
    console.error('[GATEWAY] refusing mock payment in production — set PAYNOW_INTEGRATION_ID and PAYNOW_SANDBOX=false', { reference })
    return { success: false, error: 'Payments are temporarily unavailable — please contact support' }
  }
  if (MOCK_MODE) {
    return _mockInitiate({ payment_id, payment_method, amount, phone })
  }

  const baseUrl = TEST_MODE
    ? 'https://www.paynow.co.zw/interface/remotetransaction'
    : 'https://www.paynow.co.zw/interface/remotetransaction'

  const isMobile = ['ecocash', 'zipit'].includes(payment_method)

  // Build Paynow fields
  const fields = {
    id:             INTEGRATION_ID,
    reference:      reference,
    amount:         numericAmount.toFixed(2),
    additionalinfo: description,
    returnurl:      return_url,
    resulturl:      result_url,
    authemail:      String(email).trim().toLowerCase(),
    status:         'Message',
  }
  if (String(name || '').trim()) fields.authname = String(name).trim().slice(0, 255)
  if (String(phone || '').trim()) fields.authphone = String(phone).replace(/\s+/g, '')
  if (isMobile) {
    fields.method = payment_method === 'ecocash' ? 'ecocash' : 'zipit'
    fields.phone  = (phone || '').replace(/\s+/g, '')
  }
  fields.hash = paynowHash(fields)
  console.info('[GATEWAY] initiating Paynow payment', {
    reference,
    amount: fields.amount,
    hasEmail: Boolean(fields.authemail),
    hasName: Boolean(fields.authname),
    hasPhone: Boolean(fields.authphone),
  })

  try {
    const form  = new URLSearchParams(fields)
    const resp  = await axios.post(baseUrl, form.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 15000,
    })
    const data = parsePaynowResponse(resp.data)

    if (data.status?.toLowerCase() !== 'ok') {
      console.warn('[GATEWAY] Paynow rejected raw response:', resp.data)
      return { success: false, error: data.error || 'Gateway rejected payment' }
    }
    // Warn on hash mismatch but do not abort — if status=ok, Paynow accepted the
    // request and (for EcoCash) already sent the USSD push. Killing the response
    // here causes a false 422 even though the payment is in progress.
    // Not fatal: the poll URL is only trusted once a hash-verified poll
    // response comes back (checkStatus), so a forged response cannot complete
    // a payment. Logged as an error because with correct decoding a mismatch
    // means a wrong integration key or a tampered response.
    if (!verifyResponseHash(resp.data)) {
      console.error('[GATEWAY] Paynow initiate response hash mismatch — continuing since status=ok', { reference })
    }

    const instructions = isMobile
      ? payment_method === 'ecocash'
        ? `USSD push sent to ${phone}. Approve the payment on your phone or dial *151*2# to complete.`
        : `Bank transfer initiated to ${phone}. Confirm on your ZIPIT app.`
      : null

    return {
      success:      true,
      reference:    data.paynowreference || reference,
      poll_url:     data.pollurl || null,
      redirect_url: data.browserurl || data.redirecturl || null,
      instructions,
    }
  } catch (err) {
    console.error('[GATEWAY] Paynow error:', err.message)
    return { success: false, error: 'Gateway unreachable — please try again' }
  }
}

/* ══════════════════════════════════════════════════════════
   checkStatus — poll a payment's current status
   Returns: { status: 'processing'|'completed'|'failed', error? }
════════════════════════════════════════════════════════════ */
async function checkStatus({ payment_id, gateway_reference, payment_method, created_at }) {
  if (MOCK_BLOCKED) return { status: 'processing' }
  if (MOCK_MODE) {
    return _mockCheckStatus(payment_id)
  }

  if (!gateway_reference || !protocol.isPaynowUrl(gateway_reference)) return { status: 'processing' }

  let raw
  try {
    const resp = await axios.post(gateway_reference, '', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 10000,
      responseType: 'text',
      transformResponse: [d => d],
    })
    raw = resp.data
  } catch (err) {
    return { status: 'processing' }
  }

  // Only a hash-verified poll response may complete or fail a payment.
  const result = protocol.parseAndVerify(raw, INTEGRATION_KEY)
  if (!result.valid) {
    console.error('[GATEWAY] poll response failed verification', { error: result.error })
    return { status: 'processing' }
  }
  const outcome = protocol.normaliseStatus(result.fields.status)
  const details = { reference: result.fields.reference, amount: result.fields.amount }
  if (outcome === 'paid')   return { status: 'completed', ...details }
  if (outcome === 'failed') return { status: 'failed', error: result.fields.status, ...details }
  return { status: 'processing' }
}

/* ══════════════════════════════════════════════════════════
   MOCK IMPLEMENTATIONS
════════════════════════════════════════════════════════════ */
function _mockInitiate({ payment_id, payment_method, phone }) {
  const shouldFail = (phone || '').toLowerCase().includes('fail')
  _mock.set(payment_id, { createdAt: Date.now(), shouldFail })

  const INSTRUCTIONS = {
    ecocash:    `USSD push sent to ${phone}. Approve the payment on your phone or dial *151*2# to complete.`,
    zipit:      `Transfer initiated to ${phone}. Confirm the payment in your ZIPIT banking app.`,
    visa:       null,
    mastercard: null,
  }

  const redirect_url = ['visa', 'mastercard'].includes(payment_method)
    ? null  // card payments are handled inline in checkout (mock)
    : null

  return {
    success:      true,
    reference:    `MOCK-${payment_id}-${Date.now()}`,
    instructions: INSTRUCTIONS[payment_method] || null,
    redirect_url,
  }
}

function _mockCheckStatus(payment_id) {
  const entry = _mock.get(payment_id)
  if (!entry) return { status: 'processing' }

  const elapsed = Date.now() - entry.createdAt

  if (elapsed < 5000) return { status: 'processing' }

  _mock.delete(payment_id)
  if (entry.shouldFail) return { status: 'failed', error: 'Payment declined by mobile money provider' }
  return { status: 'completed' }
}

module.exports = { initiate, checkStatus, verifyWebhook, MOCK_MODE }
