'use strict'
/**
 * Transport: fleet, agent↔transporter partnerships, trips and driver links.
 *
 * Visibility rules (enforced here, not in the UI):
 *  - A trip is visible to its carrier company and its requesting company only.
 *  - A carrier sees the trip fields + the shipment REFERENCE — never the agent's
 *    client, documents, BOE or duties.
 *  - Only the carrier assigns vehicles/drivers (from its own fleet) and posts
 *    progress. Progress on a trip linked to a shipment is copied to that shipment's
 *    timeline (in the requesting agent's company), so the agent's client sees it.
 *  - Agents can only request trips from transporters with an ACTIVE partnership
 *    (the transporter accepted the agent's request).
 *  - Drivers need no account: a secret link (hash stored, expires) lets them post
 *    progress for that one trip.
 */
const crypto = require('crypto')

class TransportError extends Error { constructor(m, status = 400) { super(m); this.status = status } }
const NotFound = (m = 'Not found') => new TransportError(m, 404)

const clean = (v, max) => (v == null || v === '' ? null : String(v).trim().slice(0, max) || null)
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex')
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const dateOnly = (v, f) => {
  if (v == null || v === '') return null
  const s = String(v).slice(0, 10)
  if (!DATE_ONLY.test(s) || isNaN(new Date(`${s}T00:00:00Z`))) throw new TransportError(`${f} must be a date (YYYY-MM-DD)`)
  return s
}
const waOf = v => {
  if (v == null || v === '') return null
  const d = String(v).replace(/\D/g, '')
  if (!/^\d{8,15}$/.test(d)) throw new TransportError('WhatsApp number must be in international format, e.g. 263771234567')
  return d
}

const COMPANY_TYPES = ['clearing_agent', 'transporter', 'both']
const VEHICLE_TYPES = ['truck', 'truck_trailer', 'tanker', 'flatbed', 'van', 'other']
const FLEET_STATUS = ['active', 'maintenance', 'inactive']

/** Trip progress. `shipmentEvent` = what the linked shipment's timeline shows. */
const TRIP_STATUS = Object.freeze({
  requested:      { label: 'Requested',            shipmentEvent: null },
  accepted:       { label: 'Accepted',             shipmentEvent: null },
  assigned:       { label: 'Truck assigned',       shipmentEvent: null },
  loading:        { label: 'Loading',              shipmentEvent: 'dispatched' },
  in_transit:     { label: 'In transit',           shipmentEvent: 'in_transit' },
  at_border:      { label: 'At the border',        shipmentEvent: 'arrived_at_border' },
  border_cleared: { label: 'Cleared the border',   shipmentEvent: 'in_transit' },
  delivered:      { label: 'Delivered',            shipmentEvent: 'delivered' },
  declined:       { label: 'Declined',             shipmentEvent: null },
  cancelled:      { label: 'Cancelled',            shipmentEvent: null },
})
const PROGRESS = ['loading', 'in_transit', 'at_border', 'border_cleared', 'delivered']
const CLOSED = ['delivered', 'declined', 'cancelled']

const PARTNER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'   // no 0/O/1/I
const newPartnerCode = () => Array.from(crypto.randomBytes(8), b => PARTNER_ALPHABET[b % PARTNER_ALPHABET.length]).join('')

function createTransportService({ repo, shipments, now = () => new Date() }) {
  // ── helpers ──────────────────────────────────────────────────────────────
  async function company(id) {
    const c = await repo.getCompany(id)
    if (!c) throw NotFound('Company not found')
    return { ...c, company_type: COMPANY_TYPES.includes(c.company_type) ? c.company_type : 'clearing_agent' }
  }
  const isTransporter = c => c.company_type === 'transporter' || c.company_type === 'both'

  async function visibleTrip(cid, id) {
    const t = await repo.getTrip(Number(id))
    if (!t || (t.carrier_company_id !== cid && t.requester_company_id !== cid)) throw NotFound('Trip not found')
    return t
  }
  async function carrierTrip(cid, id) {
    const t = await visibleTrip(cid, id)
    if (t.carrier_company_id !== cid) throw new TransportError('Only the transport company carrying this trip can do that', 403)
    return t
  }
  async function ownVehicle(cid, id) { if (id == null || id === '') return null; const v = await repo.getVehicle(cid, Number(id)); if (!v) throw new TransportError('vehicle not found in your fleet'); return v }
  async function ownDriver(cid, id) { if (id == null || id === '') return null; const d = await repo.getDriver(cid, Number(id)); if (!d) throw new TransportError('driver not found in your fleet'); return d }

  async function newTripReference() {
    for (let i = 0; i < 8; i++) {
      const d = now().toISOString().slice(2, 10).replace(/-/g, '')
      const ref = `TRP-${d}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
      if (!(await repo.getTripByRef(ref))) return ref
    }
    throw new Error('could not allocate a trip reference')
  }

  /** Shape a trip for the viewing company. */
  async function view(cid, t, { withEvents = false } = {}) {
    const asCarrier = t.carrier_company_id === cid
    const [carrier, requester, vehicle, driver, shipment] = await Promise.all([
      repo.getCompany(t.carrier_company_id),
      t.requester_company_id ? repo.getCompany(t.requester_company_id) : null,
      t.vehicle_id ? repo.getVehicle(t.carrier_company_id, t.vehicle_id) : null,
      t.driver_id ? repo.getDriver(t.carrier_company_id, t.driver_id) : null,
      t.shipment_id && t.requester_company_id ? repo.getShipment(t.requester_company_id, t.shipment_id) : null,
    ])
    const out = {
      id: t.id, reference: t.reference, status: t.status, status_label: (TRIP_STATUS[t.status] || {}).label || t.status,
      my_role: asCarrier ? (t.requester_company_id && t.requester_company_id !== cid ? 'carrier' : 'own') : 'requester',
      carrier: carrier ? { id: carrier.id, name: carrier.company_name } : null,
      requester: requester && requester.id !== t.carrier_company_id ? { id: requester.id, name: requester.company_name } : null,
      shipment: shipment ? { id: asCarrier && t.requester_company_id !== cid ? undefined : shipment.id, reference: shipment.reference } : null,
      origin: t.origin, destination: t.destination, border_post: t.border_post, cargo_description: t.cargo_description,
      planned_pickup: t.planned_pickup, requester_notes: t.requester_notes, decline_reason: t.decline_reason,
      vehicle: vehicle ? { id: vehicle.id, reg_number: vehicle.reg_number, trailer_reg: vehicle.trailer_reg, vehicle_type: vehicle.vehicle_type } : null,
      driver: driver ? { id: driver.id, full_name: driver.full_name, ...(asCarrier ? { phone: driver.phone } : {}) } : null,
      driver_link_active: !!(asCarrier && t.driver_token_hash && t.driver_token_expires && new Date(t.driver_token_expires) > now()),
      created_at: t.created_at, updated_at: t.updated_at,
    }
    if (asCarrier) out.carrier_notes = t.carrier_notes
    if (out.shipment && out.shipment.id === undefined) delete out.shipment.id
    if (withEvents) out.events = (await repo.listTripEvents(t.id)).map(e => ({ id: e.id, status: e.status, label: (TRIP_STATUS[e.status] || {}).label || e.status,
      location: e.location, note: e.note, source: e.source, occurred_at: e.occurred_at }))
    return out
  }

  /** Record a trip status change and mirror it to the linked shipment (if any). */
  async function record(t, status, { location, note, source = 'user', actor_company_id = null, userId = null } = {}) {
    const at = now()
    await repo.updateTrip(t.id, { status })
    await repo.addTripEvent({ trip_id: t.id, status, location: clean(location, 255), note: clean(note, 1000), source, actor_company_id, created_by: userId, occurred_at: at })
    const map = TRIP_STATUS[status] && TRIP_STATUS[status].shipmentEvent
    if (map && t.shipment_id && t.requester_company_id && shipments) {
      await shipments.addEvent(t.requester_company_id, t.shipment_id, {
        event_type: map, location: clean(location, 255), note: `Trip ${t.reference}${note ? ` · ${clean(note, 200)}` : ''}`,
        idempotency_key: `trip:${t.id}:${status}`,
      }, { source: 'system' }).catch(() => {})   // the trip update stands even if the shipment was removed
    }
  }

  async function syncShipmentTruck(t) {
    if (!t.shipment_id || !t.requester_company_id) return
    const [v, d, carrier] = await Promise.all([
      t.vehicle_id ? repo.getVehicle(t.carrier_company_id, t.vehicle_id) : null,
      t.driver_id ? repo.getDriver(t.carrier_company_id, t.driver_id) : null,
      repo.getCompany(t.carrier_company_id),
    ])
    const patch = { carrier: carrier ? carrier.company_name : null }
    if (v) patch.vehicle_reg = [v.reg_number, v.trailer_reg].filter(Boolean).join(' / ').slice(0, 32)
    if (d) patch.driver_name = d.full_name
    await repo.updateShipment(t.requester_company_id, t.shipment_id, patch).catch(() => {})
  }

  return {
    TRIP_STATUS, PROGRESS, COMPANY_TYPES, VEHICLE_TYPES,

    // ── Organisation profile ───────────────────────────────────────────────
    async profile(cid) {
      let c = await company(cid)
      if (isTransporter(c) && !c.partner_code) {
        for (let i = 0; i < 5 && !c.partner_code; i++) {
          try { await repo.setPartnerCode(cid, newPartnerCode()) } catch (e) { if (!(e.code === 'ER_DUP_ENTRY' || e.errno === 1062)) throw e }
          c = await company(cid)
        }
      }
      return { company_id: c.id, company_name: c.company_name, company_type: c.company_type, partner_code: isTransporter(c) ? c.partner_code : null }
    },
    async setType(cid, type) {
      if (!COMPANY_TYPES.includes(type)) throw new TransportError(`company type must be one of ${COMPANY_TYPES.join(', ')}`)
      await repo.setCompanyType(cid, type)
      return this.profile(cid)
    },

    // ── Fleet ──────────────────────────────────────────────────────────────
    listVehicles: cid => repo.listVehicles(cid),
    async saveVehicle(cid, input, id) {
      input = input || {}
      const rec = {}
      if (!id || 'reg_number' in input) {
        rec.reg_number = clean(input.reg_number, 20); if (rec.reg_number) rec.reg_number = rec.reg_number.toUpperCase().replace(/\s+/g, ' ')
        if (!rec.reg_number) throw new TransportError('registration number is required')
      }
      if ('vehicle_type' in input || !id) { rec.vehicle_type = VEHICLE_TYPES.includes(input.vehicle_type) ? input.vehicle_type : 'truck' }
      if ('make_model' in input) rec.make_model = clean(input.make_model, 100)
      if ('trailer_reg' in input) rec.trailer_reg = clean(input.trailer_reg, 40) && clean(input.trailer_reg, 40).toUpperCase()
      if ('capacity_tonnes' in input) {
        const n = input.capacity_tonnes === '' || input.capacity_tonnes == null ? null : Number(input.capacity_tonnes)
        if (n != null && (isNaN(n) || n < 0 || n > 9999)) throw new TransportError('capacity must be a number of tonnes')
        rec.capacity_tonnes = n
      }
      if ('status' in input) { if (!FLEET_STATUS.includes(input.status)) throw new TransportError('invalid status'); rec.status = input.status }
      if ('notes' in input) rec.notes = clean(input.notes, 1000)
      const dup = e => { if (e && (e.code === 'ER_DUP_ENTRY' || e.errno === 1062)) throw new TransportError('a vehicle with this registration is already in your fleet', 409); throw e }
      if (id) { if (!(await repo.getVehicle(cid, Number(id)))) throw NotFound('Vehicle not found'); return repo.updateVehicle(cid, Number(id), rec).catch(dup) }
      return repo.createVehicle({ company_id: cid, ...rec }).catch(dup)
    },
    listDrivers: cid => repo.listDrivers(cid),
    async saveDriver(cid, input, id) {
      input = input || {}
      const rec = {}
      if (!id || 'full_name' in input) { rec.full_name = clean(input.full_name, 255); if (!rec.full_name) throw new TransportError('driver name is required') }
      if ('phone' in input) rec.phone = clean(input.phone, 32)
      if ('wa_id' in input) rec.wa_id = waOf(input.wa_id)
      if ('licence_number' in input) rec.licence_number = clean(input.licence_number, 40)
      if ('licence_expiry' in input) rec.licence_expiry = dateOnly(input.licence_expiry, 'licence expiry')
      if ('passport_number' in input) rec.passport_number = clean(input.passport_number, 40)
      if ('status' in input) { if (!FLEET_STATUS.includes(input.status)) throw new TransportError('invalid status'); rec.status = input.status }
      if ('notes' in input) rec.notes = clean(input.notes, 1000)
      if (id) { if (!(await repo.getDriver(cid, Number(id)))) throw NotFound('Driver not found'); return repo.updateDriver(cid, Number(id), rec) }
      return repo.createDriver({ company_id: cid, ...rec })
    },

    // ── Partnerships ───────────────────────────────────────────────────────
    async listPartners(cid) {
      const rows = await repo.listPartnershipsFor(cid)
      return rows.map(p => {
        const asAgent = p.agent_company_id === cid
        return { id: p.id, status: p.status, side: asAgent ? 'my_transporter' : 'my_agent',
          other: { id: asAgent ? p.transporter_company_id : p.agent_company_id, name: asAgent ? p.transporter_name : p.agent_name },
          created_at: p.created_at, updated_at: p.updated_at }
      })
    },
    /** Agent asks a transporter (by its Transporter code) to work together. */
    async requestPartner(cid, code, { userId } = {}) {
      const c = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (c.length !== 8) throw new TransportError('enter the 8-character Transporter code')
      const t = await repo.getCompanyByPartnerCode(c)
      if (!t || !COMPANY_TYPES.slice(1).includes(t.company_type)) throw NotFound('No transporter has this code')
      if (t.id === cid) throw new TransportError('that is your own code')
      const existing = await repo.getPartnership(cid, t.id)
      if (existing && ['pending', 'active'].includes(existing.status)) return { id: existing.id, status: existing.status, transporter: t.company_name }
      if (existing) { await repo.updatePartnership(existing.id, { status: 'pending', requested_by: userId || null, responded_by: null }); return { id: existing.id, status: 'pending', transporter: t.company_name } }
      const p = await repo.createPartnership({ agent_company_id: cid, transporter_company_id: t.id, status: 'pending', requested_by: userId || null })
      return { id: p.id, status: 'pending', transporter: t.company_name }
    },
    async respondPartner(cid, id, accept, { userId } = {}) {
      const p = await repo.getPartnershipById(Number(id))
      if (!p || p.transporter_company_id !== cid) throw NotFound('Request not found')
      if (p.status !== 'pending') throw new TransportError('this request was already answered', 409)
      await repo.updatePartnership(p.id, { status: accept ? 'active' : 'declined', responded_by: userId || null })
      return { id: p.id, status: accept ? 'active' : 'declined' }
    },
    async endPartner(cid, id, { userId } = {}) {
      const p = await repo.getPartnershipById(Number(id))
      if (!p || (p.agent_company_id !== cid && p.transporter_company_id !== cid)) throw NotFound('Partnership not found')
      await repo.updatePartnership(p.id, { status: 'ended', responded_by: userId || null })
      return { id: p.id, status: 'ended' }
    },

    // ── Trips ──────────────────────────────────────────────────────────────
    async createTrip(cid, input, { userId } = {}) {
      input = input || {}
      const carrierId = input.carrier_company_id ? Number(input.carrier_company_id) : cid
      let shipment = null
      if (input.shipment_id != null && input.shipment_id !== '') {
        shipment = await repo.getShipment(cid, Number(input.shipment_id))
        if (!shipment) throw new TransportError('shipment file not found in your company')
      }
      const own = carrierId === cid
      if (!own) {
        const p = await repo.getPartnership(cid, carrierId)
        if (!p || p.status !== 'active') throw new TransportError('you can only request trips from transporters who have accepted you as a partner', 403)
      }
      const vehicle = own ? await ownVehicle(cid, input.vehicle_id) : null
      const driver = own ? await ownDriver(cid, input.driver_id) : null
      const t = await repo.createTrip({
        reference: await newTripReference(), carrier_company_id: carrierId, requester_company_id: shipment || !own ? cid : null,
        shipment_id: shipment ? shipment.id : null, status: own ? (vehicle && driver ? 'assigned' : 'accepted') : 'requested',
        vehicle_id: vehicle ? vehicle.id : null, driver_id: driver ? driver.id : null,
        origin: clean(input.origin, 255) || (shipment && shipment.origin) || null,
        destination: clean(input.destination, 255) || (shipment && shipment.destination) || null,
        border_post: clean(input.border_post, 64) || (shipment && shipment.border_post) || null,
        cargo_description: clean(input.cargo_description, 500), planned_pickup: dateOnly(input.planned_pickup, 'planned pickup'),
        requester_notes: own ? null : clean(input.notes, 1000), carrier_notes: own ? clean(input.notes, 1000) : null, created_by: userId || null,
      })
      await repo.addTripEvent({ trip_id: t.id, status: t.status, source: 'user', actor_company_id: cid, created_by: userId || null, occurred_at: now() })
      if (own) await syncShipmentTruck(t)
      return view(cid, await repo.getTrip(t.id), { withEvents: true })
    },
    async listTrips(cid) {
      const rows = await repo.listTripsFor(cid)
      return Promise.all(rows.map(t => view(cid, t)))
    },
    async getTrip(cid, id) { return view(cid, await visibleTrip(cid, id), { withEvents: true }) },
    async respond(cid, id, accept, { reason, userId } = {}) {
      const t = await carrierTrip(cid, id)
      if (t.status !== 'requested') throw new TransportError('this trip request was already answered', 409)
      if (!accept) await repo.updateTrip(t.id, { decline_reason: clean(reason, 255) })
      await record(t, accept ? 'accepted' : 'declined', { note: accept ? null : clean(reason, 255), actor_company_id: cid, userId })
      return this.getTrip(cid, t.id)
    },
    async assign(cid, id, { vehicle_id, driver_id }, { userId } = {}) {
      const t = await carrierTrip(cid, id)
      if (t.status === 'requested') throw new TransportError('accept the trip before assigning a truck')
      if (CLOSED.includes(t.status)) throw new TransportError('this trip is closed', 409)
      const v = await ownVehicle(cid, vehicle_id), d = await ownDriver(cid, driver_id)
      await repo.updateTrip(t.id, { vehicle_id: v ? v.id : null, driver_id: d ? d.id : null })
      const updated = await repo.getTrip(t.id)
      if (v && d && t.status === 'accepted') await record(updated, 'assigned', { actor_company_id: cid, userId })
      await syncShipmentTruck(updated)
      return this.getTrip(cid, t.id)
    },
    async progress(cid, id, { status, location, note } = {}, { userId } = {}) {
      const t = await carrierTrip(cid, id)
      return this._progress(t, { status, location, note }, { source: 'user', actor_company_id: cid, userId }).then(() => this.getTrip(cid, t.id))
    },
    async _progress(t, { status, location, note }, opts) {
      if (!PROGRESS.includes(status)) throw new TransportError(`status must be one of ${PROGRESS.join(', ')}`)
      if (CLOSED.includes(t.status)) throw new TransportError('this trip is closed', 409)
      if (t.status === 'requested') throw new TransportError('the trip has not been accepted yet', 409)
      if (PROGRESS.indexOf(status) < PROGRESS.indexOf(t.status)) throw new TransportError('a trip cannot move backwards', 409)
      if (status === t.status && !location && !note) return
      await record(t, status, { location, note, ...opts })
    },
    async cancel(cid, id, { reason, userId } = {}) {
      const t = await visibleTrip(cid, id)
      if (CLOSED.includes(t.status)) throw new TransportError('this trip is already closed', 409)
      const isRequesterOnly = t.carrier_company_id !== cid
      if (isRequesterOnly && PROGRESS.includes(t.status)) throw new TransportError('the truck is already on the way — ask the transporter to cancel', 409)
      if (t.driver_token_hash) await repo.updateTrip(t.id, { driver_token_hash: null, driver_token_expires: null })
      await record(t, 'cancelled', { note: clean(reason, 255), actor_company_id: cid, userId })
      return this.getTrip(cid, t.id)
    },

    // ── Driver link (no account) ───────────────────────────────────────────
    async driverLink(cid, id, { days = 14 } = {}) {
      const t = await carrierTrip(cid, id)
      if (CLOSED.includes(t.status)) throw new TransportError('this trip is closed', 409)
      if (!t.driver_id) throw new TransportError('assign a driver first')
      const token = crypto.randomBytes(24).toString('base64url')
      const expires = new Date(now().getTime() + Math.min(Math.max(Number(days) || 14, 1), 30) * 86400000)
      await repo.updateTrip(t.id, { driver_token_hash: sha256(token), driver_token_expires: expires })   // replaces any earlier link
      return { token, expires_at: expires }
    },
    async _tripByToken(token) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null
      const t = await repo.getTripByTokenHash(sha256(token))
      if (!t || !t.driver_token_expires || new Date(t.driver_token_expires) <= now() || CLOSED.includes(t.status)) return null
      return t
    },
    async driverView(token) {
      const t = await this._tripByToken(token)
      if (!t) return null
      const [v, d] = await Promise.all([t.vehicle_id ? repo.getVehicle(t.carrier_company_id, t.vehicle_id) : null, t.driver_id ? repo.getDriver(t.carrier_company_id, t.driver_id) : null])
      const idx = PROGRESS.indexOf(t.status)
      return { reference: t.reference, status: t.status, status_label: (TRIP_STATUS[t.status] || {}).label, origin: t.origin, destination: t.destination,
        border_post: t.border_post, cargo_description: t.cargo_description, vehicle: v ? [v.reg_number, v.trailer_reg].filter(Boolean).join(' / ') : null,
        driver: d ? d.full_name : null,
        next: PROGRESS.slice(Math.max(idx, 0)).map(s => ({ status: s, label: TRIP_STATUS[s].label })) }
    },
    async driverUpdate(token, { status, location, note } = {}) {
      const t = await this._tripByToken(token)
      if (!t) throw NotFound('This driver link is not valid any more. Ask the transport office for a new one.')
      await this._progress(t, { status, location, note }, { source: 'driver_link', actor_company_id: t.carrier_company_id })
      // Delivered closes the trip (and the link): confirm instead of returning nothing.
      return (await this.driverView(token)) || { reference: t.reference, status, status_label: TRIP_STATUS[status].label, done: true, next: [] }
    },
  }
}

module.exports = { createTransportService, TransportError, TRIP_STATUS, PROGRESS, COMPANY_TYPES }
