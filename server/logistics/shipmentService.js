'use strict'
/**
 * Shipments, timestamped status events, documents and secure tracking links.
 * All operations take company_id and never cross tenants.
 * Event processing: validate → idempotent insert → update current status →
 * publish to the event bus (notifications, outbound webhooks) only if new.
 */
const crypto = require('crypto')
const { EVENTS, TRANSPORT_MODES, isEventType, labelOf } = require('./lifecycle')
const { TRANSPORT_DOCS, DOC_TYPES, periodOf, formatReference } = require('./entryPorts')

class ValidationError extends Error { constructor(m) { super(m); this.status = 400 } }
class NotFoundError extends Error { constructor(m = 'Shipment not found') { super(m); this.status = 404 } }

const WA_ID = /^\d{8,15}$/
const clean = (v, max) => (v == null || v === '' ? null : String(v).trim().slice(0, max))
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex')

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
function dateOnly(v) {
  if (v == null || v === '') return null
  const s = String(v).slice(0, 10)
  if (!DATE_ONLY.test(s) || isNaN(new Date(`${s}T00:00:00Z`))) throw new ValidationError('expected_arrival must be a date (YYYY-MM-DD)')
  return s
}
function modeOf(v) {
  const mode = String(v || 'road').toLowerCase()
  if (!TRANSPORT_MODES.includes(mode)) throw new ValidationError(`transport_mode must be one of ${TRANSPORT_MODES.join(', ')}`)
  return mode
}
function waOf(v) {
  if (v == null || v === '') return null
  const wa = String(v).replace(/\D/g, '')
  if (!WA_ID.test(wa)) throw new ValidationError('customer_wa_id must be an international number, e.g. 263771234567')
  return wa
}

/** What a shipment file still needs; shown to agents, never to the public. */
function checklist(shipment, documents = [], boes = []) {
  const has = t => documents.some(d => d.doc_type === t && d.status !== 'rejected')
  const latest = boes[0]
  const needsPermit = !!latest && (latest.licence_lines.length > 0 || latest.cbca_lines.length > 0)
  return {
    commercial_invoice: has('commercial_invoice'),
    transport_document: !!shipment.transport_doc_number || has('transport_document'),
    client: !!shipment.client_id,
    boe: !!latest,
    // null = not applicable (no BOE yet, or the BOE flags no licence/CBCA lines)
    permits: needsPermit ? has('permit_licence') : null,
  }
}

/**
 * @param clients optional clientService — when given, client_id / supplier_id / port_code
 *                are validated against the caller's company (tenant-safe links).
 */
function createShipmentService({ repo, bus, clients = null, now = () => new Date() }) {
  async function legacyReference(company_id) {
    for (let i = 0; i < 5; i++) {
      const d = now().toISOString().slice(2, 10).replace(/-/g, '')
      const ref = `LUN-${d}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
      if (!(await repo.getShipmentByRef(company_id, ref))) return ref
    }
    throw new Error('could not allocate a reference')
  }
  /** SI + port + YYYYMM + running number for that port and month (race-safe counter in the DB). */
  async function portReference(company_id, code) {
    const period = periodOf(now())
    for (let i = 0; i < 20; i++) {
      const ref = formatReference(code, period, await repo.nextRefNumber(company_id, code, period))
      if (!(await repo.getShipmentByRef(company_id, ref))) return ref   // skip numbers already typed in by hand
    }
    throw new Error('could not allocate a reference')
  }

  /** Resolve and tenant-check client / supplier / port; returns the columns to store. */
  async function links(company_id, input, { partial }) {
    const out = {}
    if (!partial || 'client_id' in input) {
      out.client_id = null
      if (input.client_id != null && input.client_id !== '') {
        if (!clients) throw new ValidationError('client register not available')
        const c = await clients.getClient(company_id, input.client_id).catch(() => null)
        if (!c) throw new ValidationError('client not found in your company')
        out.client_id = c.id; out._client = c
      }
    }
    if (!partial || 'supplier_id' in input) {
      out.supplier_id = null
      if (input.supplier_id != null && input.supplier_id !== '') {
        if (!clients) throw new ValidationError('supplier register not available')
        const s = await clients.getSupplier(company_id, input.supplier_id).catch(() => null)
        if (!s) throw new ValidationError('supplier not found in your company')
        out.supplier_id = s.id
      }
    }
    return out
  }

  return {
    async create(company_id, input, { userId, source = 'user' } = {}) {
      if (company_id == null) throw new ValidationError('company required')
      input = input || {}
      const mode = modeOf(input.transport_mode)
      const link = await links(company_id, input, { partial: false })
      const client = link._client
      // The client's details fill in the customer contact unless the agent typed something else.
      const wa = waOf(input.customer_wa_id) || (client && client.wa_id) || null

      let port = null
      if (input.port_code) {
        if (!clients) throw new ValidationError('ports are not available')
        port = await clients.findPort(company_id, input.port_code)
        if (!port) throw new ValidationError('unknown or inactive port of entry for your company')
      }
      let reference
      if (input.reference) {
        reference = clean(input.reference, 40)
        if (!/^[A-Za-z0-9][A-Za-z0-9\-\/_.]{2,39}$/.test(reference)) throw new ValidationError('reference may contain letters, digits and - / _ . (3–40 chars)')
      } else reference = port ? await portReference(company_id, port.code) : await legacyReference(company_id)

      const at = now()
      const shipment = await repo.createShipment({
        company_id, reference,
        customer_name: clean(input.customer_name, 255) || (client && client.name) || null, customer_wa_id: wa,
        customer_email: clean(input.customer_email, 255) || (client && client.email) || null,
        origin: clean(input.origin, 255), destination: clean(input.destination, 255),
        transport_mode: mode, carrier: clean(input.carrier, 255), vehicle_reg: clean(input.vehicle_reg, 32),
        driver_name: clean(input.driver_name, 255), border_post: clean(input.border_post, 64) || (port && port.name) || null,
        client_id: link.client_id, supplier_id: link.supplier_id, port_code: port ? port.code : null,
        transport_doc_type: TRANSPORT_DOCS[mode].type, transport_doc_number: clean(input.transport_doc_number, 64),
        container_numbers: clean(input.container_numbers, 500), vessel_or_flight: clean(input.vessel_or_flight, 100),
        expected_arrival: dateOnly(input.expected_arrival),
        current_status: 'registered', current_status_at: at, notes: clean(input.notes, 5000), created_by: userId || null,
      })
      // Consent the agent recorded with the customer (e.g. on the clearing instruction).
      if (wa && input.customer_opted_in === true) {
        await repo.upsertContact(company_id, wa, { profile_name: shipment.customer_name })
        await repo.setNotifyLevel(company_id, wa, 'all', 'agent_recorded_consent')
      }
      await this.addEvent(company_id, shipment.id, { event_type: 'registered', idempotency_key: `registered:${shipment.id}` }, { userId, source })
      return repo.getShipment(company_id, shipment.id)
    },

    async addEvent(company_id, shipment_id, input, { userId, source = 'user' } = {}) {
      const shipment = await repo.getShipment(company_id, shipment_id)
      if (!shipment) throw new NotFoundError()
      if (!isEventType(input.event_type)) throw new ValidationError(`unknown event_type; allowed: ${Object.keys(EVENTS).join(', ')}`)
      const occurred = input.occurred_at ? new Date(input.occurred_at) : now()
      if (isNaN(occurred)) throw new ValidationError('occurred_at must be a valid date')
      if (occurred.getTime() > now().getTime() + 5 * 60 * 1000) throw new ValidationError('occurred_at cannot be in the future')
      const idem = clean(input.idempotency_key, 128) ||
        `${input.event_type}:${occurred.toISOString()}:${clean(input.location, 255) || ''}`
      const { event, created } = await repo.addShipmentEvent({
        company_id, shipment_id: shipment.id, event_type: input.event_type, location: clean(input.location, 255),
        note: clean(input.note, 1000), occurred_at: occurred, idempotency_key: idem, source, created_by: userId || null,
      })
      if (created) {
        const latest = !shipment.current_status_at || occurred >= new Date(shipment.current_status_at)
        if (latest) await repo.updateShipment(company_id, shipment.id, { current_status: input.event_type, current_status_at: occurred })
        if (bus) await bus.publish('shipment.event', { company_id, shipment: { ...shipment, current_status: latest ? input.event_type : shipment.current_status }, event })
      }
      return { event, created }
    },

    /** Edit the shipment file. Reference and port are fixed once the file is opened. */
    async update(company_id, id, input) {
      const s = await this.get(company_id, id)
      input = input || {}
      const patch = { ...(await links(company_id, input, { partial: true })) }
      delete patch._client
      const text = { customer_name: 255, customer_email: 255, origin: 255, destination: 255, carrier: 255, vehicle_reg: 32,
                     driver_name: 255, border_post: 64, transport_doc_number: 64, container_numbers: 500, vessel_or_flight: 100, notes: 5000 }
      for (const [k, max] of Object.entries(text)) if (k in input) patch[k] = clean(input[k], max)
      if ('customer_wa_id' in input) patch.customer_wa_id = waOf(input.customer_wa_id)
      if ('expected_arrival' in input) patch.expected_arrival = dateOnly(input.expected_arrival)
      if ('transport_mode' in input) {
        patch.transport_mode = modeOf(input.transport_mode)
        patch.transport_doc_type = TRANSPORT_DOCS[patch.transport_mode].type
      }
      if (!Object.keys(patch).length) return s
      return repo.updateShipment(company_id, s.id, patch)
    },

    async get(company_id, id) { const s = await repo.getShipment(company_id, id); if (!s) throw new NotFoundError(); return s },
    list: (company_id, filter = {}) => repo.listShipments(company_id, filter),

    /** Record an uploaded file on the shipment (the bytes are stored by docStore). */
    async addDocument(company_id, shipment_id, doc, { userId } = {}) {
      const s = await this.get(company_id, shipment_id)
      const doc_type = DOC_TYPES[doc.doc_type] ? doc.doc_type : 'other'
      const d = await repo.addShipmentDocument({
        company_id, shipment_id: s.id, source: 'upload', filename: clean(doc.filename, 255), mime_type: doc.mime_type,
        size_bytes: doc.size_bytes, status: 'received', doc_type, storage_key: doc.storage_key, sha256: doc.sha256, uploaded_by: userId || null,
      })
      // First commercial invoice or transport document on a newly opened file → the timeline shows the
      // documents arrived (once). Never applied to a file that has moved on, so status cannot go backwards.
      if (['commercial_invoice', 'transport_document'].includes(doc_type) && s.current_status === 'registered') {
        await this.addEvent(company_id, s.id, { event_type: 'documents_received', idempotency_key: `documents_received:${s.id}` }, { userId, source: 'system' })
      }
      return d
    },
    async getDocument(company_id, shipment_id, doc_id) {
      const d = await repo.getShipmentDocument(company_id, Number(doc_id))
      if (!d || d.shipment_id !== Number(shipment_id)) throw new NotFoundError('Document not found')
      return d
    },
    checklist,
    async timeline(company_id, id) {
      await this.get(company_id, id)
      return (await repo.listShipmentEvents(company_id, id)).map(e => ({ ...e, label: labelOf(e.event_type) }))
    },

    /** Returns the raw token ONCE; only its SHA-256 is stored. */
    async createTrackingLink(company_id, shipment_id, { days = 30 } = {}) {
      await this.get(company_id, shipment_id)
      const token = crypto.randomBytes(24).toString('base64url')
      const expires_at = new Date(now().getTime() + Math.min(Math.max(days, 1), 180) * 86400000)
      await repo.saveTrackingToken({ company_id, shipment_id: Number(shipment_id), token_hash: sha256(token), expires_at })
      return { token, expires_at }
    },

    /** Public, unauthenticated view: minimal fields, no internal or personal data. */
    async publicTracking(token) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
      const t = await repo.getTrackingByHash(sha256(token))
      if (!t || t.revoked_at || new Date(t.expires_at) <= now()) return null
      const s = await repo.getShipment(t.company_id, t.shipment_id)
      if (!s) return null
      const events = await repo.listShipmentEvents(t.company_id, t.shipment_id)
      const doc = TRANSPORT_DOCS[s.transport_mode]
      return {
        reference: s.reference, transport_mode: s.transport_mode, origin: s.origin, destination: s.destination, border_post: s.border_post,
        transport_document: s.transport_doc_number ? { label: doc ? doc.label.replace(/ number$/, '') : 'Transport document', number: s.transport_doc_number } : null,
        vessel_or_flight: s.vessel_or_flight || null, container_numbers: s.container_numbers || null,
        expected_arrival: s.expected_arrival || null,
        status: labelOf(s.current_status), status_code: s.current_status, updated_at: s.current_status_at,
        events: events.map(e => ({ status: labelOf(e.event_type), location: e.location, at: e.occurred_at })),
      }
    },
  }
}

module.exports = { createShipmentService, ValidationError, NotFoundError, sha256, checklist }
