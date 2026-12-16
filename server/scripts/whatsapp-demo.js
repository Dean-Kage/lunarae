'use strict'
/**
 * Safe local demonstration of the WhatsApp + logistics platform.
 * In-memory repository, mocked Meta transport: no database, no network,
 * no real WhatsApp messages. Run:  node server/scripts/whatsapp-demo.js
 */
const crypto = require('crypto')
process.env.INTEGRATIONS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
process.env.WHATSAPP_MODE = 'mock'
const { createMemoryRepo } = require('../platform/memoryRepo')
const { createEventBus } = require('../platform/eventBus')
const { createWhatsAppService } = require('../whatsapp/service')
const { createShipmentService } = require('../logistics/shipmentService')
const { createNotificationEngine } = require('../logistics/notificationEngine')
const { createWebhookProcessor } = require('../whatsapp/webhook')
const { createAssistant } = require('../whatsapp/assistant')
const { createMockTransport } = require('../whatsapp/metaClient')

const say = (who, text) => console.log(`\n${who}\n  ${String(text).replace(/\n/g, '\n  ')}`)
let n = 0
const inbound = (from, text, extra) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: {
  metadata: { phone_number_id: '106540000000001' }, contacts: [{ wa_id: from, profile: { name: 'Rudo' } }],
  messages: [{ from, id: `wamid.DEMO${++n}`, timestamp: String(Math.floor(Date.now() / 1000)), ...(extra || { type: 'text', text: { body: text } }) }] } }] }] })

;(async () => {
  const COMPANY = 1, repo = createMemoryRepo(), transport = createMockTransport(), bus = createEventBus()
  const wa = createWhatsAppService({ repo, transportFactory: () => transport })
  const ships = createShipmentService({ repo, bus })
  const notify = createNotificationEngine({ repo, getClient: c => wa.getClient(c) })
  bus.subscribe('shipment.event', p => notify.onShipmentEvent(p))
  const proc = createWebhookProcessor({ repo, assistant: createAssistant({ repo, companyName: async () => 'Demo Clearing (Pvt) Ltd' }), getClient: c => wa.getClient(c) })
  const lastText = () => { const o = transport.outbox[transport.outbox.length - 1]; return o.body.text ? o.body.text.body : `[template ${o.body.template.name}] ${o.body.template.components[0].parameters.map(p => p.text).join(' | ')}` }

  console.log('══ Lunarae WhatsApp demo (mock mode — nothing leaves this machine) ══')
  const st = await wa.connect(COMPANY, { waba_id: '1029384756', phone_number_id: '106540000000001', access_token: 'EAAG-demo-token-' + 'x'.repeat(30) })
  say('1. Organisation connects WhatsApp', `${st.verified_name} · ${st.display_phone} · token ${st.token_hint} (stored encrypted)`)

  await proc.process(inbound('263771234567', 'Hi'))
  say('2. Customer: "Hi"', ''); say('   Assistant →', lastText())

  const s = await ships.create(COMPANY, { customer_name: 'Rudo M', customer_wa_id: '263771234567', origin: 'Durban', destination: 'Harare',
    transport_mode: 'road', border_post: 'Beitbridge', customer_opted_in: true })
  for (const ev of ['arrived_at_border', 'customs_cleared', 'delivered'])
    await repo.setNotificationRule(COMPANY, ev, { enabled: true, template_name: 'shipment_update', language: 'en' })
  say('3. Agent registers shipment (customer consent recorded)', `${s.reference}: Durban → Harare via Beitbridge`)

  await ships.addEvent(COMPANY, s.id, { event_type: 'arrived_at_border', location: 'Beitbridge', idempotency_key: 'a1' })
  say('4. Event "arrived at border" → template notification', lastText())

  await proc.process(inbound('263771234567', `Where is ${s.reference}?`))
  say(`5. Customer: "Where is ${s.reference}?"`, ''); say('   Assistant →', lastText())

  await ships.addEvent(COMPANY, s.id, { event_type: 'documents_required', location: 'Beitbridge', note: 'Copy of the supplier invoice', idempotency_key: 'd1' })
  await proc.process(inbound('263771234567', 'status?'))
  say('6. Documents required; customer asks "status?"', lastText())

  await proc.process(inbound('263771234567', null, { type: 'document', document: { id: 'media-1', mime_type: 'application/pdf', filename: 'invoice.pdf', file_size: 182000 } }))
  say('7. Customer sends invoice.pdf', lastText())

  await proc.process(inbound('263779999999', `Where is ${s.reference}?`))
  say('8. A DIFFERENT number asks about the same reference', lastText())

  await proc.process(inbound('263771234567', 'AGENT'))
  say('9. Customer: "AGENT" → human handover', lastText())
  const conv = (await repo.listConversations(COMPANY)).find(c => c.status === 'human')
  await wa.agentReply(COMPANY, conv.id, { userId: 42, text: 'Hi Rudo, thanks — we have your invoice and are lodging the entry now.' })
  say('   Agent reply (logged as agent) →', lastText())

  await ships.addEvent(COMPANY, s.id, { event_type: 'customs_cleared', location: 'Beitbridge', idempotency_key: 'c1' })
  say('10. Customs cleared → notification', lastText())

  const link = await ships.createTrackingLink(COMPANY, s.id)
  const pub = await ships.publicTracking(link.token)
  say('11. Customer tracking link (public view)', `https://ai.lumora.co.zw/track/${link.token.slice(0, 8)}…\n  ${pub.reference}: ${pub.status} — ${pub.events.length} events, no personal data`)

  console.log(`\n══ ${transport.outbox.length} WhatsApp API calls were MOCKED; 0 messages were actually sent. ══\n`)
})().catch(e => { console.error('demo failed:', e); process.exitCode = 1 })
