'use strict'
/**
 * Communications & logistics platform: WhatsApp Business, shipments/tracking,
 * notifications, public API and outbound integrations. Wires services to a
 * repository (sqlRepo in the app, memoryRepo in tests/demo) and returns routers.
 *
 * Mount order in index.js:
 *   app.use('/api/whatsapp/webhook', platform.webhookRouter)   // BEFORE express.json (raw body for signatures)
 *   app.use('/api', platform.apiRouter)                        // after express.json
 *   app.use('/api/track', platform.trackingRouter)             // public, rate-limited
 *   app.use('/api/v1', platform.publicApiRouter)               // API-key authenticated
 */
const express = require('express')
const { rateLimit } = require('express-rate-limit')
const { createEventBus } = require('./eventBus')
const multer = require('multer')
const { createShipmentService } = require('../logistics/shipmentService')
const { createClientService } = require('../logistics/clientService')
const { createDocStore } = require('../logistics/docStore')
const { createBoeLinkService } = require('../logistics/boeLink')
const { createTransportService } = require('../logistics/transportService')
const { createBillingService } = require('../logistics/billingService')
const { TRANSPORT_DOCS, DOC_TYPES } = require('../logistics/entryPorts')
const { createNotificationEngine } = require('../logistics/notificationEngine')
const { EVENTS, ZW_BORDER_POSTS, TRANSPORT_MODES } = require('../logistics/lifecycle')
const { createWhatsAppService } = require('../whatsapp/service')
const { createAssistant } = require('../whatsapp/assistant')
const { createWebhookProcessor, verifyChallenge, verifySignature } = require('../whatsapp/webhook')
const { createApiKeyService } = require('../integrations/apiKeys')
const { createWebhookDispatcher } = require('../integrations/webhookDispatcher')
const { listAdapters } = require('../integrations/adapters')

function createPlatform({ repo, verify, requireRole, now = () => new Date(), transportFactory = null, http, log = console,
                          companyName = async () => 'your clearing agent', allowHttpWebhooks = false,
                          appSecret = () => process.env.WHATSAPP_APP_SECRET, verifyToken = () => process.env.WHATSAPP_VERIFY_TOKEN,
                          docStore = createDocStore(), mailer = require('../utils/mailer') }) {
  const bus = createEventBus({ log })
  const whatsapp = createWhatsAppService({ repo, transportFactory, now })
  const clients = createClientService({ repo })
  const shipments = createShipmentService({ repo, bus, clients, now })
  const boeLink = createBoeLinkService({ repo, shipments })
  const transport = createTransportService({ repo, shipments, now })
  const billing = createBillingService({ repo, boeLink, mailer, now })
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: docStore.MAX_BYTES, files: 1, fields: 5 } })
  const uploadOne = (req, res, next) => upload.single('file')(req, res, err => {
    if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `File too large. Maximum: ${docStore.MAX_BYTES / 1048576} MB` })
    if (err) return res.status(400).json({ error: 'File upload rejected' })
    next()
  })
  const notifications = createNotificationEngine({ repo, getClient: c => whatsapp.getClient(c), now, log })
  const dispatcher = createWebhookDispatcher({ repo, http, now, log, allowHttp: allowHttpWebhooks })
  const apiKeys = createApiKeyService({ repo })
  const assistant = createAssistant({ repo, companyName })
  const processor = createWebhookProcessor({ repo, assistant, getClient: c => whatsapp.getClient(c), log, now })

  bus.subscribe('shipment.event', p => notifications.onShipmentEvent(p))
  bus.subscribe('shipment.event', p => dispatcher.publish(p.company_id, 'shipment.event', `evt_${p.event.id}`,
    { reference: p.shipment.reference, event_type: p.event.event_type, location: p.event.location, occurred_at: p.event.occurred_at }))

  const wrap = fn => async (req, res) => {
    try { await fn(req, res) } catch (e) {
      // Tables from migration 0006 not installed yet → say so instead of a bare 500.
      if (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146 || e.code === 'ER_BAD_FIELD_ERROR' || e.errno === 1054) {
        log.error('[platform] missing table/column (run the pending migrations):', e.message)
        return res.status(503).json({ error: 'This feature is not installed on this server yet. The administrator needs to run the database update (migrations).', code: 'NOT_INSTALLED' })
      }
      const status = e.status || (e.code === 'ER_DUP_ENTRY' ? 409 : 500)
      if (status >= 500) log.error('[platform]', e.message)
      res.status(status).json({ error: status >= 500 ? 'Internal error' : e.message })
    }
  }
  const company = (req, res, next) => (req.user && req.user.company_id != null ? next()
    : res.status(403).json({ error: 'Your account is not linked to a company' }))
  const member = [verify, company]
  const owner  = [verify, company, requireRole('company_owner', 'super_admin')]

  // ── Meta webhook (raw body) ────────────────────────────────────────────────
  const webhookRouter = express.Router()
  webhookRouter.get('/', (req, res) => {
    const c = verifyChallenge(req.query, verifyToken())
    return c === null ? res.sendStatus(403) : res.status(200).type('text/plain').send(c)
  })
  webhookRouter.post('/', express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
    if (!verifySignature(req.body, req.headers['x-hub-signature-256'], appSecret())) return res.sendStatus(401)
    let payload; try { payload = JSON.parse(req.body.toString('utf8')) } catch { return res.sendStatus(400) }
    try { const r = await processor.process(payload); return res.status(200).json({ received: true, ...(process.env.NODE_ENV === 'test' ? { r } : {}) }) }
    catch (e) { log.error('[wa webhook]', e.message); return res.sendStatus(500) }   // Meta retries; dedupe makes retries safe
  })

  // ── Authenticated organisation API ─────────────────────────────────────────
  const api = express.Router()
  // WhatsApp connection (owner) and health (member)
  api.get('/whatsapp/integration', ...member, wrap(async (req, res) => res.json(await whatsapp.status(req.user.company_id))))
  api.post('/whatsapp/integration', ...owner, wrap(async (req, res) => res.status(201).json(await whatsapp.connect(req.user.company_id, req.body || {}, { userId: req.user.id }))))
  api.post('/whatsapp/integration/test', ...owner, wrap(async (req, res) => res.json(await whatsapp.test(req.user.company_id))))
  api.delete('/whatsapp/integration', ...owner, wrap(async (req, res) => res.json(await whatsapp.disconnect(req.user.company_id, { userId: req.user.id }))))
  // Inbox
  api.get('/whatsapp/conversations', ...member, wrap(async (req, res) => res.json({ conversations: await whatsapp.listConversations(req.user.company_id) })))
  api.get('/whatsapp/conversations/:id/messages', ...member, wrap(async (req, res) => res.json({ messages: await whatsapp.messages(req.user.company_id, req.params.id) })))
  api.post('/whatsapp/conversations/:id/assign', ...member, wrap(async (req, res) => res.json(await whatsapp.assign(req.user.company_id, req.params.id, Number(req.body.user_id) || req.user.id))))
  api.post('/whatsapp/conversations/:id/resume-ai', ...member, wrap(async (req, res) => res.json(await whatsapp.resumeAi(req.user.company_id, req.params.id))))
  api.post('/whatsapp/conversations/:id/reply', ...member, wrap(async (req, res) => res.status(201).json(await whatsapp.agentReply(req.user.company_id, req.params.id, { userId: req.user.id, text: req.body.text }))))
  api.get('/whatsapp/contacts', ...member, wrap(async (req, res) => res.json({ contacts: await repo.listContacts(req.user.company_id) })))
  api.put('/whatsapp/contacts/:waId/level', ...owner, wrap(async (req, res) => res.json(await whatsapp.setContactLevel(req.user.company_id, req.params.waId, req.body.level, { userId: req.user.id }))))
  // Notification rules + delivery report
  api.get('/whatsapp/notification-rules', ...member, wrap(async (req, res) => {
    const rules = await repo.getNotificationRules(req.user.company_id)
    res.json({ rules: Object.entries(EVENTS).map(([event_type, d]) => ({ event_type, label: d.label, essential: d.essential,
      ...(rules.find(r => r.event_type === event_type) || { enabled: false, template_name: null, language: 'en' }) })) })
  }))
  api.put('/whatsapp/notification-rules/:eventType', ...owner, wrap(async (req, res) => {
    if (!EVENTS[req.params.eventType]) return res.status(400).json({ error: 'unknown event type' })
    const { enabled, template_name, language } = req.body || {}
    if (enabled && !/^[a-z0-9_]{1,512}$/.test(String(template_name || ''))) return res.status(400).json({ error: 'an approved template name (lowercase, digits, _) is required to enable a rule' })
    res.json(await repo.setNotificationRule(req.user.company_id, req.params.eventType, { enabled: !!enabled, template_name, language }))
  }))
  api.get('/whatsapp/notifications', ...member, wrap(async (req, res) => res.json({ notifications: await repo.listNotifications(req.user.company_id) })))

  // Clients (importers) and suppliers — any company member can add/edit; owners archive.
  const register = (base, { list, create, get, update, archive }, withShipments) => {
    api.get(`/${base}`, ...member, wrap(async (req, res) => res.json({ [base]: await list(req.user.company_id, { q: req.query.q, archived: req.query.archived === '1' }) })))
    api.post(`/${base}`, ...member, wrap(async (req, res) => res.status(201).json(await create(req.user.company_id, req.body || {}, { userId: req.user.id }))))
    api.get(`/${base}/:id`, ...member, wrap(async (req, res) => {
      const rec = await get(req.user.company_id, req.params.id)
      res.json(withShipments ? { record: rec, shipments: await shipments.list(req.user.company_id, { [withShipments]: rec.id }) } : { record: rec })
    }))
    api.put(`/${base}/:id`, ...member, wrap(async (req, res) => res.json(await update(req.user.company_id, req.params.id, req.body || {}))))
    api.post(`/${base}/:id/archive`, ...owner, wrap(async (req, res) => res.json(await archive(req.user.company_id, req.params.id, !(req.body && req.body.archived === false)))))
  }
  register('clients', { list: clients.listClients, create: (c, b, o) => clients.createClient(c, b, o), get: (c, i) => clients.getClient(c, i),
                        update: (c, i, b) => clients.updateClient(c, i, b), archive: (c, i, a) => clients.archiveClient(c, i, a) }, 'client_id')
  register('suppliers', { list: clients.listSuppliers, create: (c, b, o) => clients.createSupplier(c, b, o), get: (c, i) => clients.getSupplier(c, i),
                          update: (c, i, b) => clients.updateSupplier(c, i, b), archive: (c, i, a) => clients.archiveSupplier(c, i, a) }, null)
  // Ports of entry (reference prefix codes)
  api.get('/entry-ports', ...member, wrap(async (req, res) => res.json({ ports: await clients.listPorts(req.user.company_id) })))
  api.post('/entry-ports', ...owner, wrap(async (req, res) => res.json({ ports: await clients.savePort(req.user.company_id, req.body || {}) })))

  // Shipments
  api.get('/shipments/meta', ...member, (req, res) => res.json({ events: EVENTS, border_posts: ZW_BORDER_POSTS, transport_modes: TRANSPORT_MODES,
                                                                  transport_docs: TRANSPORT_DOCS, doc_types: DOC_TYPES, upload_accept: docStore.ACCEPT,
                                                                  max_upload_mb: docStore.MAX_BYTES / 1048576 }))
  api.get('/shipments', ...member, wrap(async (req, res) => {
    const client_id = req.query.client_id ? Number(req.query.client_id) : undefined
    res.json({ shipments: await shipments.list(req.user.company_id, { client_id }) })
  }))
  api.post('/shipments', ...member, wrap(async (req, res) => {
    const s = await shipments.create(req.user.company_id, req.body || {}, { userId: req.user.id })
    dispatcher.publish(req.user.company_id, 'shipment.created', `shp_${s.id}`, { reference: s.reference, transport_mode: s.transport_mode }).catch(() => {})
    res.status(201).json(s)
  }))
  api.get('/shipments/:id', ...member, wrap(async (req, res) => {
    const cid = req.user.company_id
    const s = await shipments.get(cid, req.params.id)
    const documents = (await repo.listShipmentDocuments(cid, s.id)).map(({ storage_key, ...d }) => ({ ...d, downloadable: !!storage_key }))
    const [client, supplier] = await Promise.all([
      s.client_id ? repo.getClient(cid, s.client_id) : null,
      s.supplier_id ? repo.getSupplier(cid, s.supplier_id) : null,
    ])
    // BOE details are optional: a server without migration 0009 still shows the file.
    const boes = await boeLink.forShipment(cid, s.id).catch(e => { if (e.errno === 1054 || e.code === 'ER_BAD_FIELD_ERROR') return []; throw e })
    const trips = await transport.listTrips(cid).then(list => list.filter(t => t.shipment && t.shipment.id === s.id))
      .catch(e => { if (e.errno === 1146 || e.errno === 1054 || e.code === 'ER_NO_SUCH_TABLE' || e.code === 'ER_BAD_FIELD_ERROR') return []; throw e })
    res.json({ shipment: s, client, supplier, events: await shipments.timeline(cid, s.id), documents, boes, trips, checklist: shipments.checklist(s, documents, boes) })
  }))
  api.get('/shipments/:id/boe-candidates', ...member, wrap(async (req, res) => {
    await shipments.get(req.user.company_id, req.params.id)
    res.json({ boes: await boeLink.candidates(req.user.company_id) })
  }))
  api.post('/shipments/:id/boes', ...member, wrap(async (req, res) => {
    res.status(201).json(await boeLink.link(req.user.company_id, req.params.id, req.body && req.body.boe_id, { userId: req.user.id }))
  }))
  api.delete('/shipments/:id/boes/:boeId', ...member, wrap(async (req, res) => res.json(await boeLink.unlink(req.user.company_id, req.params.id, req.params.boeId))))
  api.patch('/shipments/:id', ...member, wrap(async (req, res) => res.json(await shipments.update(req.user.company_id, req.params.id, req.body || {}))))
  api.post('/shipments/:id/documents', ...member, uploadOne, wrap(async (req, res) => {
    const cid = req.user.company_id
    await shipments.get(cid, req.params.id)                              // 404 before anything is written to disk
    if (!req.file) return res.status(400).json({ error: 'choose a file to upload' })
    const stored = await docStore.save(cid, { buffer: req.file.buffer, originalname: req.file.originalname })
    try {
      const d = await shipments.addDocument(cid, req.params.id, { ...stored, doc_type: req.body && req.body.doc_type }, { userId: req.user.id })
      const { storage_key, ...pub } = d
      res.status(201).json(pub)
    } catch (e) { await docStore.remove(stored.storage_key); throw e }
  }))
  api.get('/shipments/:id/documents/:docId/download', ...member, wrap(async (req, res) => {
    const d = await shipments.getDocument(req.user.company_id, req.params.id, req.params.docId)
    if (!d.storage_key) return res.status(404).json({ error: 'This document has no stored file (e.g. received on WhatsApp).' })
    const stream = docStore.open(d.storage_key)
    const name = (d.filename || `document-${d.id}`).replace(/[^\w.\- ()]/g, '_')
    res.setHeader('Content-Type', d.mime_type || 'application/octet-stream')
    // The app fetches with ?disposition=inline and saves the blob itself; a plain link gets an attachment.
    const inline = req.query.disposition === 'inline'
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${name}"`)
    if (inline) res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")   // never run anything from an uploaded file
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'private, no-store')
    stream.on('error', () => { if (!res.headersSent) res.status(500).end(); else res.destroy() })
    stream.pipe(res)
  }))
  api.post('/shipments/:id/events', ...member, wrap(async (req, res) => {
    const r = await shipments.addEvent(req.user.company_id, req.params.id, req.body || {}, { userId: req.user.id })
    res.status(r.created ? 201 : 200).json(r)
  }))
  api.post('/shipments/:id/tracking-link', ...member, wrap(async (req, res) => {
    const { token, expires_at } = await shipments.createTrackingLink(req.user.company_id, req.params.id, { days: Number(req.body && req.body.days) || 30 })
    res.status(201).json({ url: `${process.env.SITE_URL || 'https://ai.lumora.co.zw'}/track/${token}`, token, expires_at })
  }))

  // ── Transport: organisation type, fleet, partners, trips ───────────────────
  const T = '/transport'
  api.get(`${T}/profile`, ...member, wrap(async (req, res) => res.json({ ...(await transport.profile(req.user.company_id)),
    trip_statuses: transport.TRIP_STATUS, progress: transport.PROGRESS, vehicle_types: transport.VEHICLE_TYPES })))
  api.put(`${T}/profile`, ...owner, wrap(async (req, res) => res.json(await transport.setType(req.user.company_id, req.body && req.body.company_type))))
  api.get(`${T}/vehicles`, ...member, wrap(async (req, res) => res.json({ vehicles: await transport.listVehicles(req.user.company_id) })))
  api.post(`${T}/vehicles`, ...member, wrap(async (req, res) => res.status(201).json(await transport.saveVehicle(req.user.company_id, req.body))))
  api.put(`${T}/vehicles/:id`, ...member, wrap(async (req, res) => res.json(await transport.saveVehicle(req.user.company_id, req.body, req.params.id))))
  api.get(`${T}/drivers`, ...member, wrap(async (req, res) => res.json({ drivers: await transport.listDrivers(req.user.company_id) })))
  api.post(`${T}/drivers`, ...member, wrap(async (req, res) => res.status(201).json(await transport.saveDriver(req.user.company_id, req.body))))
  api.put(`${T}/drivers/:id`, ...member, wrap(async (req, res) => res.json(await transport.saveDriver(req.user.company_id, req.body, req.params.id))))
  api.get(`${T}/partners`, ...member, wrap(async (req, res) => res.json({ partners: await transport.listPartners(req.user.company_id) })))
  api.post(`${T}/partners`, ...owner, wrap(async (req, res) => res.status(201).json(await transport.requestPartner(req.user.company_id, req.body && req.body.code, { userId: req.user.id }))))
  api.post(`${T}/partners/:id/respond`, ...owner, wrap(async (req, res) => res.json(await transport.respondPartner(req.user.company_id, req.params.id, !!(req.body && req.body.accept), { userId: req.user.id }))))
  api.post(`${T}/partners/:id/end`, ...owner, wrap(async (req, res) => res.json(await transport.endPartner(req.user.company_id, req.params.id, { userId: req.user.id }))))
  api.get(`${T}/trips`, ...member, wrap(async (req, res) => res.json({ trips: await transport.listTrips(req.user.company_id) })))
  api.post(`${T}/trips`, ...member, wrap(async (req, res) => res.status(201).json(await transport.createTrip(req.user.company_id, req.body, { userId: req.user.id }))))
  api.get(`${T}/trips/:id`, ...member, wrap(async (req, res) => res.json(await transport.getTrip(req.user.company_id, req.params.id))))
  api.post(`${T}/trips/:id/respond`, ...member, wrap(async (req, res) => res.json(await transport.respond(req.user.company_id, req.params.id, !!(req.body && req.body.accept), { reason: req.body && req.body.reason, userId: req.user.id }))))
  api.post(`${T}/trips/:id/assign`, ...member, wrap(async (req, res) => res.json(await transport.assign(req.user.company_id, req.params.id, req.body || {}, { userId: req.user.id }))))
  api.post(`${T}/trips/:id/progress`, ...member, wrap(async (req, res) => res.json(await transport.progress(req.user.company_id, req.params.id, req.body || {}, { userId: req.user.id }))))
  api.post(`${T}/trips/:id/cancel`, ...member, wrap(async (req, res) => res.json(await transport.cancel(req.user.company_id, req.params.id, { reason: req.body && req.body.reason, userId: req.user.id }))))
  api.post(`${T}/trips/:id/driver-link`, ...member, wrap(async (req, res) => {
    const { token, expires_at } = await transport.driverLink(req.user.company_id, req.params.id, { days: req.body && req.body.days })
    res.status(201).json({ url: `${process.env.SITE_URL || 'https://ai.lumora.co.zw'}/drive/${token}`, token, expires_at })
  }))

  // ── Agency billing (invoices to clients) ───────────────────────────────────
  const B = '/billing'
  api.get(`${B}/settings`, ...member, wrap(async (req, res) => res.json({ ...(await billing.settings(req.user.company_id)), currencies: billing.CURRENCIES, methods: billing.METHODS })))
  api.put(`${B}/settings`, ...owner, wrap(async (req, res) => res.json(await billing.saveSettings(req.user.company_id, req.body))))
  api.get(`${B}/fee-items`, ...member, wrap(async (req, res) => res.json({ items: await billing.listFeeItems(req.user.company_id) })))
  api.post(`${B}/fee-items`, ...owner, wrap(async (req, res) => res.status(201).json(await billing.saveFeeItem(req.user.company_id, req.body))))
  api.put(`${B}/fee-items/:id`, ...owner, wrap(async (req, res) => res.json(await billing.saveFeeItem(req.user.company_id, req.body, req.params.id))))
  api.get(`${B}/boe-lines`, ...member, wrap(async (req, res) => res.json({ lines: await billing.boeLines(req.user.company_id, req.query.shipment_id) })))
  api.get(`${B}/clients/:id/balance`, ...member, wrap(async (req, res) => res.json(await billing.clientBalance(req.user.company_id, Number(req.params.id)))))
  api.get(`${B}/invoices`, ...member, wrap(async (req, res) => res.json({ invoices: await billing.list(req.user.company_id, req.query) })))
  api.post(`${B}/invoices`, ...member, wrap(async (req, res) => res.status(201).json(await billing.createDraft(req.user.company_id, req.body, { userId: req.user.id }))))
  api.get(`${B}/invoices/:id`, ...member, wrap(async (req, res) => res.json(await billing.get(req.user.company_id, req.params.id))))
  api.put(`${B}/invoices/:id`, ...member, wrap(async (req, res) => res.json(await billing.updateDraft(req.user.company_id, req.params.id, req.body))))
  api.delete(`${B}/invoices/:id`, ...member, wrap(async (req, res) => res.json(await billing.deleteDraft(req.user.company_id, req.params.id))))
  api.post(`${B}/invoices/:id/issue`, ...member, wrap(async (req, res) => res.json(await billing.issue(req.user.company_id, req.params.id, req.body || {}, { userId: req.user.id }))))
  api.post(`${B}/invoices/:id/void`, ...owner, wrap(async (req, res) => res.json(await billing.void(req.user.company_id, req.params.id, { reason: req.body && req.body.reason, userId: req.user.id }))))
  api.post(`${B}/invoices/:id/email`, ...member, wrap(async (req, res) => res.json(await billing.emailInvoice(req.user.company_id, req.params.id, req.body || {}, { userId: req.user.id }))))
  api.get(`${B}/invoices/:id/emails`, ...member, wrap(async (req, res) => res.json({ emails: await billing.emailLog(req.user.company_id, req.params.id) })))
  api.post(`${B}/invoices/:id/payments`, ...member, wrap(async (req, res) => res.status(201).json(await billing.recordPayment(req.user.company_id, req.params.id, req.body, { userId: req.user.id }))))

  // Integrations (owner)
  api.get('/integrations/adapters', ...member, (req, res) => res.json({ adapters: listAdapters() }))
  api.get('/integrations/api-keys', ...owner, wrap(async (req, res) => res.json({ keys: await apiKeys.list(req.user.company_id), scopes: apiKeys.SCOPES })))
  api.post('/integrations/api-keys', ...owner, wrap(async (req, res) => res.status(201).json(await apiKeys.create(req.user.company_id, req.body || {}, { userId: req.user.id }))))
  api.post('/integrations/api-keys/:id/rotate', ...owner, wrap(async (req, res) => res.status(201).json(await apiKeys.rotate(req.user.company_id, req.params.id, { userId: req.user.id }))))
  api.delete('/integrations/api-keys/:id', ...owner, wrap(async (req, res) => res.json({ revoked: await apiKeys.revoke(req.user.company_id, req.params.id, { userId: req.user.id }) })))
  api.get('/integrations/webhooks', ...owner, wrap(async (req, res) => res.json({ webhooks: (await repo.listWebhookSubs(req.user.company_id)).map(({ secret_enc, ...s }) => s), events: dispatcher.EVENT_TYPES })))
  api.post('/integrations/webhooks', ...owner, wrap(async (req, res) => res.status(201).json(await dispatcher.subscribe(req.user.company_id, req.body || {}, { userId: req.user.id }))))
  api.delete('/integrations/webhooks/:id', ...owner, wrap(async (req, res) => res.json({ removed: await repo.deleteWebhookSub(req.user.company_id, req.params.id) })))
  api.get('/integrations/deliveries', ...owner, wrap(async (req, res) => res.json({ deliveries: await repo.listDeliveries(req.user.company_id) })))
  api.get('/integrations/audit', ...owner, wrap(async (req, res) => res.json({ audit: await repo.listAudit(req.user.company_id) })))

  // ── Public tracking (no login; unguessable token; rate-limited) ────────────
  const trackingRouter = express.Router()
  trackingRouter.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }))
  trackingRouter.get('/:token', wrap(async (req, res) => {
    const t = await shipments.publicTracking(req.params.token)
    return t ? res.json(t) : res.status(404).json({ error: 'Tracking link not found or expired' })
  }))

  // ── Driver link (no login; secret per-trip link; rate-limited) ─────────────
  const driverRouter = express.Router()
  driverRouter.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }))
  driverRouter.get('/:token', wrap(async (req, res) => {
    const v = await transport.driverView(req.params.token)
    return v ? res.json(v) : res.status(404).json({ error: 'This driver link is not valid any more. Ask the transport office for a new one.' })
  }))
  driverRouter.post('/:token', wrap(async (req, res) => res.json(await transport.driverUpdate(req.params.token, req.body || {}))))

  // ── Public API v1 (organisation API keys) ──────────────────────────────────
  const v1 = express.Router()
  const byRef = async (req) => { const s = await repo.getShipmentByRef(req.apiClient.company_id, req.params.ref); if (!s) { const e = new Error('Shipment not found'); e.status = 404; throw e } return s }
  v1.post('/shipments', apiKeys.middleware('shipments:write'), wrap(async (req, res) => {
    const s = await shipments.create(req.apiClient.company_id, req.body || {}, { source: 'api' })
    await repo.audit(req.apiClient.company_id, { actor_api_key_id: req.apiClient.key_id, action: 'api.shipment_created', detail: { reference: s.reference } })
    res.status(201).json({ reference: s.reference, status: s.current_status })
  }))
  v1.get('/shipments/:ref', apiKeys.middleware('shipments:read'), wrap(async (req, res) => {
    const s = await byRef(req)
    res.json({ reference: s.reference, status: s.current_status, status_at: s.current_status_at, transport_mode: s.transport_mode,
               origin: s.origin, destination: s.destination, border_post: s.border_post, events: await shipments.timeline(req.apiClient.company_id, s.id) })
  }))
  v1.post('/shipments/:ref/events', apiKeys.middleware('events:write'), wrap(async (req, res) => {
    const s = await byRef(req)
    const idem = req.headers['idempotency-key'] || (req.body && req.body.idempotency_key)
    const r = await shipments.addEvent(req.apiClient.company_id, s.id, { ...(req.body || {}), idempotency_key: idem }, { source: 'api' })
    res.status(r.created ? 201 : 200).json({ created: r.created, event_id: r.event.id })
  }))

  let timer = null
  return {
    webhookRouter, apiRouter: api, trackingRouter, driverRouter, publicApiRouter: v1,
    services: { bus, whatsapp, shipments, clients, boeLink, transport, billing, notifications, dispatcher, apiKeys, assistant, processor },
    startBackgroundJobs(intervalMs = 5 * 60 * 1000) {
      if (timer) return
      timer = setInterval(() => { notifications.retryDue().catch(() => {}); dispatcher.retryDue().catch(() => {}) }, intervalMs)
      timer.unref && timer.unref()
    },
  }
}

module.exports = { createPlatform }
