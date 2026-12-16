'use strict'
/**
 * MySQL/MariaDB repository (tables from migrations/0006_whatsapp_logistics.js).
 * Same interface and semantics as memoryRepo.js. Every statement on an
 * organisation-owned table is scoped by company_id. Dedupe relies on the
 * UNIQUE keys (ER_DUP_ENTRY), not read-then-write, so it is race-safe.
 */
const isDup = e => e && (e.code === 'ER_DUP_ENTRY' || e.errno === 1062)
/** Shipment-file columns added by migration 0008. */
const SHIPMENT_FILE_COLS = ['client_id', 'supplier_id', 'port_code', 'transport_doc_type', 'transport_doc_number',
                            'container_numbers', 'vessel_or_flight', 'expected_arrival']

function createSqlRepo(db) {
  const q = async (sql, params = []) => (await db.query(sql, params))[0]
  const one = async (sql, params) => (await q(sql, params))[0] || null
  const parseJson = (v, d) => { if (v == null) return d; if (typeof v !== 'string') return v; try { return JSON.parse(v) } catch { return d } }

  return {
    // ── WhatsApp integration ────────────────────────────────────────────────
    getWaIntegration: company_id => one('SELECT * FROM whatsapp_integrations WHERE company_id = ? LIMIT 1', [company_id]),
    getWaIntegrationByPhone: pnid => one('SELECT * FROM whatsapp_integrations WHERE phone_number_id = ? LIMIT 1', [String(pnid)]),
    async saveWaIntegration(r) {
      await q(`INSERT INTO whatsapp_integrations
                 (company_id, waba_id, phone_number_id, display_phone, verified_name, access_token_enc, token_hint, status, last_health_at, last_error, connected_by)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE waba_id = VALUES(waba_id), phone_number_id = VALUES(phone_number_id),
                 display_phone = VALUES(display_phone), verified_name = VALUES(verified_name), access_token_enc = VALUES(access_token_enc),
                 token_hint = VALUES(token_hint), status = VALUES(status), last_health_at = VALUES(last_health_at),
                 last_error = VALUES(last_error), connected_by = VALUES(connected_by)`,
        [r.company_id, r.waba_id, r.phone_number_id, r.display_phone || null, r.verified_name || null, r.access_token_enc,
         r.token_hint || null, r.status || 'connected', r.last_health_at || null, r.last_error || null, r.connected_by || null])
      const saved = await this.getWaIntegration(r.company_id)
      if (!saved || saved.phone_number_id !== r.phone_number_id) {
        const e = new Error('phone number already connected to another organisation'); e.code = 'ER_DUP_ENTRY'; throw e
      }
      return saved
    },
    async updateWaIntegration(company_id, patch) {
      const cols = Object.keys(patch).filter(k => ['status', 'last_health_at', 'last_error', 'display_phone', 'verified_name'].includes(k))
      if (!cols.length) return
      await q(`UPDATE whatsapp_integrations SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ?`, [...cols.map(c => patch[c]), company_id])
    },
    deleteWaIntegration: company_id => q('DELETE FROM whatsapp_integrations WHERE company_id = ?', [company_id]),

    // ── Webhook dedupe ──────────────────────────────────────────────────────
    async recordWebhookEvent(event_key, company_id, kind) {
      try { await q('INSERT INTO whatsapp_webhook_events (event_key, company_id, kind) VALUES (?, ?, ?)', [event_key.slice(0, 191), company_id || null, kind]); return true }
      catch (e) { if (isDup(e)) return false; throw e }
    },

    // ── Contacts ────────────────────────────────────────────────────────────
    async upsertContact(company_id, wa_id, { profile_name } = {}) {
      await q(`INSERT INTO whatsapp_contacts (company_id, wa_id, profile_name) VALUES (?, ?, ?)
               ON DUPLICATE KEY UPDATE profile_name = COALESCE(VALUES(profile_name), profile_name)`, [company_id, wa_id, profile_name || null])
      return this.getContact(company_id, wa_id)
    },
    getContact: (company_id, wa_id) => one('SELECT * FROM whatsapp_contacts WHERE company_id = ? AND wa_id = ?', [company_id, wa_id]),
    getContactById: (company_id, id) => one('SELECT * FROM whatsapp_contacts WHERE company_id = ? AND id = ?', [company_id, id]),
    async setNotifyLevel(company_id, wa_id, level, source) {
      await q(`UPDATE whatsapp_contacts SET notify_level = ?, opt_in_source = ?,
                 opt_in_at  = IF(? = 'none', opt_in_at, NOW()), opt_out_at = IF(? = 'none', NOW(), NULL)
               WHERE company_id = ? AND wa_id = ?`, [level, source, level, level, company_id, wa_id])
      return this.getContact(company_id, wa_id)
    },
    touchInbound: (company_id, contact_id, at) => q('UPDATE whatsapp_contacts SET last_inbound_at = ? WHERE company_id = ? AND id = ?', [at, company_id, contact_id]),
    listContacts: company_id => q('SELECT * FROM whatsapp_contacts WHERE company_id = ? ORDER BY last_inbound_at DESC LIMIT 500', [company_id]),

    // ── Conversations / messages ────────────────────────────────────────────
    async getOrCreateConversation(company_id, contact_id) {
      const c = await one("SELECT * FROM whatsapp_conversations WHERE company_id = ? AND contact_id = ? AND status <> 'closed' ORDER BY id DESC LIMIT 1", [company_id, contact_id])
      if (c) return c
      const r = await q('INSERT INTO whatsapp_conversations (company_id, contact_id) VALUES (?, ?)', [company_id, contact_id])
      return this.getConversation(company_id, r.insertId)
    },
    getConversation: (company_id, id) => one('SELECT * FROM whatsapp_conversations WHERE company_id = ? AND id = ?', [company_id, id]),
    async updateConversation(company_id, id, patch) {
      const cols = Object.keys(patch).filter(k => ['status', 'assigned_user_id', 'last_inbound_at', 'last_message_at'].includes(k))
      if (cols.length) await q(`UPDATE whatsapp_conversations SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ? AND id = ?`, [...cols.map(c => patch[c]), company_id, id])
      return this.getConversation(company_id, id)
    },
    listConversations: company_id => q(`SELECT c.*, k.wa_id, k.profile_name FROM whatsapp_conversations c
                                         JOIN whatsapp_contacts k ON k.id = c.contact_id AND k.company_id = c.company_id
                                        WHERE c.company_id = ? ORDER BY c.last_message_at DESC LIMIT 200`, [company_id]),
    async insertMessage(m) {
      const r = await q(`INSERT INTO whatsapp_messages (company_id, conversation_id, direction, sent_by, agent_user_id, wa_message_id, msg_type, body, media_id, status, error)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [m.company_id, m.conversation_id, m.direction, m.sent_by, m.agent_user_id || null, m.wa_message_id || null, m.msg_type, m.body || null, m.media_id || null, m.status || 'received', m.error || null])
      return { id: r.insertId, ...m }
    },
    async updateMessageStatus(company_id, wa_message_id, status, error) {
      const r = await q('UPDATE whatsapp_messages SET status = ?, error = COALESCE(?, error) WHERE company_id = ? AND wa_message_id = ?', [status, error || null, company_id, wa_message_id])
      return r.affectedRows > 0
    },
    listMessages: (company_id, conversation_id) => q('SELECT * FROM whatsapp_messages WHERE company_id = ? AND conversation_id = ? ORDER BY id ASC LIMIT 500', [company_id, conversation_id]),

    // ── Shipments ───────────────────────────────────────────────────────────
    async createShipment(s) {
      // Columns from 0008 are written only when supplied, so this keeps working on a database that has 0006 but not 0008 yet.
      const base = ['company_id', 'reference', 'customer_name', 'customer_wa_id', 'customer_email', 'origin', 'destination', 'transport_mode',
                    'carrier', 'vehicle_reg', 'driver_name', 'border_post', 'current_status', 'current_status_at', 'assigned_user_id', 'notes', 'created_by']
      const v8 = SHIPMENT_FILE_COLS.filter(c => s[c] !== undefined && s[c] !== null)
      const cols = [...base, ...v8]
      const r = await q(`INSERT INTO shipments (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map(c => (s[c] === undefined ? null : s[c])))
      return this.getShipment(s.company_id, r.insertId)
    },
    getShipment: (company_id, id) => one('SELECT * FROM shipments WHERE company_id = ? AND id = ?', [company_id, id]),
    getShipmentByRef: (company_id, reference) => one('SELECT * FROM shipments WHERE company_id = ? AND reference = ?', [company_id, reference]),
    listShipments(company_id, { client_id } = {}) {
      if (client_id != null) return q('SELECT * FROM shipments WHERE company_id = ? AND client_id = ? ORDER BY updated_at DESC LIMIT 500', [company_id, client_id])
      return q('SELECT * FROM shipments WHERE company_id = ? ORDER BY updated_at DESC LIMIT 500', [company_id])
    },
    listShipmentsByCustomer: (company_id, wa_id) => q('SELECT * FROM shipments WHERE company_id = ? AND customer_wa_id = ? ORDER BY updated_at DESC LIMIT 20', [company_id, wa_id]),
    /** Next running number for (company, port, YYYYMM). One atomic statement, safe under concurrent requests. */
    async nextRefNumber(company_id, port_code, period) {
      const r = await q(`INSERT INTO shipment_ref_counters (company_id, port_code, period, last_no) VALUES (?, ?, ?, 1)
                         ON DUPLICATE KEY UPDATE last_no = LAST_INSERT_ID(last_no + 1)`, [company_id, port_code, period])
      if (r.affectedRows === 1) return 1                     // first file for this port this month
      if (r.insertId) return Number(r.insertId)              // LAST_INSERT_ID(expr) is returned as insertId
      const row = await one('SELECT last_no FROM shipment_ref_counters WHERE company_id = ? AND port_code = ? AND period = ?', [company_id, port_code, period])
      return Number(row.last_no)
    },
    async updateShipment(company_id, id, patch) {
      const allowed = ['current_status', 'current_status_at', 'carrier', 'vehicle_reg', 'driver_name', 'border_post', 'assigned_user_id', 'notes', 'customer_wa_id', 'customer_name',
                       'customer_email', 'origin', 'destination', 'transport_mode', 'boe_id', ...SHIPMENT_FILE_COLS.filter(c => c !== 'port_code')]
      const cols = Object.keys(patch).filter(k => allowed.includes(k))
      if (cols.length) await q(`UPDATE shipments SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ? AND id = ?`, [...cols.map(c => patch[c]), company_id, id])
      return this.getShipment(company_id, id)
    },
    async addShipmentEvent(e) {
      try {
        const r = await q(`INSERT INTO shipment_events (company_id, shipment_id, event_type, location, note, occurred_at, idempotency_key, source, created_by)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [e.company_id, e.shipment_id, e.event_type, e.location || null, e.note || null, e.occurred_at, e.idempotency_key, e.source || 'user', e.created_by || null])
        return { event: { id: r.insertId, ...e }, created: true }
      } catch (err) {
        if (!isDup(err)) throw err
        const ev = await one('SELECT * FROM shipment_events WHERE shipment_id = ? AND idempotency_key = ? AND company_id = ?', [e.shipment_id, e.idempotency_key, e.company_id])
        return { event: ev, created: false }
      }
    },
    listShipmentEvents: (company_id, shipment_id) => q('SELECT * FROM shipment_events WHERE company_id = ? AND shipment_id = ? ORDER BY occurred_at ASC, id ASC', [company_id, shipment_id]),
    async addShipmentDocument(d) {
      const base = ['company_id', 'shipment_id', 'contact_id', 'source', 'media_id', 'filename', 'mime_type', 'size_bytes', 'status', 'reject_reason']
      const v8 = ['doc_type', 'storage_key', 'sha256', 'uploaded_by'].filter(c => d[c] !== undefined && d[c] !== null)
      const cols = [...base, ...v8]
      const vals = cols.map(c => (c === 'status' ? d.status || 'received' : d[c] === undefined ? null : d[c]))
      const r = await q(`INSERT INTO shipment_documents (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals)
      return { id: r.insertId, ...d }
    },
    listShipmentDocuments: (company_id, shipment_id) => q('SELECT * FROM shipment_documents WHERE company_id = ? AND shipment_id = ? ORDER BY id ASC', [company_id, shipment_id]),
    getShipmentDocument: (company_id, id) => one('SELECT * FROM shipment_documents WHERE company_id = ? AND id = ?', [company_id, id]),

    // ── Clients / suppliers / ports (migration 0008) ────────────────────────
    async createClient(c) {
      const cols = ['company_id', 'name', 'tin', 'vat_number', 'contact_person', 'email', 'phone', 'wa_id', 'address', 'notes', 'created_by']
      const r = await q(`INSERT INTO clients (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map(k => (c[k] === undefined ? null : c[k])))
      return this.getClient(c.company_id, r.insertId)
    },
    getClient: (company_id, id) => one('SELECT * FROM clients WHERE company_id = ? AND id = ?', [company_id, id]),
    async updateClient(company_id, id, patch) {
      const cols = Object.keys(patch).filter(k => ['name', 'tin', 'vat_number', 'contact_person', 'email', 'phone', 'wa_id', 'address', 'notes', 'archived_at'].includes(k))
      if (cols.length) await q(`UPDATE clients SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ? AND id = ?`, [...cols.map(c => patch[c]), company_id, id])
      return this.getClient(company_id, id)
    },
    listClients(company_id, { q: term, archived } = {}) {
      const where = ['c.company_id = ?', archived ? 'c.archived_at IS NOT NULL' : 'c.archived_at IS NULL']; const p = [company_id]
      if (term) { where.push('(c.name LIKE ? OR c.tin LIKE ? OR c.contact_person LIKE ?)'); const like = `%${term.replace(/[%_\\]/g, '\\$&')}%`; p.push(like, like, like) }
      return q(`SELECT c.*, (SELECT COUNT(*) FROM shipments s WHERE s.company_id = c.company_id AND s.client_id = c.id) AS shipment_count,
                       (SELECT MAX(s.updated_at) FROM shipments s WHERE s.company_id = c.company_id AND s.client_id = c.id) AS last_shipment_at
                  FROM clients c WHERE ${where.join(' AND ')} ORDER BY c.name ASC LIMIT 1000`, p)
    },
    async createSupplier(s) {
      const cols = ['company_id', 'name', 'country', 'address', 'email', 'phone', 'notes', 'created_by']
      const r = await q(`INSERT INTO suppliers (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map(k => (s[k] === undefined ? null : s[k])))
      return this.getSupplier(s.company_id, r.insertId)
    },
    getSupplier: (company_id, id) => one('SELECT * FROM suppliers WHERE company_id = ? AND id = ?', [company_id, id]),
    async updateSupplier(company_id, id, patch) {
      const cols = Object.keys(patch).filter(k => ['name', 'country', 'address', 'email', 'phone', 'notes', 'archived_at'].includes(k))
      if (cols.length) await q(`UPDATE suppliers SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ? AND id = ?`, [...cols.map(c => patch[c]), company_id, id])
      return this.getSupplier(company_id, id)
    },
    listSuppliers(company_id, { q: term, archived } = {}) {
      const where = ['company_id = ?', archived ? 'archived_at IS NOT NULL' : 'archived_at IS NULL']; const p = [company_id]
      if (term) { where.push('(name LIKE ? OR country LIKE ?)'); const like = `%${term.replace(/[%_\\]/g, '\\$&')}%`; p.push(like, like) }
      return q(`SELECT * FROM suppliers WHERE ${where.join(' AND ')} ORDER BY name ASC LIMIT 1000`, p)
    },
    // ── Companies / fleet / partners / trips (migration 0010) ───────────────
    getCompany: id => one('SELECT id, company_name, company_type, partner_code FROM companies WHERE id = ?', [id]),
    getCompanyByPartnerCode: code => one('SELECT id, company_name, company_type, partner_code FROM companies WHERE partner_code = ?', [code]),
    setCompanyType: (id, type) => q('UPDATE companies SET company_type = ? WHERE id = ?', [type, id]),
    setPartnerCode: (id, code) => q('UPDATE companies SET partner_code = ? WHERE id = ? AND partner_code IS NULL', [code, id]),
    listVehicles: cid => q("SELECT * FROM vehicles WHERE company_id = ? ORDER BY status = 'active' DESC, reg_number ASC", [cid]),
    getVehicle: (cid, id) => one('SELECT * FROM vehicles WHERE company_id = ? AND id = ?', [cid, id]),
    async createVehicle(v) {
      const cols = ['company_id', 'reg_number', 'vehicle_type', 'make_model', 'trailer_reg', 'capacity_tonnes', 'status', 'notes'].filter(c => v[c] !== undefined)
      const r = await q(`INSERT INTO vehicles (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map(c => v[c]))
      return this.getVehicle(v.company_id, r.insertId)
    },
    async updateVehicle(cid, id, patch) {
      const cols = Object.keys(patch).filter(k => ['reg_number', 'vehicle_type', 'make_model', 'trailer_reg', 'capacity_tonnes', 'status', 'notes'].includes(k))
      if (cols.length) await q(`UPDATE vehicles SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ? AND id = ?`, [...cols.map(c => patch[c]), cid, id])
      return this.getVehicle(cid, id)
    },
    listDrivers: cid => q("SELECT * FROM drivers WHERE company_id = ? ORDER BY status = 'active' DESC, full_name ASC", [cid]),
    getDriver: (cid, id) => one('SELECT * FROM drivers WHERE company_id = ? AND id = ?', [cid, id]),
    async createDriver(d) {
      const cols = ['company_id', 'full_name', 'phone', 'wa_id', 'licence_number', 'licence_expiry', 'passport_number', 'status', 'notes'].filter(c => d[c] !== undefined)
      const r = await q(`INSERT INTO drivers (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map(c => d[c]))
      return this.getDriver(d.company_id, r.insertId)
    },
    async updateDriver(cid, id, patch) {
      const cols = Object.keys(patch).filter(k => ['full_name', 'phone', 'wa_id', 'licence_number', 'licence_expiry', 'passport_number', 'status', 'notes'].includes(k))
      if (cols.length) await q(`UPDATE drivers SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ? AND id = ?`, [...cols.map(c => patch[c]), cid, id])
      return this.getDriver(cid, id)
    },
    getPartnership: (agent, transporter) => one('SELECT * FROM transport_partners WHERE agent_company_id = ? AND transporter_company_id = ?', [agent, transporter]),
    getPartnershipById: id => one('SELECT * FROM transport_partners WHERE id = ?', [id]),
    async createPartnership(p) {
      const r = await q('INSERT INTO transport_partners (agent_company_id, transporter_company_id, status, requested_by) VALUES (?, ?, ?, ?)',
        [p.agent_company_id, p.transporter_company_id, p.status || 'pending', p.requested_by || null])
      return this.getPartnershipById(r.insertId)
    },
    async updatePartnership(id, patch) {
      const cols = Object.keys(patch).filter(k => ['status', 'requested_by', 'responded_by'].includes(k))
      if (cols.length) await q(`UPDATE transport_partners SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map(c => patch[c]), id])
      return this.getPartnershipById(id)
    },
    listPartnershipsFor: cid => q(`SELECT p.*, a.company_name AS agent_name, t.company_name AS transporter_name
                                     FROM transport_partners p
                                     JOIN companies a ON a.id = p.agent_company_id
                                     JOIN companies t ON t.id = p.transporter_company_id
                                    WHERE p.agent_company_id = ? OR p.transporter_company_id = ? ORDER BY p.updated_at DESC`, [cid, cid]),
    async createTrip(t) {
      const cols = ['reference', 'carrier_company_id', 'requester_company_id', 'shipment_id', 'status', 'vehicle_id', 'driver_id', 'origin', 'destination',
                    'border_post', 'cargo_description', 'planned_pickup', 'requester_notes', 'carrier_notes', 'created_by']
      const r = await q(`INSERT INTO trips (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map(c => (t[c] === undefined ? null : t[c])))
      return this.getTrip(r.insertId)
    },
    getTrip: id => one('SELECT * FROM trips WHERE id = ?', [id]),
    getTripByRef: ref => one('SELECT id FROM trips WHERE reference = ?', [ref]),
    getTripByTokenHash: h => one('SELECT * FROM trips WHERE driver_token_hash = ?', [h]),
    async updateTrip(id, patch) {
      const cols = Object.keys(patch).filter(k => ['status', 'vehicle_id', 'driver_id', 'carrier_notes', 'decline_reason', 'driver_token_hash', 'driver_token_expires'].includes(k))
      if (cols.length) await q(`UPDATE trips SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map(c => patch[c]), id])
      return this.getTrip(id)
    },
    listTripsFor: cid => q('SELECT * FROM trips WHERE carrier_company_id = ? OR requester_company_id = ? ORDER BY updated_at DESC LIMIT 500', [cid, cid]),
    async addTripEvent(e) {
      const r = await q('INSERT INTO trip_events (trip_id, status, location, note, source, actor_company_id, created_by, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [e.trip_id, e.status, e.location || null, e.note || null, e.source || 'user', e.actor_company_id || null, e.created_by || null, e.occurred_at])
      return { id: r.insertId, ...e }
    },
    listTripEvents: trip_id => q('SELECT * FROM trip_events WHERE trip_id = ? ORDER BY occurred_at ASC, id ASC', [trip_id]),

    // ── Agency billing (migration 0011) ─────────────────────────────────────
    getBillingSettings: cid => one('SELECT * FROM billing_settings WHERE company_id = ?', [cid]),
    async upsertBillingSettings(cid, patch) {
      const cols = Object.keys(patch).filter(k => ['invoice_prefix', 'default_currency', 'tax_label', 'tax_rate', 'payment_terms_days', 'business_name', 'address',
                                                   'phone', 'email', 'tin', 'vat_number', 'bank_details', 'footer_note'].includes(k))
      await q('INSERT IGNORE INTO billing_settings (company_id) VALUES (?)', [cid])
      if (cols.length) await q(`UPDATE billing_settings SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ?`, [...cols.map(c => patch[c]), cid])
    },
    listFeeItems: cid => q('SELECT * FROM billing_fee_items WHERE company_id = ? ORDER BY active DESC, name ASC', [cid]),
    getFeeItem: (cid, id) => one('SELECT * FROM billing_fee_items WHERE company_id = ? AND id = ?', [cid, id]),
    async createFeeItem(f) {
      const r = await q('INSERT INTO billing_fee_items (company_id, name, default_amount, taxable, active) VALUES (?, ?, ?, ?, ?)',
        [f.company_id, f.name, f.default_amount == null ? null : f.default_amount, f.taxable ? 1 : 0, f.active === 0 ? 0 : 1])
      return this.getFeeItem(f.company_id, r.insertId)
    },
    async updateFeeItem(cid, id, patch) {
      const cols = Object.keys(patch).filter(k => ['name', 'default_amount', 'taxable', 'active'].includes(k))
      if (cols.length) await q(`UPDATE billing_fee_items SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ? AND id = ?`, [...cols.map(c => patch[c]), cid, id])
      return this.getFeeItem(cid, id)
    },
    async nextAgencyInvoiceNumber(cid) {
      const r = await q(`INSERT INTO agency_invoice_counters (company_id, last_no) VALUES (?, 1)
                         ON DUPLICATE KEY UPDATE last_no = LAST_INSERT_ID(last_no + 1)`, [cid])
      if (r.affectedRows === 1) return 1
      if (r.insertId) return Number(r.insertId)
      return Number((await one('SELECT last_no FROM agency_invoice_counters WHERE company_id = ?', [cid])).last_no)
    },
    async createAgencyInvoice(inv) {
      const cols = ['company_id', 'status', 'client_id', 'shipment_id', 'currency', 'tax_label', 'tax_rate', 'subtotal_fees', 'subtotal_disbursements', 'tax_amount', 'total', 'notes', 'created_by']
      const r = await q(`INSERT INTO agency_invoices (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map(c => (inv[c] === undefined ? null : inv[c])))
      return this.getAgencyInvoice(inv.company_id, r.insertId)
    },
    getAgencyInvoice: (cid, id) => one('SELECT * FROM agency_invoices WHERE company_id = ? AND id = ?', [cid, id]),
    async updateAgencyInvoice(cid, id, patch) {
      const cols = Object.keys(patch).filter(k => ['client_id', 'shipment_id', 'currency', 'notes', 'tax_label', 'tax_rate', 'subtotal_fees', 'subtotal_disbursements',
                                                   'tax_amount', 'total', 'status', 'void_reason', 'voided_at'].includes(k))
      if (cols.length) await q(`UPDATE agency_invoices SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE company_id = ? AND id = ?`, [...cols.map(c => patch[c]), cid, id])
    },
    /** Deletes a draft only; its lines are removed only if the draft itself was deleted. */
    deleteAgencyInvoice: async (cid, id) => {
      const r = await q("DELETE FROM agency_invoices WHERE company_id = ? AND id = ? AND status = 'draft'", [cid, id])
      if (r.affectedRows === 1) await q('DELETE FROM agency_invoice_lines WHERE company_id = ? AND invoice_id = ?', [cid, id])
      return r.affectedRows === 1
    },
    async markAgencyInvoiceIssued(cid, id, { number, issue_date, due_date, issued_by, issued_at }) {
      const r = await q(`UPDATE agency_invoices SET status = 'issued', number = ?, issue_date = ?, due_date = ?, issued_by = ?, issued_at = ?
                          WHERE company_id = ? AND id = ? AND status = 'draft'`, [number, issue_date, due_date, issued_by, issued_at, cid, id])
      return r.affectedRows === 1
    },
    listAgencyInvoices(cid, { client_id, shipment_id } = {}) {
      const where = ['i.company_id = ?'], p = [cid]
      if (client_id) { where.push('i.client_id = ?'); p.push(client_id) }
      if (shipment_id) { where.push('i.shipment_id = ?'); p.push(shipment_id) }
      return q(`SELECT i.*, c.name AS client_name, s.reference AS shipment_reference FROM agency_invoices i
                  LEFT JOIN clients c ON c.id = i.client_id AND c.company_id = i.company_id
                  LEFT JOIN shipments s ON s.id = i.shipment_id AND s.company_id = i.company_id
                 WHERE ${where.join(' AND ')} ORDER BY i.id DESC LIMIT 1000`, p)
    },
    listAgencyInvoiceLines: (cid, invoice_id) => q('SELECT * FROM agency_invoice_lines WHERE company_id = ? AND invoice_id = ? ORDER BY sort ASC, id ASC', [cid, invoice_id]),
    async replaceAgencyInvoiceLines(cid, invoice_id, lines) {
      await q('DELETE FROM agency_invoice_lines WHERE company_id = ? AND invoice_id = ?', [cid, invoice_id])
      for (const l of lines) {
        await q(`INSERT INTO agency_invoice_lines (invoice_id, company_id, kind, description, quantity, unit_amount, taxable, line_total, tax_amount, source, sort)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [invoice_id, cid, l.kind, l.description, l.quantity, l.unit_amount, l.taxable, l.line_total, l.tax_amount, l.source || null, l.sort])
      }
    },
    listAgencyPayments: (cid, invoice_id) => q('SELECT * FROM agency_payments WHERE company_id = ? AND invoice_id = ? ORDER BY paid_on ASC, id ASC', [cid, invoice_id]),
    /** Adds a payment only if the balance still covers it (race-safe). Status set before amount_paid (MySQL evaluates SET left to right). */
    async addAgencyPayment(cid, invoice_id, pay, maxBalance) {
      const r = await q(`UPDATE agency_invoices
                            SET status = IF(amount_paid + ? >= total, 'paid', 'part_paid'), amount_paid = amount_paid + ?
                          WHERE company_id = ? AND id = ? AND status IN ('issued', 'part_paid') AND (total - amount_paid) >= ?`,
        [pay.amount, pay.amount, cid, invoice_id, pay.amount])
      if (r.affectedRows !== 1) return false
      await q('INSERT INTO agency_payments (invoice_id, company_id, amount, method, reference, paid_on, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [invoice_id, cid, pay.amount, pay.method, pay.reference || null, pay.paid_on, pay.recorded_by || null])
      return true
    },

    // ── Bills of Entry (boes table; shipment_id from migration 0009) ───────
    getBoe: (company_id, id) => one('SELECT id, company_id, user_id, importer, exporter, total_duty, total_vat, total_payable, result_json, shipment_id, created_at FROM boes WHERE company_id = ? AND id = ?', [company_id, id]),
    setBoeShipment: (company_id, id, shipment_id) => q('UPDATE boes SET shipment_id = ? WHERE company_id = ? AND id = ?', [shipment_id, company_id, id]),
    listBoesForShipment: (company_id, shipment_id) => q(`SELECT id, company_id, importer, exporter, total_duty, total_vat, total_payable, result_json, shipment_id, created_at
                                                           FROM boes WHERE company_id = ? AND shipment_id = ? ORDER BY id DESC LIMIT 20`, [company_id, shipment_id]),
    listUnlinkedBoes: company_id => q(`SELECT id, importer, exporter, total_payable, created_at FROM boes
                                        WHERE company_id = ? AND shipment_id IS NULL ORDER BY id DESC LIMIT 50`, [company_id]),
    listEntryPorts: company_id => q('SELECT code, name, active FROM entry_ports WHERE company_id = ?', [company_id]),
    upsertEntryPort: (company_id, { code, name, active }) => q(`INSERT INTO entry_ports (company_id, code, name, active) VALUES (?, ?, ?, ?)
                                                                ON DUPLICATE KEY UPDATE name = VALUES(name), active = VALUES(active)`, [company_id, code, name, active]),

    // ── Tracking tokens ─────────────────────────────────────────────────────
    saveTrackingToken: t => q('INSERT INTO shipment_tracking_tokens (company_id, shipment_id, token_hash, expires_at) VALUES (?, ?, ?, ?)', [t.company_id, t.shipment_id, t.token_hash, t.expires_at]),
    getTrackingByHash: h => one('SELECT * FROM shipment_tracking_tokens WHERE token_hash = ? LIMIT 1', [h]),
    revokeTrackingTokens: (company_id, shipment_id) => q('UPDATE shipment_tracking_tokens SET revoked_at = NOW() WHERE company_id = ? AND shipment_id = ? AND revoked_at IS NULL', [company_id, shipment_id]),

    // ── Notifications ───────────────────────────────────────────────────────
    getNotificationRules: company_id => q('SELECT * FROM notification_rules WHERE company_id = ?', [company_id]),
    async setNotificationRule(company_id, event_type, { enabled, template_name, language }) {
      await q(`INSERT INTO notification_rules (company_id, event_type, enabled, template_name, language) VALUES (?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), template_name = VALUES(template_name), language = VALUES(language)`,
        [company_id, event_type, enabled ? 1 : 0, template_name || null, language || 'en'])
      return one('SELECT * FROM notification_rules WHERE company_id = ? AND event_type = ?', [company_id, event_type])
    },
    async claimNotification(n) {
      try {
        const r = await q(`INSERT INTO notification_logs (company_id, shipment_id, event_id, contact_id, wa_id, template_name, dedupe_key, status)
                           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
          [n.company_id, n.shipment_id, n.event_id, n.contact_id || null, n.wa_id, n.template_name || null, n.dedupe_key.slice(0, 191)])
        return { id: r.insertId, status: 'pending', attempts: 0, ...n }
      } catch (e) { if (isDup(e)) return null; throw e }
    },
    async updateNotification(id, patch) {
      const cols = Object.keys(patch).filter(k => ['status', 'attempts', 'next_attempt_at', 'wa_message_id', 'error'].includes(k))
      if (cols.length) await q(`UPDATE notification_logs SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map(c => patch[c]), id])
      return this.getNotification(id)
    },
    getNotification: id => one('SELECT * FROM notification_logs WHERE id = ?', [id]),
    listRetryableNotifications: (at, max) => q("SELECT * FROM notification_logs WHERE status = 'failed' AND attempts < ? AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT 100", [max, at]),
    listNotifications: company_id => q('SELECT * FROM notification_logs WHERE company_id = ? ORDER BY id DESC LIMIT 500', [company_id]),
    updateNotificationByWaId: (company_id, wamid, status) => q('UPDATE notification_logs SET status = ? WHERE company_id = ? AND wa_message_id = ?', [status, company_id, wamid]),

    // ── API keys / webhooks / audit ─────────────────────────────────────────
    async createApiKey(k) {
      const r = await q('INSERT INTO integration_api_keys (company_id, name, key_prefix, key_hash, scopes, created_by) VALUES (?, ?, ?, ?, ?, ?)',
        [k.company_id, k.name, k.key_prefix, k.key_hash, JSON.stringify(k.scopes || []), k.created_by || null])
      return { id: r.insertId, ...k }
    },
    async getApiKeyByHash(h) { const k = await one('SELECT * FROM integration_api_keys WHERE key_hash = ? LIMIT 1', [h]); if (k) k.scopes = parseJson(k.scopes, []); return k },
    touchApiKey: id => q('UPDATE integration_api_keys SET last_used_at = NOW() WHERE id = ?', [id]),
    async listApiKeys(company_id) { return (await q('SELECT id, company_id, name, key_prefix, scopes, last_used_at, revoked_at, created_at FROM integration_api_keys WHERE company_id = ?', [company_id])).map(k => ({ ...k, scopes: parseJson(k.scopes, []) })) },
    async revokeApiKey(company_id, id) { const r = await q('UPDATE integration_api_keys SET revoked_at = NOW() WHERE company_id = ? AND id = ? AND revoked_at IS NULL', [company_id, id]); return r.affectedRows > 0 },
    async createWebhookSub(s) {
      const r = await q('INSERT INTO integration_webhooks (company_id, url, events, secret_enc, created_by) VALUES (?, ?, ?, ?, ?)', [s.company_id, s.url, JSON.stringify(s.events), s.secret_enc, s.created_by || null])
      return { id: r.insertId, active: 1, ...s }
    },
    async listWebhookSubs(company_id) { return (await q('SELECT * FROM integration_webhooks WHERE company_id = ? AND active = 1', [company_id])).map(s => ({ ...s, events: parseJson(s.events, []) })) },
    async getWebhookSub(id) { const s = await one('SELECT * FROM integration_webhooks WHERE id = ?', [id]); if (s) s.events = parseJson(s.events, []); return s },
    async deleteWebhookSub(company_id, id) { const r = await q('UPDATE integration_webhooks SET active = 0 WHERE company_id = ? AND id = ?', [company_id, id]); return r.affectedRows > 0 },
    async claimDelivery(d) {
      try {
        const r = await q('INSERT INTO integration_webhook_deliveries (company_id, webhook_id, event_type, event_id) VALUES (?, ?, ?, ?)', [d.company_id, d.webhook_id, d.event_type, d.event_id])
        return { id: r.insertId, status: 'pending', attempts: 0, ...d }
      } catch (e) { if (isDup(e)) return null; throw e }
    },
    async updateDelivery(id, patch) {
      const cols = Object.keys(patch).filter(k => ['status', 'attempts', 'response_status', 'error', 'next_attempt_at'].includes(k))
      if (cols.length) await q(`UPDATE integration_webhook_deliveries SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map(c => patch[c]), id])
    },
    listDeliveries: company_id => q('SELECT * FROM integration_webhook_deliveries WHERE company_id = ? ORDER BY id DESC LIMIT 200', [company_id]),
    listRetryableDeliveries: (at, max) => q("SELECT * FROM integration_webhook_deliveries WHERE status = 'failed' AND attempts < ? AND next_attempt_at <= ? LIMIT 100", [max, at]),
    audit: (company_id, { actor_user_id = null, actor_api_key_id = null, action, detail = null }) =>
      q('INSERT INTO integration_audit_log (company_id, actor_user_id, actor_api_key_id, action, detail) VALUES (?, ?, ?, ?, ?)',
        [company_id, actor_user_id, actor_api_key_id, action, detail ? JSON.stringify(detail) : null]).catch(() => {}),
    listAudit: company_id => q('SELECT * FROM integration_audit_log WHERE company_id = ? ORDER BY id DESC LIMIT 200', [company_id]),
  }
}

module.exports = { createSqlRepo }
