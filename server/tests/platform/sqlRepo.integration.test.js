'use strict'
/**
 * Integration test of platform/sqlRepo.js against a REAL MariaDB/MySQL test
 * database that already has migrations 0001–0006 applied.
 *
 * Safety: runs only when LUNARAE_TEST_DB_NAME is set AND contains "test".
 *   LUNARAE_TEST_DB_HOST=127.0.0.1 LUNARAE_TEST_DB_PORT=3307 LUNARAE_TEST_DB_NAME=lunarae_platform_test \
 *   node tests/platform/sqlRepo.integration.test.js
 */
const crypto = require('crypto')
const name = process.env.LUNARAE_TEST_DB_NAME || ''
if (!/test/i.test(name)) { console.log('SKIPPED: set LUNARAE_TEST_DB_NAME (must contain "test") to run against a test database'); process.exit(0) }
process.env.INTEGRATIONS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
process.env.WHATSAPP_MODE = 'mock'

const path = require('path')
const mysql = require(path.join(__dirname, '..', '..', 'node_modules', 'mysql2', 'promise'))
const { createSqlRepo } = require('../../platform/sqlRepo')
const { createWhatsAppService } = require('../../whatsapp/service')
const { createShipmentService } = require('../../logistics/shipmentService')
const { createNotificationEngine } = require('../../logistics/notificationEngine')
const { createWebhookProcessor } = require('../../whatsapp/webhook')
const { createAssistant } = require('../../whatsapp/assistant')
const { createApiKeyService, sha256 } = require('../../integrations/apiKeys')
const { createEventBus } = require('../../platform/eventBus')
const { createMockTransport } = require('../../whatsapp/metaClient')

let passed = 0, failed = 0
const check = (c, m) => { if (c) { passed++; console.log('  ✓ ' + m) } else { failed++; console.log('  ✗ ' + m) } }

;(async () => {
  const db = mysql.createPool({ host: process.env.LUNARAE_TEST_DB_HOST || '127.0.0.1', port: Number(process.env.LUNARAE_TEST_DB_PORT || 3306),
    user: process.env.LUNARAE_TEST_DB_USER || 'root', password: process.env.LUNARAE_TEST_DB_PASS || '', database: name, timezone: '+00:00' })
  const [[{ d }]] = await db.query('SELECT DATABASE() AS d'); if (!/test/i.test(d)) throw new Error('refusing: not a test database')
  const run = crypto.randomBytes(3).toString('hex')
  const A = 700000 + Math.floor(Math.random() * 1000), B = A + 1
  const repo = createSqlRepo(db)
  const transport = createMockTransport()
  const bus = createEventBus({ log: { error: () => {} } })
  const wa = createWhatsAppService({ repo, transportFactory: () => transport })
  const ships = createShipmentService({ repo, bus })
  const notify = createNotificationEngine({ repo, getClient: c => wa.getClient(c), log: { warn() {} } })
  bus.subscribe('shipment.event', p => notify.onShipmentEvent(p))
  const proc = createWebhookProcessor({ repo, assistant: createAssistant({ repo }), getClient: c => wa.getClient(c), log: { error() {}, warn() {} } })
  const keys = createApiKeyService({ repo })

  console.log('\n── SQL repository against', d, '──')
  const pnA = `55${run}1`.replace(/\D/g, '9').slice(0, 15), pnB = `55${run}2`.replace(/\D/g, '9').slice(0, 15)
  const conn = await wa.connect(A, { waba_id: '1234567', phone_number_id: pnA, access_token: 'EAAG' + 'k'.repeat(40) + 'TAIL' })
  check(conn.connected && conn.token_hint === '••••TAIL', 'connect stores integration; only hint returned')
  const [[row]] = await db.query('SELECT access_token_enc FROM whatsapp_integrations WHERE company_id = ?', [A])
  check(row.access_token_enc.startsWith('v1:') && !row.access_token_enc.includes('kkkk'), 'access token encrypted in the database')
  let dupErr = null; try { await wa.connect(B, { waba_id: '7654321', phone_number_id: pnA, access_token: 'EAAG' + 'z'.repeat(40) }) } catch (e) { dupErr = e }
  check(dupErr && dupErr.status === 409, 'UNIQUE phone_number_id blocks a second organisation (409)')
  await wa.connect(B, { waba_id: '7654321', phone_number_id: pnB, access_token: 'EAAG' + 'z'.repeat(40) })

  const msg = (pnid, from, id, text) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: pnid },
    contacts: [{ wa_id: from, profile: { name: 'Rudo' } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] })
  const wid = `wamid.SQL${run}`
  let r = await proc.process(msg(pnA, '263770000001', wid, 'hello'))
  check(r.messages[0] === 'help', 'inbound message processed (contact, conversation, message rows)')
  r = await proc.process(msg(pnA, '263770000001', wid, 'hello'))
  check(r.messages[0] === 'duplicate', 'UNIQUE event_key dedupes a redelivered webhook')
  const [[{ n: msgs }]] = await db.query('SELECT COUNT(*) AS n FROM whatsapp_messages WHERE wa_message_id = ?', [wid])
  check(Number(msgs) === 1, 'message stored once')
  check((await proc.process(msg('99999', '263770000001', `${wid}x`, 'hi'))).ignored === 1, 'unknown phone number ignored')

  const s = await ships.create(A, { customer_wa_id: '263770000001', transport_mode: 'road', border_post: 'Beitbridge', customer_opted_in: true })
  check(/^LUN-/.test(s.reference) && s.current_status === 'registered', `shipment row created (${s.reference})`)
  await repo.setNotificationRule(A, 'customs_cleared', { enabled: true, template_name: 'shipment_update', language: 'en' })
  const before = transport.outbox.length
  const e1 = await ships.addEvent(A, s.id, { event_type: 'customs_cleared', location: 'Beitbridge', idempotency_key: 'k1' })
  const e2 = await ships.addEvent(A, s.id, { event_type: 'customs_cleared', location: 'Beitbridge', idempotency_key: 'k1' })
  check(e1.created && !e2.created && Number(e2.event.id) === Number(e1.event.id), 'UNIQUE (shipment, idempotency_key) makes events idempotent')
  check(transport.outbox.slice(before).filter(o => o.body.type === 'template').length === 1, 'exactly one notification sent (UNIQUE dedupe_key)')
  const [[nl]] = await db.query('SELECT status, wa_message_id FROM notification_logs WHERE company_id = ? AND shipment_id = ?', [A, s.id])
  check(nl.status === 'sent' && /^wamid\.MOCK/.test(nl.wa_message_id), 'notification log row: sent with message id')

  const t = await ships.createTrackingLink(A, s.id)
  const [[tk]] = await db.query('SELECT token_hash FROM shipment_tracking_tokens WHERE company_id = ? AND shipment_id = ?', [A, s.id])
  check(tk.token_hash === sha256(t.token) && tk.token_hash !== t.token, 'tracking token stored as SHA-256 only')
  const pub = await ships.publicTracking(t.token)
  check(pub && pub.status === 'Customs clearance completed' && !JSON.stringify(pub).includes('263770000001'), 'public tracking from SQL: status, no phone number')

  check((await repo.getShipment(B, s.id)) === null, "company B cannot load company A's shipment by id")
  check((await repo.listShipmentEvents(B, s.id)).length === 0, "company B sees none of company A's events")
  check(!(await repo.listConversations(B)).some(c => c.company_id === A), "company B's conversation list excludes company A")

  const k = await keys.create(A, { name: 'erp', scopes: ['shipments:read'] })
  const [[kr]] = await db.query('SELECT key_hash, scopes FROM integration_api_keys WHERE id = ?', [k.id])
  check(kr.key_hash === sha256(k.key) && !JSON.stringify(kr).includes(k.key), 'API key stored as hash only')
  check(Array.isArray((await repo.getApiKeyByHash(sha256(k.key))).scopes), 'scopes JSON round-trips')
  await keys.revoke(A, k.id)
  check(!!(await repo.getApiKeyByHash(sha256(k.key))).revoked_at, 'revocation persisted')

  // Clean up this run's rows (test database only).
  for (const t of ['notification_logs', 'shipment_events', 'shipment_tracking_tokens', 'shipment_documents', 'shipments', 'notification_rules', 'whatsapp_messages',
                   'whatsapp_conversations', 'whatsapp_contacts', 'whatsapp_integrations', 'integration_api_keys', 'integration_audit_log'])
    await db.query(`DELETE FROM ${t} WHERE company_id IN (?, ?)`, [A, B])
  await db.end()
  console.log(`\n  SQL repository integration: ${passed} passed, ${failed} failed\n`)
  process.exitCode = failed ? 1 : 0
})().catch(e => { console.error('FATAL', e.message); process.exitCode = 1 })
