'use strict'
/**
 * In-memory repository with the same interface and semantics as sqlRepo.js.
 * Used by automated tests and the local mock demo. Every read/write is
 * scoped by company_id; unique-key behaviour mirrors migration 0006.
 */
function createMemoryRepo() {
  const now = () => new Date()
  const T = { wa: [], hooks: new Set(), contacts: [], convs: [], msgs: [], ships: [], events: [], docs: [], tokens: [],
              rules: [], logs: [], keys: [], subs: [], deliveries: [], conns: [], audit: [],
              clients: [], suppliers: [], ports: [], counters: {}, boes: [],
              companies: [], vehicles: [], drivers: [], partners: [], trips: [], tripEvents: [],
              billingSettings: [], feeItems: [], agencyInvoices: [], invoiceLines: [], payments: [] }
  const ids = {}
  const nextId = t => (ids[t] = (ids[t] || 0) + 1)
  const clone = o => (o ? JSON.parse(JSON.stringify(o)) : o)
  const by = (arr, pred) => arr.find(pred)

  return {
    _tables: T,
    // ── WhatsApp integration ────────────────────────────────────────────────
    async getWaIntegration(company_id) { return clone(by(T.wa, r => r.company_id === company_id)) },
    async getWaIntegrationByPhone(phone_number_id) { return clone(by(T.wa, r => r.phone_number_id === String(phone_number_id))) },
    async saveWaIntegration(rec) {
      const clash = by(T.wa, r => r.phone_number_id === rec.phone_number_id && r.company_id !== rec.company_id)
      if (clash) { const e = new Error('phone number already connected to another organisation'); e.code = 'ER_DUP_ENTRY'; throw e }
      const existing = by(T.wa, r => r.company_id === rec.company_id)
      if (existing) Object.assign(existing, rec, { updated_at: now() })
      else T.wa.push({ id: nextId('wa'), status: 'connected', created_at: now(), ...rec })
      return this.getWaIntegration(rec.company_id)
    },
    async updateWaIntegration(company_id, patch) { const r = by(T.wa, x => x.company_id === company_id); if (r) Object.assign(r, patch) },
    async deleteWaIntegration(company_id) { T.wa = T.wa.filter(r => r.company_id !== company_id) },

    // ── Webhook dedupe ──────────────────────────────────────────────────────
    async recordWebhookEvent(event_key, company_id, kind) {
      if (T.hooks.has(event_key)) return false
      T.hooks.add(event_key); return true
    },

    // ── Contacts / opt-in ───────────────────────────────────────────────────
    async upsertContact(company_id, wa_id, { profile_name } = {}) {
      let c = by(T.contacts, r => r.company_id === company_id && r.wa_id === wa_id)
      if (!c) { c = { id: nextId('contacts'), company_id, wa_id, profile_name: profile_name || null, notify_level: 'none',
                      opt_in_source: null, opt_in_at: null, opt_out_at: null, last_inbound_at: null, created_at: now() }; T.contacts.push(c) }
      else if (profile_name) c.profile_name = profile_name
      return clone(c)
    },
    async getContact(company_id, wa_id) { return clone(by(T.contacts, r => r.company_id === company_id && r.wa_id === wa_id)) },
    async getContactById(company_id, id) { return clone(by(T.contacts, r => r.company_id === company_id && r.id === Number(id))) },
    async setNotifyLevel(company_id, wa_id, level, source) {
      const c = by(T.contacts, r => r.company_id === company_id && r.wa_id === wa_id); if (!c) return null
      c.notify_level = level; c.opt_in_source = source
      if (level === 'none') c.opt_out_at = now(); else { c.opt_in_at = now(); c.opt_out_at = null }
      return clone(c)
    },
    async touchInbound(company_id, contact_id, at) { const c = by(T.contacts, r => r.company_id === company_id && r.id === contact_id); if (c) c.last_inbound_at = at },
    async listContacts(company_id) { return clone(T.contacts.filter(r => r.company_id === company_id)) },

    // ── Conversations / messages ────────────────────────────────────────────
    async getOrCreateConversation(company_id, contact_id) {
      let c = by(T.convs, r => r.company_id === company_id && r.contact_id === contact_id && r.status !== 'closed')
      if (!c) { c = { id: nextId('convs'), company_id, contact_id, status: 'ai', assigned_user_id: null, last_inbound_at: null, last_message_at: null, created_at: now() }; T.convs.push(c) }
      return clone(c)
    },
    async getConversation(company_id, id) { return clone(by(T.convs, r => r.company_id === company_id && r.id === Number(id))) },
    async updateConversation(company_id, id, patch) { const c = by(T.convs, r => r.company_id === company_id && r.id === Number(id)); if (c) Object.assign(c, patch); return clone(c) },
    async listConversations(company_id) { return clone(T.convs.filter(r => r.company_id === company_id)) },
    async insertMessage(rec) {
      if (rec.wa_message_id && by(T.msgs, r => r.wa_message_id === rec.wa_message_id)) { const e = new Error('duplicate wamid'); e.code = 'ER_DUP_ENTRY'; throw e }
      const m = { id: nextId('msgs'), status: 'received', created_at: now(), ...rec }; T.msgs.push(m); return clone(m)
    },
    async updateMessageStatus(company_id, wa_message_id, status, error) {
      const m = by(T.msgs, r => r.company_id === company_id && r.wa_message_id === wa_message_id); if (!m) return false
      m.status = status; if (error) m.error = error; return true
    },
    async listMessages(company_id, conversation_id) { return clone(T.msgs.filter(r => r.company_id === company_id && r.conversation_id === Number(conversation_id))) },

    // ── Shipments ───────────────────────────────────────────────────────────
    async createShipment(rec) {
      if (by(T.ships, r => r.company_id === rec.company_id && r.reference === rec.reference)) { const e = new Error('duplicate reference'); e.code = 'ER_DUP_ENTRY'; throw e }
      const s = { id: nextId('ships'), current_status: 'registered', created_at: now(), updated_at: now(), ...rec }; T.ships.push(s); return clone(s)
    },
    async getShipment(company_id, id) { return clone(by(T.ships, r => r.company_id === company_id && r.id === Number(id))) },
    async getShipmentByRef(company_id, reference) { return clone(by(T.ships, r => r.company_id === company_id && r.reference === reference)) },
    async listShipments(company_id, { client_id } = {}) {
      return clone(T.ships.filter(r => r.company_id === company_id && (client_id == null || r.client_id === Number(client_id))))
    },
    async nextRefNumber(company_id, port_code, period) {
      const k = `${company_id}|${port_code}|${period}`
      T.counters[k] = (T.counters[k] || 0) + 1
      return T.counters[k]
    },
    async listShipmentsByCustomer(company_id, wa_id) { return clone(T.ships.filter(r => r.company_id === company_id && r.customer_wa_id === wa_id)) },
    async updateShipment(company_id, id, patch) { const s = by(T.ships, r => r.company_id === company_id && r.id === Number(id)); if (s) Object.assign(s, patch, { updated_at: now() }); return clone(s) },
    async addShipmentEvent(rec) {
      const dup = by(T.events, r => r.shipment_id === rec.shipment_id && r.idempotency_key === rec.idempotency_key)
      if (dup) return { event: clone(dup), created: false }
      const e = { id: nextId('events'), created_at: now(), ...rec }; T.events.push(e); return { event: clone(e), created: true }
    },
    async listShipmentEvents(company_id, shipment_id) { return clone(T.events.filter(r => r.company_id === company_id && r.shipment_id === Number(shipment_id)).sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at))) },
    async addShipmentDocument(rec) { const d = { id: nextId('docs'), created_at: now(), ...rec }; T.docs.push(d); return clone(d) },
    async listShipmentDocuments(company_id, shipment_id) { return clone(T.docs.filter(r => r.company_id === company_id && r.shipment_id === Number(shipment_id))) },
    async getShipmentDocument(company_id, id) { return clone(by(T.docs, r => r.company_id === company_id && r.id === Number(id))) },

    // ── Clients / suppliers / ports ─────────────────────────────────────────
    async createClient(rec) {
      if (rec.tin && by(T.clients, r => r.company_id === rec.company_id && r.tin === rec.tin)) { const e = new Error('duplicate tin'); e.code = 'ER_DUP_ENTRY'; throw e }
      const c = { id: nextId('clients'), archived_at: null, created_at: now(), updated_at: now(), ...rec }; T.clients.push(c); return clone(c)
    },
    async getClient(company_id, id) { return clone(by(T.clients, r => r.company_id === company_id && r.id === Number(id))) },
    async updateClient(company_id, id, patch) {
      const c = by(T.clients, r => r.company_id === company_id && r.id === Number(id)); if (!c) return null
      if (patch.tin && by(T.clients, r => r.company_id === company_id && r.tin === patch.tin && r.id !== c.id)) { const e = new Error('duplicate tin'); e.code = 'ER_DUP_ENTRY'; throw e }
      Object.assign(c, patch, { updated_at: now() }); return clone(c)
    },
    async listClients(company_id, { q, archived } = {}) {
      const t = (q || '').toLowerCase()
      return clone(T.clients.filter(r => r.company_id === company_id && !!r.archived_at === !!archived &&
        (!t || [r.name, r.tin, r.contact_person].some(v => v && String(v).toLowerCase().includes(t))))
        .map(r => ({ ...r, shipment_count: T.ships.filter(s => s.company_id === company_id && s.client_id === r.id).length }))
        .sort((a, b) => a.name.localeCompare(b.name)))
    },
    async createSupplier(rec) { const s = { id: nextId('suppliers'), archived_at: null, created_at: now(), ...rec }; T.suppliers.push(s); return clone(s) },
    async getSupplier(company_id, id) { return clone(by(T.suppliers, r => r.company_id === company_id && r.id === Number(id))) },
    async updateSupplier(company_id, id, patch) { const s = by(T.suppliers, r => r.company_id === company_id && r.id === Number(id)); if (s) Object.assign(s, patch); return clone(s) },
    async listSuppliers(company_id, { q, archived } = {}) {
      const t = (q || '').toLowerCase()
      return clone(T.suppliers.filter(r => r.company_id === company_id && !!r.archived_at === !!archived &&
        (!t || [r.name, r.country].some(v => v && String(v).toLowerCase().includes(t)))))
    },
    // ── Companies / fleet / partners / trips (tests seed companies with _addCompany) ──
    _addCompany(rec) { const c = { company_type: 'clearing_agent', partner_code: null, ...rec }; T.companies.push(c); return clone(c) },
    async getCompany(id) { return clone(by(T.companies, r => r.id === Number(id))) },
    async getCompanyByPartnerCode(code) { return clone(by(T.companies, r => r.partner_code === code)) },
    async setCompanyType(id, type) { const c = by(T.companies, r => r.id === id); if (c) c.company_type = type },
    async setPartnerCode(id, code) {
      if (by(T.companies, r => r.partner_code === code)) { const e = new Error('dup'); e.code = 'ER_DUP_ENTRY'; throw e }
      const c = by(T.companies, r => r.id === id); if (c && !c.partner_code) c.partner_code = code
    },
    async listVehicles(cid) { return clone(T.vehicles.filter(r => r.company_id === cid)) },
    async getVehicle(cid, id) { return clone(by(T.vehicles, r => r.company_id === cid && r.id === Number(id))) },
    async createVehicle(v) {
      if (by(T.vehicles, r => r.company_id === v.company_id && r.reg_number === v.reg_number)) { const e = new Error('dup'); e.code = 'ER_DUP_ENTRY'; throw e }
      const x = { id: nextId('vehicles'), status: 'active', created_at: now(), ...v }; T.vehicles.push(x); return clone(x)
    },
    async updateVehicle(cid, id, patch) {
      if (patch.reg_number && by(T.vehicles, r => r.company_id === cid && r.reg_number === patch.reg_number && r.id !== Number(id))) { const e = new Error('dup'); e.code = 'ER_DUP_ENTRY'; throw e }
      const v = by(T.vehicles, r => r.company_id === cid && r.id === Number(id)); if (v) Object.assign(v, patch); return clone(v)
    },
    async listDrivers(cid) { return clone(T.drivers.filter(r => r.company_id === cid)) },
    async getDriver(cid, id) { return clone(by(T.drivers, r => r.company_id === cid && r.id === Number(id))) },
    async createDriver(d) { const x = { id: nextId('drivers'), status: 'active', created_at: now(), ...d }; T.drivers.push(x); return clone(x) },
    async updateDriver(cid, id, patch) { const d = by(T.drivers, r => r.company_id === cid && r.id === Number(id)); if (d) Object.assign(d, patch); return clone(d) },
    async getPartnership(a, t) { return clone(by(T.partners, r => r.agent_company_id === a && r.transporter_company_id === t)) },
    async getPartnershipById(id) { return clone(by(T.partners, r => r.id === Number(id))) },
    async createPartnership(p) { const x = { id: nextId('partners'), created_at: now(), updated_at: now(), ...p }; T.partners.push(x); return clone(x) },
    async updatePartnership(id, patch) { const p = by(T.partners, r => r.id === id); if (p) Object.assign(p, patch, { updated_at: now() }); return clone(p) },
    async listPartnershipsFor(cid) {
      const name = id => (by(T.companies, c => c.id === id) || {}).company_name
      return clone(T.partners.filter(p => p.agent_company_id === cid || p.transporter_company_id === cid)
        .map(p => ({ ...p, agent_name: name(p.agent_company_id), transporter_name: name(p.transporter_company_id) })))
    },
    async createTrip(t) { const x = { id: nextId('trips'), created_at: now(), updated_at: now(), driver_token_hash: null, driver_token_expires: null, decline_reason: null, ...t }; T.trips.push(x); return clone(x) },
    async getTrip(id) { return clone(by(T.trips, r => r.id === Number(id))) },
    async getTripByRef(ref) { return clone(by(T.trips, r => r.reference === ref)) },
    async getTripByTokenHash(h) { return clone(by(T.trips, r => r.driver_token_hash && r.driver_token_hash === h)) },
    async updateTrip(id, patch) { const t = by(T.trips, r => r.id === Number(id)); if (t) Object.assign(t, patch, { updated_at: now() }); return clone(t) },
    async listTripsFor(cid) { return clone(T.trips.filter(t => t.carrier_company_id === cid || t.requester_company_id === cid)) },
    async addTripEvent(e) { const x = { id: nextId('tripEvents'), ...e }; T.tripEvents.push(x); return clone(x) },
    async listTripEvents(trip_id) { return clone(T.tripEvents.filter(e => e.trip_id === trip_id)) },

    // ── Agency billing ──────────────────────────────────────────────────────
    async getBillingSettings(cid) { return clone(by(T.billingSettings, r => r.company_id === cid)) },
    async upsertBillingSettings(cid, patch) { let s = by(T.billingSettings, r => r.company_id === cid); if (!s) { s = { company_id: cid }; T.billingSettings.push(s) } Object.assign(s, patch) },
    async listFeeItems(cid) { return clone(T.feeItems.filter(r => r.company_id === cid)) },
    async getFeeItem(cid, id) { return clone(by(T.feeItems, r => r.company_id === cid && r.id === Number(id))) },
    async createFeeItem(f) { const x = { id: nextId('feeItems'), ...f }; T.feeItems.push(x); return clone(x) },
    async updateFeeItem(cid, id, patch) { const f = by(T.feeItems, r => r.company_id === cid && r.id === Number(id)); if (f) Object.assign(f, patch); return clone(f) },
    async nextAgencyInvoiceNumber(cid) { T.counters[`inv|${cid}`] = (T.counters[`inv|${cid}`] || 0) + 1; return T.counters[`inv|${cid}`] },
    async createAgencyInvoice(inv) { const x = { id: nextId('invoices'), number: null, issue_date: null, due_date: null, amount_paid: 0, void_reason: null, created_at: now(), ...inv }; T.agencyInvoices.push(x); return clone(x) },
    async getAgencyInvoice(cid, id) { return clone(by(T.agencyInvoices, r => r.company_id === cid && r.id === Number(id))) },
    async updateAgencyInvoice(cid, id, patch) { const i = by(T.agencyInvoices, r => r.company_id === cid && r.id === Number(id)); if (i) Object.assign(i, patch) },
    async deleteAgencyInvoice(cid, id) {
      const before = T.agencyInvoices.length
      T.agencyInvoices = T.agencyInvoices.filter(r => !(r.company_id === cid && r.id === Number(id) && r.status === 'draft'))
      if (T.agencyInvoices.length < before) T.invoiceLines = T.invoiceLines.filter(l => !(l.company_id === cid && l.invoice_id === Number(id)))
      return T.agencyInvoices.length < before
    },
    async markAgencyInvoiceIssued(cid, id, patch) {
      const i = by(T.agencyInvoices, r => r.company_id === cid && r.id === Number(id) && r.status === 'draft'); if (!i) return false
      Object.assign(i, patch, { status: 'issued' }); return true
    },
    async listAgencyInvoices(cid, { client_id, shipment_id } = {}) {
      return clone(T.agencyInvoices.filter(r => r.company_id === cid && (!client_id || r.client_id === client_id) && (!shipment_id || r.shipment_id === shipment_id))
        .map(r => ({ ...r, client_name: (by(T.clients, c => c.id === r.client_id && c.company_id === cid) || {}).name,
                     shipment_reference: (by(T.ships, s => s.id === r.shipment_id && s.company_id === cid) || {}).reference }))
        .sort((a, b) => b.id - a.id))
    },
    async listAgencyInvoiceLines(cid, invoice_id) { return clone(T.invoiceLines.filter(l => l.company_id === cid && l.invoice_id === invoice_id).sort((a, b) => a.sort - b.sort)) },
    async replaceAgencyInvoiceLines(cid, invoice_id, lines) {
      T.invoiceLines = T.invoiceLines.filter(l => !(l.company_id === cid && l.invoice_id === invoice_id))
      for (const l of lines) T.invoiceLines.push({ id: nextId('invoiceLines'), invoice_id, company_id: cid, ...l })
    },
    async listAgencyPayments(cid, invoice_id) { return clone(T.payments.filter(p => p.company_id === cid && p.invoice_id === invoice_id)) },
    async addAgencyPayment(cid, invoice_id, pay) {
      const i = by(T.agencyInvoices, r => r.company_id === cid && r.id === invoice_id && ['issued', 'part_paid'].includes(r.status))
      if (!i || Math.round((Number(i.total) - Number(i.amount_paid)) * 100) < Math.round(pay.amount * 100)) return false
      i.amount_paid = Math.round((Number(i.amount_paid) + pay.amount) * 100) / 100
      i.status = Math.round(i.amount_paid * 100) >= Math.round(Number(i.total) * 100) ? 'paid' : 'part_paid'
      T.payments.push({ id: nextId('payments'), invoice_id, company_id: cid, created_at: now(), ...pay }); return true
    },

    // ── Bills of Entry (tests seed rows with _addBoe) ───────────────────────
    _addBoe(rec) { const b = { id: nextId('boes'), shipment_id: null, created_at: now(), ...rec }; T.boes.push(b); return clone(b) },
    async getBoe(company_id, id) { return clone(by(T.boes, r => r.company_id === company_id && r.id === Number(id))) },
    async setBoeShipment(company_id, id, shipment_id) { const b = by(T.boes, r => r.company_id === company_id && r.id === Number(id)); if (b) b.shipment_id = shipment_id },
    async listBoesForShipment(company_id, shipment_id) { return clone(T.boes.filter(r => r.company_id === company_id && r.shipment_id === Number(shipment_id)).sort((a, b) => b.id - a.id)) },
    async listUnlinkedBoes(company_id) { return clone(T.boes.filter(r => r.company_id === company_id && !r.shipment_id).sort((a, b) => b.id - a.id)) },
    async listEntryPorts(company_id) { return clone(T.ports.filter(r => r.company_id === company_id)) },
    async upsertEntryPort(company_id, { code, name, active }) {
      const p = by(T.ports, r => r.company_id === company_id && r.code === code)
      if (p) Object.assign(p, { name, active }); else T.ports.push({ id: nextId('ports'), company_id, code, name, active })
    },

    // ── Tracking tokens ─────────────────────────────────────────────────────
    async saveTrackingToken(rec) { T.tokens.push({ id: nextId('tokens'), revoked_at: null, created_at: now(), ...rec }) },
    async getTrackingByHash(token_hash) { return clone(by(T.tokens, r => r.token_hash === token_hash)) },
    async revokeTrackingTokens(company_id, shipment_id) { T.tokens.filter(r => r.company_id === company_id && r.shipment_id === Number(shipment_id)).forEach(r => { r.revoked_at = now() }) },

    // ── Notification rules / logs ───────────────────────────────────────────
    async getNotificationRules(company_id) { return clone(T.rules.filter(r => r.company_id === company_id)) },
    async setNotificationRule(company_id, event_type, { enabled, template_name, language }) {
      let r = by(T.rules, x => x.company_id === company_id && x.event_type === event_type)
      if (!r) { r = { id: nextId('rules'), company_id, event_type }; T.rules.push(r) }
      Object.assign(r, { enabled: !!enabled, template_name: template_name || null, language: language || 'en' }); return clone(r)
    },
    async claimNotification(rec) {
      if (by(T.logs, r => r.dedupe_key === rec.dedupe_key)) return null
      const l = { id: nextId('logs'), status: 'pending', attempts: 0, created_at: now(), ...rec }; T.logs.push(l); return clone(l)
    },
    async updateNotification(id, patch) { const l = by(T.logs, r => r.id === id); if (l) Object.assign(l, patch, { updated_at: now() }); return clone(l) },
    async getNotification(id) { return clone(by(T.logs, r => r.id === id)) },
    async listRetryableNotifications(at, maxAttempts) {
      return clone(T.logs.filter(r => r.status === 'failed' && r.attempts < maxAttempts && r.next_attempt_at && new Date(r.next_attempt_at) <= at))
    },
    async listNotifications(company_id) { return clone(T.logs.filter(r => r.company_id === company_id)) },
    async updateNotificationByWaId(company_id, wa_message_id, status) { const l = by(T.logs, r => r.company_id === company_id && r.wa_message_id === wa_message_id); if (l) l.status = status },

    // ── API keys / outbound webhooks / connections / audit ──────────────────
    async createApiKey(rec) { const k = { id: nextId('keys'), revoked_at: null, last_used_at: null, created_at: now(), ...rec }; T.keys.push(k); return clone(k) },
    async getApiKeyByHash(key_hash) { return clone(by(T.keys, r => r.key_hash === key_hash)) },
    async touchApiKey(id) { const k = by(T.keys, r => r.id === id); if (k) k.last_used_at = now() },
    async listApiKeys(company_id) { return clone(T.keys.filter(r => r.company_id === company_id)) },
    async revokeApiKey(company_id, id) { const k = by(T.keys, r => r.company_id === company_id && r.id === Number(id)); if (!k) return false; k.revoked_at = now(); return true },
    async createWebhookSub(rec) { const s = { id: nextId('subs'), active: 1, created_at: now(), ...rec }; T.subs.push(s); return clone(s) },
    async listWebhookSubs(company_id) { return clone(T.subs.filter(r => r.company_id === company_id)) },
    async deleteWebhookSub(company_id, id) { const before = T.subs.length; T.subs = T.subs.filter(r => !(r.company_id === company_id && r.id === Number(id))); return T.subs.length < before },
    async claimDelivery(rec) {
      if (by(T.deliveries, r => r.webhook_id === rec.webhook_id && r.event_id === rec.event_id)) return null
      const d = { id: nextId('deliveries'), status: 'pending', attempts: 0, created_at: now(), ...rec }; T.deliveries.push(d); return clone(d)
    },
    async updateDelivery(id, patch) { const d = by(T.deliveries, r => r.id === id); if (d) Object.assign(d, patch) },
    async listDeliveries(company_id) { return clone(T.deliveries.filter(r => r.company_id === company_id)) },
    async listRetryableDeliveries(at, maxAttempts) { return clone(T.deliveries.filter(r => r.status === 'failed' && r.attempts < maxAttempts && r.next_attempt_at && new Date(r.next_attempt_at) <= at)) },
    async getWebhookSub(id) { return clone(by(T.subs, r => r.id === id)) },
    async audit(company_id, { actor_user_id = null, actor_api_key_id = null, action, detail = null }) {
      T.audit.push({ id: nextId('audit'), company_id, actor_user_id, actor_api_key_id, action, detail, created_at: now() })
    },
    async listAudit(company_id) { return clone(T.audit.filter(r => r.company_id === company_id)) },
  }
}

module.exports = { createMemoryRepo }
