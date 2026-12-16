'use strict'
/**
 * Organisation-facing WhatsApp operations: connect / test / disconnect / health,
 * inbox actions (assign, agent reply, resume AI) and opt-in management.
 * Access tokens are encrypted at rest (utils/secretBox) and never returned.
 */
const secretBox = require('../utils/secretBox')
const { createMetaClient, isWithinServiceWindow } = require('./metaClient')

class WaError extends Error { constructor(m, status = 400) { super(m); this.status = status } }
const DIGITS = /^\d{5,32}$/

function createWhatsAppService({ repo, transportFactory = null, now = () => new Date() }) {
  const clientFor = integ => createMetaClient({
    phoneNumberId: integ.phone_number_id,
    accessToken: secretBox.decrypt(integ.access_token_enc),
    transport: transportFactory ? transportFactory(integ) : undefined,
  })
  const publicView = integ => integ && ({
    connected: integ.status === 'connected', status: integ.status, waba_id: integ.waba_id, phone_number_id: integ.phone_number_id,
    display_phone: integ.display_phone, verified_name: integ.verified_name, token_hint: integ.token_hint,
    last_health_at: integ.last_health_at, last_error: integ.last_error,
    mode: (process.env.WHATSAPP_MODE || 'mock').toLowerCase(),
  })

  return {
    publicView,
    /** Used by the webhook processor and notification engine. Null when unavailable. */
    async getClient(company_id) {
      const integ = await repo.getWaIntegration(company_id)
      if (!integ || integ.status !== 'connected') return null
      try { return clientFor(integ) } catch { return null }   // e.g. encryption key missing → fail closed
    },

    async connect(company_id, { waba_id, phone_number_id, access_token }, { userId } = {}) {
      if (!DIGITS.test(String(waba_id || ''))) throw new WaError('waba_id must be the numeric WhatsApp Business Account id')
      if (!DIGITS.test(String(phone_number_id || ''))) throw new WaError('phone_number_id must be the numeric Meta phone number id')
      if (typeof access_token !== 'string' || access_token.length < 20) throw new WaError('access_token is required')
      const access_token_enc = secretBox.encrypt(access_token)                        // throws if no key configured
      const probe = { phone_number_id: String(phone_number_id), access_token_enc }
      let info
      try { info = await clientFor(probe).getPhoneInfo() }
      catch (e) { throw new WaError(`Meta rejected the credentials: ${e.message}`, 422) }
      try {
        const saved = await repo.saveWaIntegration({ company_id, waba_id: String(waba_id), phone_number_id: String(phone_number_id),
          display_phone: info.display_phone_number || null, verified_name: info.verified_name || null, access_token_enc,
          token_hint: secretBox.mask(access_token), status: 'connected', last_health_at: now(), last_error: null, connected_by: userId || null })
        await repo.audit(company_id, { actor_user_id: userId, action: 'whatsapp.connected', detail: { phone_number_id: String(phone_number_id) } })
        return publicView(saved)
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') throw new WaError('This phone number is already connected to another organisation', 409)
        throw e
      }
    },

    async status(company_id) { return publicView(await repo.getWaIntegration(company_id)) || { connected: false } },

    async test(company_id) {
      const integ = await repo.getWaIntegration(company_id)
      if (!integ) throw new WaError('WhatsApp is not connected', 404)
      try {
        const info = await clientFor(integ).getPhoneInfo()
        await repo.updateWaIntegration(company_id, { status: 'connected', last_health_at: now(), last_error: null, display_phone: info.display_phone_number || integ.display_phone })
        return { ok: true, quality_rating: info.quality_rating || null }
      } catch (e) {
        await repo.updateWaIntegration(company_id, { status: 'error', last_error: String(e.message).slice(0, 500), last_health_at: now() })
        return { ok: false, error: e.message }
      }
    },

    async disconnect(company_id, { userId } = {}) {
      await repo.deleteWaIntegration(company_id)
      await repo.audit(company_id, { actor_user_id: userId, action: 'whatsapp.disconnected' })
      return { connected: false }
    },

    async listConversations(company_id) { return repo.listConversations(company_id) },
    async messages(company_id, conversation_id) {
      if (!(await repo.getConversation(company_id, conversation_id))) throw new WaError('Conversation not found', 404)
      return repo.listMessages(company_id, conversation_id)
    },
    async assign(company_id, conversation_id, userId) {
      if (!(await repo.getConversation(company_id, conversation_id))) throw new WaError('Conversation not found', 404)
      return repo.updateConversation(company_id, conversation_id, { status: 'human', assigned_user_id: userId })
    },
    async resumeAi(company_id, conversation_id) {
      if (!(await repo.getConversation(company_id, conversation_id))) throw new WaError('Conversation not found', 404)
      return repo.updateConversation(company_id, conversation_id, { status: 'ai', assigned_user_id: null })
    },
    async agentReply(company_id, conversation_id, { userId, text }) {
      const conv = await repo.getConversation(company_id, conversation_id)
      if (!conv) throw new WaError('Conversation not found', 404)
      if (typeof text !== 'string' || !text.trim() || text.length > 4096) throw new WaError('text must be 1–4096 characters')
      const contact = await repo.getContactById(company_id, conv.contact_id)
      if (!isWithinServiceWindow(conv.last_inbound_at, now().getTime())) {
        throw new WaError('The 24-hour reply window has closed. Send an approved template instead.', 422)
      }
      const client = await this.getClient(company_id)
      if (!client) throw new WaError('WhatsApp is not connected', 409)
      const { waMessageId } = await client.sendText(contact.wa_id, text.trim(), { lastInboundAt: conv.last_inbound_at, now: now().getTime() })
      await repo.updateConversation(company_id, conv.id, { status: 'human', assigned_user_id: conv.assigned_user_id || userId, last_message_at: now() })
      return repo.insertMessage({ company_id, conversation_id: conv.id, direction: 'out', sent_by: 'agent', agent_user_id: userId,
                                  wa_message_id: waMessageId, msg_type: 'text', body: text.trim(), status: 'sent' })
    },
    async setContactLevel(company_id, wa_id, level, { userId } = {}) {
      if (!['all', 'essential', 'none'].includes(level)) throw new WaError('level must be all, essential or none')
      if (!(await repo.getContact(company_id, wa_id))) throw new WaError('Contact not found', 404)
      await repo.audit(company_id, { actor_user_id: userId, action: 'whatsapp.contact_level', detail: { wa_id, level } })
      return repo.setNotifyLevel(company_id, wa_id, level, `agent:${userId}`)
    },
  }
}

module.exports = { createWhatsAppService, WaError }
