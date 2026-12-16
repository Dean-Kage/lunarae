'use strict'
/**
 * Meta WhatsApp webhook processing (multi-tenant).
 *
 * Lunarae's Meta app receives webhooks for every connected organisation.
 *  - GET verification: hub.verify_token must equal WHATSAPP_VERIFY_TOKEN.
 *  - POST: X-Hub-Signature-256 = HMAC-SHA256(raw body, WHATSAPP_APP_SECRET),
 *    compared in constant time. Unsigned/invalid payloads are rejected before parsing.
 *  - The tenant is resolved ONLY from metadata.phone_number_id → whatsapp_integrations.
 *    Payloads for unknown numbers are ignored (never attributed to a tenant).
 *  - Every message/status is deduplicated (Meta retries deliveries).
 */
const crypto = require('crypto')

function verifyChallenge(query, verifyToken) {
  if (!verifyToken) return null
  const mode = query['hub.mode'], token = query['hub.verify_token'], challenge = query['hub.challenge']
  if (mode !== 'subscribe' || typeof token !== 'string' || typeof challenge !== 'string') return null
  const a = Buffer.from(token), b = Buffer.from(verifyToken)
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? challenge : null
}

function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || !Buffer.isBuffer(rawBody) || typeof header !== 'string' || !header.startsWith('sha256=')) return false
  const expected = Buffer.from('sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex'))
  const given = Buffer.from(header)
  return expected.length === given.length && crypto.timingSafeEqual(expected, given)
}

const STATUS_ORDER = { sent: 1, delivered: 2, read: 3, failed: 4 }

function createWebhookProcessor({ repo, assistant, getClient, log = console, now = () => new Date() }) {
  async function handleMessage(company_id, value, msg) {
    if (!(await repo.recordWebhookEvent(`msg:${msg.id}`, company_id, 'message'))) return 'duplicate'
    const profile = (value.contacts || []).find(c => c.wa_id === msg.from)
    const contact = await repo.upsertContact(company_id, String(msg.from), { profile_name: profile && profile.profile && profile.profile.name })
    let conv = await repo.getOrCreateConversation(company_id, contact.id)
    const at = msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : now()
    await repo.touchInbound(company_id, contact.id, at)
    conv = await repo.updateConversation(company_id, conv.id, { last_inbound_at: at, last_message_at: at })
    const text = msg.type === 'text' ? msg.text && msg.text.body
      : msg.type === 'button' ? msg.button && msg.button.text
      : msg.type === 'interactive' ? (msg.interactive.button_reply || msg.interactive.list_reply || {}).title
      : (msg[msg.type] && msg[msg.type].caption) || null
    const media = ['document', 'image'].includes(msg.type) ? { type: msg.type, ...msg[msg.type] } : null
    try {
      await repo.insertMessage({ company_id, conversation_id: conv.id, direction: 'in', sent_by: 'customer', wa_message_id: msg.id,
                                 msg_type: msg.type, body: text ? String(text).slice(0, 4096) : null, media_id: media && media.id })
    } catch (e) { if (e.code !== 'ER_DUP_ENTRY') throw e; return 'duplicate' }

    const result = await assistant.handle({ company_id, contact: { ...contact, last_inbound_at: at }, conversation: conv, text, media })
    const client = result.replies.length ? await getClient(company_id) : null
    for (const body of result.replies) {
      if (!client) break
      try {
        const { waMessageId } = await client.sendText(contact.wa_id, body, { lastInboundAt: at, now: now().getTime() })
        await repo.insertMessage({ company_id, conversation_id: conv.id, direction: 'out', sent_by: 'ai', wa_message_id: waMessageId, msg_type: 'text', body, status: 'sent' })
      } catch (e) { log.warn('[wa] reply failed:', e.message) }
    }
    await repo.updateConversation(company_id, conv.id, { last_message_at: now() })
    return result.intent
  }

  async function handleStatus(company_id, st) {
    if (!(await repo.recordWebhookEvent(`status:${st.id}:${st.status}`, company_id, 'status'))) return 'duplicate'
    if (!STATUS_ORDER[st.status]) return 'ignored'
    const error = st.status === 'failed' && st.errors && st.errors[0] ? `${st.errors[0].code}: ${st.errors[0].title}`.slice(0, 500) : null
    await repo.updateMessageStatus(company_id, st.id, st.status, error)
    await repo.updateNotificationByWaId(company_id, st.id, st.status)
    return st.status
  }

  return {
    async process(payload) {
      const out = { messages: [], statuses: [], ignored: 0 }
      if (!payload || payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) { out.ignored++; return out }
      for (const entry of payload.entry) {
        for (const change of entry.changes || []) {
          if (change.field !== 'messages' || !change.value) continue
          const value = change.value
          const pnid = value.metadata && value.metadata.phone_number_id
          const integ = pnid ? await repo.getWaIntegrationByPhone(pnid) : null
          if (!integ || integ.status === 'disconnected') { out.ignored++; continue }   // never attribute to a tenant
          for (const m of value.messages || []) {
            try { out.messages.push(await handleMessage(integ.company_id, value, m)) }
            catch (e) { log.error('[wa] message processing failed:', e.message); out.messages.push('error') }
          }
          for (const s of value.statuses || []) {
            try { out.statuses.push(await handleStatus(integ.company_id, s)) }
            catch (e) { log.error('[wa] status processing failed:', e.message); out.statuses.push('error') }
          }
        }
      }
      return out
    },
  }
}

module.exports = { verifyChallenge, verifySignature, createWebhookProcessor }
