'use strict'
/**
 * Meta WhatsApp Business Platform — Cloud API client (one per organisation).
 *
 * Safety: WHATSAPP_MODE defaults to "mock". Real HTTP calls to graph.facebook.com
 * happen ONLY when WHATSAPP_MODE=live. Mock mode records what would be sent and
 * returns fake message ids, so development and tests never message real people.
 *
 * Messaging policy enforced here:
 *  - Free-form messages (text, media, interactive) only inside the 24-hour
 *    customer-service window (since the customer's last inbound message).
 *  - Outside the window, only approved templates may be sent.
 */
const GRAPH = 'https://graph.facebook.com'
const WINDOW_MS = 24 * 60 * 60 * 1000

class WhatsAppPolicyError extends Error { constructor(msg) { super(msg); this.code = 'WA_POLICY' } }
class WhatsAppApiError extends Error {
  constructor(msg, { status, metaCode } = {}) { super(msg); this.code = 'WA_API'; this.status = status; this.metaCode = metaCode }
}

const isWithinServiceWindow = (lastInboundAt, now = Date.now()) =>
  !!lastInboundAt && now - new Date(lastInboundAt).getTime() < WINDOW_MS

/** Records calls instead of sending. Shared outbox makes it inspectable in tests/demo. */
function createMockTransport() {
  const outbox = []
  let n = 0
  return {
    outbox,
    async post(url, body) {
      outbox.push({ url, body })
      if (url.endsWith('/messages') && body.status === 'read') return { data: { success: true } }
      return { data: { messaging_product: 'whatsapp', messages: [{ id: `wamid.MOCK${String(++n).padStart(6, '0')}` }] } }
    },
    async get(url) {
      outbox.push({ url, method: 'GET' })
      return { data: { id: url.split('/').pop().split('?')[0], display_phone_number: '+263 00 000 0000', verified_name: 'Mock Business', quality_rating: 'GREEN' } }
    },
  }
}

function createLiveTransport(accessToken, http = require('axios')) {
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
  const wrap = async fn => {
    try { return await fn() } catch (e) {
      const err = e.response && e.response.data && e.response.data.error
      throw new WhatsAppApiError(err ? err.message : e.message, { status: e.response && e.response.status, metaCode: err && err.code })
    }
  }
  return {
    post: (url, body) => wrap(() => http.post(url, body, { headers, timeout: 20000 })),
    get:  (url)       => wrap(() => http.get(url, { headers, timeout: 20000 })),
  }
}

/**
 * @param {object} o
 * @param {string} o.phoneNumberId   Meta phone number id of the organisation
 * @param {string} [o.accessToken]   decrypted token (live mode only)
 * @param {object} [o.transport]     injected transport (tests)
 */
function createMetaClient({ phoneNumberId, accessToken, transport, apiVersion } = {}) {
  if (!phoneNumberId) throw new Error('phoneNumberId is required')
  const mode = (process.env.WHATSAPP_MODE || 'mock').toLowerCase()
  const t = transport || (mode === 'live' ? createLiveTransport(accessToken) : createMockTransport())
  const base = `${GRAPH}/${apiVersion || process.env.WHATSAPP_API_VERSION || 'v21.0'}/${phoneNumberId}`

  const send = async (to, payload) => {
    if (!/^\d{8,15}$/.test(String(to))) throw new WhatsAppPolicyError('recipient must be an international number without +, e.g. 263771234567')
    const r = await t.post(`${base}/messages`, { messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to), ...payload })
    const id = r.data && r.data.messages && r.data.messages[0] && r.data.messages[0].id
    if (!id) throw new WhatsAppApiError('no message id returned')
    return { waMessageId: id }
  }
  const freeform = (lastInboundAt, now) => {
    if (!isWithinServiceWindow(lastInboundAt, now)) {
      throw new WhatsAppPolicyError('outside the 24-hour customer-service window — use an approved template')
    }
  }

  return {
    mode: transport ? 'injected' : mode,
    transport: t,
    async sendText(to, body, { lastInboundAt, now } = {}) {
      freeform(lastInboundAt, now)
      if (!body || body.length > 4096) throw new WhatsAppPolicyError('text must be 1–4096 characters')
      return send(to, { type: 'text', text: { body, preview_url: false } })
    },
    async sendTemplate(to, name, language = 'en', bodyParams = []) {
      if (!/^[a-z0-9_]{1,512}$/.test(name)) throw new WhatsAppPolicyError('invalid template name')
      const components = bodyParams.length ? [{ type: 'body', parameters: bodyParams.map(v => ({ type: 'text', text: String(v).slice(0, 1024) })) }] : []
      return send(to, { type: 'template', template: { name, language: { code: language }, components } })
    },
    async sendDocument(to, { link, mediaId, filename, caption }, { lastInboundAt, now } = {}) {
      freeform(lastInboundAt, now)
      return send(to, { type: 'document', document: { ...(mediaId ? { id: mediaId } : { link }), filename, caption } })
    },
    async sendButtons(to, body, buttons, { lastInboundAt, now } = {}) {
      freeform(lastInboundAt, now)
      if (!buttons.length || buttons.length > 3) throw new WhatsAppPolicyError('1–3 reply buttons allowed')
      return send(to, { type: 'interactive', interactive: { type: 'button', body: { text: body },
        action: { buttons: buttons.map(b => ({ type: 'reply', reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) } } })
    },
    async markRead(waMessageId) { await t.post(`${base}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: waMessageId }) },
    /** Connection test: reads the phone number's display info from Meta. */
    async getPhoneInfo() {
      const r = await t.get(`${base}?fields=display_phone_number,verified_name,quality_rating`)
      return r.data
    },
  }
}

module.exports = { createMetaClient, createMockTransport, isWithinServiceWindow, WhatsAppPolicyError, WhatsAppApiError, WINDOW_MS }
