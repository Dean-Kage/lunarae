'use strict'
/**
 * Outbound event delivery to organisations' systems (ERP / CRM / TMS / accounting).
 *  - Subscriptions are per company; secrets encrypted at rest.
 *  - Each delivery is signed: X-Lunarae-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>
 *    so receivers can verify authenticity and reject replays.
 *  - Exactly-once claim per (subscription, event id); retries with backoff.
 *  - Only https:// targets in production; private/loopback hosts refused (SSRF guard).
 */
const crypto = require('crypto')
const secretBox = require('../utils/secretBox')

const EVENT_TYPES = ['shipment.created', 'shipment.event', 'notification.sent']
const MAX_ATTEMPTS = 6
const backoffMs = n => Math.min(6 * 60, 2 ** n) * 60 * 1000

function validateTargetUrl(raw, { allowHttp = false } = {}) {
  let u; try { u = new URL(String(raw)) } catch { return 'url must be a valid URL' }
  if (u.protocol !== 'https:' && !(allowHttp && u.protocol === 'http:')) return 'url must use https'
  const h = u.hostname.toLowerCase()
  if (h === 'localhost' || h.endsWith('.local') || /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h === '[::1]' || /^\[f[cd]/.test(h)) return 'private or local addresses are not allowed'
  return null
}

function sign(secret, timestamp, body) {
  return `t=${timestamp},v1=${crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`
}

function createWebhookDispatcher({ repo, http = require('axios'), now = () => new Date(), log = console, allowHttp = false }) {
  async function deliver(sub, delivery, payload) {
    const body = JSON.stringify(payload)
    const ts = Math.floor(now().getTime() / 1000)
    const attempts = (delivery.attempts || 0) + 1
    try {
      const secret = secretBox.decrypt(sub.secret_enc)
      const r = await http.post(sub.url, body, { timeout: 10000, maxRedirects: 0, validateStatus: () => true,
        headers: { 'Content-Type': 'application/json', 'X-Lunarae-Event': payload.type, 'X-Lunarae-Delivery': String(delivery.id),
                   'X-Lunarae-Signature': sign(secret, ts, body) } })
      const ok = r.status >= 200 && r.status < 300
      await repo.updateDelivery(delivery.id, { status: ok ? 'delivered' : 'failed', attempts, response_status: r.status, error: ok ? null : `HTTP ${r.status}`,
        next_attempt_at: ok || attempts >= MAX_ATTEMPTS ? null : new Date(now().getTime() + backoffMs(attempts)) })
      return ok
    } catch (e) {
      await repo.updateDelivery(delivery.id, { status: 'failed', attempts, error: String(e.message).slice(0, 500),
        next_attempt_at: attempts >= MAX_ATTEMPTS ? null : new Date(now().getTime() + backoffMs(attempts)) })
      return false
    }
  }

  return {
    EVENT_TYPES, validateTargetUrl: u => validateTargetUrl(u, { allowHttp }),
    async subscribe(company_id, { url, events }, { userId } = {}) {
      const err = validateTargetUrl(url, { allowHttp })
      if (err) { const e = new Error(err); e.status = 400; throw e }
      const evs = Array.isArray(events) && events.length ? events : EVENT_TYPES
      if (evs.some(x => !EVENT_TYPES.includes(x))) { const e = new Error(`events must be from: ${EVENT_TYPES.join(', ')}`); e.status = 400; throw e }
      const secret = `whsec_${crypto.randomBytes(24).toString('base64url')}`
      const sub = await repo.createWebhookSub({ company_id, url: String(url), events: evs, secret_enc: secretBox.encrypt(secret), created_by: userId || null })
      await repo.audit(company_id, { actor_user_id: userId, action: 'webhook.created', detail: { id: sub.id, url: String(url), events: evs } })
      return { id: sub.id, url: String(url), events: evs, secret }   // secret shown once
    },
    /** Publish a company event to all its matching subscriptions. */
    async publish(company_id, type, eventId, data) {
      const subs = (await repo.listWebhookSubs(company_id)).filter(s => s.active && (s.events || []).includes(type))
      const results = []
      for (const sub of subs) {
        const d = await repo.claimDelivery({ company_id, webhook_id: sub.id, event_type: type, event_id: String(eventId) })
        if (!d) { results.push('duplicate'); continue }
        results.push((await deliver(sub, d, { id: String(eventId), type, created_at: now().toISOString(), data })) ? 'delivered' : 'failed')
      }
      return results
    },
    async retryDue() {
      const due = await repo.listRetryableDeliveries(now(), MAX_ATTEMPTS)
      const out = []
      for (const d of due) {
        const sub = await repo.getWebhookSub(d.webhook_id)
        if (!sub || !sub.active || sub.company_id !== d.company_id) { await repo.updateDelivery(d.id, { status: 'failed', next_attempt_at: null, error: 'subscription removed' }); continue }
        out.push(await deliver(sub, d, { id: d.event_id, type: d.event_type, created_at: now().toISOString(), data: { retry: true } }))
      }
      return out
    },
  }
}

module.exports = { createWebhookDispatcher, validateTargetUrl, sign, EVENT_TYPES }
