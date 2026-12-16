'use strict'
/**
 * Event-driven WhatsApp shipment notifications.
 *
 * A notification is sent only when ALL hold:
 *  - the organisation enabled a rule for this event type with an approved template;
 *  - the shipment has a customer WhatsApp number;
 *  - that customer opted in (notify_level 'all', or 'essential' for essential events);
 *  - the organisation's WhatsApp integration is connected.
 * Business-initiated messages always use an approved template (Meta policy).
 * Dedupe: one notification per (shipment, event, recipient) via a unique key.
 * Failures retry with exponential backoff, up to MAX_ATTEMPTS.
 */
const { EVENTS, labelOf } = require('./lifecycle')

const MAX_ATTEMPTS = 5
const backoffMs = attempts => Math.min(60, 2 ** attempts) * 60 * 1000   // 2, 4, 8, 16, 32 … min (cap 60)

function createNotificationEngine({ repo, getClient, now = () => new Date(), log = console }) {
  async function send(logRow, shipment, event, rule) {
    const client = await getClient(logRow.company_id)
    if (!client) {
      await repo.updateNotification(logRow.id, { status: 'skipped', error: 'WhatsApp not connected' })
      return { status: 'skipped' }
    }
    const params = [shipment.reference, labelOf(event.event_type), event.location || shipment.border_post || '—',
                    new Date(event.occurred_at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC']
    const attempts = (logRow.attempts || 0) + 1
    try {
      const { waMessageId } = await client.sendTemplate(logRow.wa_id, rule.template_name, rule.language || 'en', params)
      await repo.updateNotification(logRow.id, { status: 'sent', attempts, wa_message_id: waMessageId, error: null, next_attempt_at: null })
      return { status: 'sent', waMessageId }
    } catch (e) {
      const permanent = e.code === 'WA_POLICY'
      await repo.updateNotification(logRow.id, {
        status: 'failed', attempts, error: String(e.message).slice(0, 500),
        next_attempt_at: permanent || attempts >= MAX_ATTEMPTS ? null : new Date(now().getTime() + backoffMs(attempts)),
      })
      log.warn(`[notify] ${logRow.dedupe_key} failed (attempt ${attempts}): ${e.message}`)
      return { status: 'failed' }
    }
  }

  return {
    MAX_ATTEMPTS,
    async onShipmentEvent({ company_id, shipment, event }) {
      const def = EVENTS[event.event_type]
      if (!def || !shipment.customer_wa_id) return { status: 'no_recipient' }
      const rules = await repo.getNotificationRules(company_id)
      const rule = rules.find(r => r.event_type === event.event_type)
      if (!rule || !rule.enabled || !rule.template_name) return { status: 'rule_disabled' }
      const contact = await repo.getContact(company_id, shipment.customer_wa_id)
      const level = contact ? contact.notify_level : 'none'
      if (level === 'none' || (level === 'essential' && !def.essential)) return { status: 'not_opted_in' }
      const claimed = await repo.claimNotification({
        company_id, shipment_id: shipment.id, event_id: event.id, contact_id: contact.id, wa_id: shipment.customer_wa_id,
        template_name: rule.template_name, dedupe_key: `ship:${shipment.id}:evt:${event.id}:to:${shipment.customer_wa_id}`,
      })
      if (!claimed) return { status: 'duplicate' }
      return send(claimed, shipment, event, rule)
    },

    /** Retry failed notifications whose backoff has elapsed (call from a timer). */
    async retryDue() {
      const due = await repo.listRetryableNotifications(now(), MAX_ATTEMPTS)
      const results = []
      for (const n of due) {
        const shipment = await repo.getShipment(n.company_id, n.shipment_id)
        const events = shipment ? await repo.listShipmentEvents(n.company_id, n.shipment_id) : []
        const event = events.find(e => Number(e.id) === Number(n.event_id))
        const rule = (await repo.getNotificationRules(n.company_id)).find(r => event && r.event_type === event.event_type)
        const contact = await repo.getContact(n.company_id, n.wa_id)
        if (!shipment || !event || !rule || !rule.enabled || !contact || contact.notify_level === 'none') {
          await repo.updateNotification(n.id, { status: 'skipped', next_attempt_at: null, error: 'no longer eligible' })
          results.push('skipped'); continue
        }
        results.push((await send(n, shipment, event, rule)).status)
      }
      return results
    },
  }
}

module.exports = { createNotificationEngine, MAX_ATTEMPTS, backoffMs }
