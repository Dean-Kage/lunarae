'use strict'
/**
 * Minimal in-process event bus. Subscriber failures are isolated and logged:
 * one failing subscriber (e.g. an outbound webhook) never blocks another
 * (e.g. WhatsApp notifications) or the request that published the event.
 */
function createEventBus({ log = console } = {}) {
  const subs = {}
  return {
    subscribe(topic, fn) { (subs[topic] = subs[topic] || []).push(fn) },
    async publish(topic, payload) {
      for (const fn of subs[topic] || []) {
        try { await fn(payload) } catch (e) { log.error(`[bus] ${topic} subscriber failed:`, e.message) }
      }
    },
  }
}
module.exports = { createEventBus }
