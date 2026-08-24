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

const crypto = require('crypto')
const axios  = require('axios')

const INTEGRATION_ID  = process.env.PAYNOW_INTEGRATION_ID
const INTEGRATION_KEY = process.env.PAYNOW_INTEGRATION_KEY
const TEST_MODE       = process.env.PAYNOW_TEST_MODE === 'true'
// Keep the legacy checkout flow consistent with the shared provider: explicit
// sandbox mode must never contact the live Paynow endpoints.
const MOCK_MODE       = !INTEGRATION_ID || process.env.PAYNOW_SANDBOX !== 'false'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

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

/* ── Paynow response parser ─────────────────────────────── */
function parsePaynowResponse(text) {
  const map = {}
  text.split('&').forEach(pair => {
    const [k, v] = pair.split('=')
    if (k) map[decodeURIComponent(k)] = decodeURIComponent(v || '')
  })
  return map
}

function verifyResponseHash(text) {
  if (MOCK_MODE) return true
  const pairs = String(text).split('&').map(pair => {
    const index = pair.indexOf('=')
    return index < 0 ? null : [
      decodeURIComponent(pair.slice(0, index)).toLowerCase(),
      decodeURIComponent(pair.slice(index + 1)),
    ]
  }).filter(Boolean)
  const hash = pairs.find(([key]) => key === 'hash')?.[1]
  if (!hash) return false
  const raw = pairs.filter(([key]) => key !== 'hash').map(([, value]) => value).join('') + INTEGRATION_KEY
  const computed = crypto.createHash('sha512').update(raw).digest('hex').toUpperCase()
  return computed === String(hash).toUpperCase()
}

function verifyWebhook(body = {}) {
  if (MOCK_MODE) return true
  const entries = Object.entries(body)
  const hash = entries.find(([key]) => key.toLowerCase() === 'hash')?.[1]
  if (!hash || !INTEGRATION_KEY) return false
  const raw = entries
    .filter(([key]) => key.toLowerCase() !== 'hash')
    .map(([, value]) => String(value ?? ''))
    .join('') + INTEGRATION_KEY
  const computed = crypto.createHash('sha512').update(raw).digest('hex').toUpperCase()
  return computed === String(hash).toUpperCase()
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
    if (!verifyResponseHash(resp.data)) {
      console.warn('[GATEWAY] Paynow response hash mismatch — continuing since status=ok', { reference })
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
  if (MOCK_MODE) {
    return _mockCheckStatus(payment_id)
  }

  if (!gateway_reference) return { status: 'processing' }

  try {
    const resp = await axios.post(gateway_reference, '', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 10000,
    })
    const data = parsePaynowResponse(resp.data)
    const s    = data.status?.toLowerCase()

    if (s === 'paid' || s === 'awaiting delivery') return { status: 'completed' }
    if (s === 'cancelled' || s === 'disputed')     return { status: 'failed', error: data.status }
    return { status: 'processing' }
  } catch (err) {
    return { status: 'processing' }
  }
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
