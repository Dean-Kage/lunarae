'use strict'
/**
 * Transport tests (in-memory repo): organisation type, fleet, partnerships, trips,
 * driver links, mirroring to the agent's shipment, and who-can-see-what.
 * Run: node tests/platform/transport.test.js   (from server/)
 */
const crypto = require('crypto')
process.env.INTEGRATIONS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
process.env.WHATSAPP_MODE = 'mock'
const os = require('os'), fs = require('fs'), path = require('path')
const H = require('../security/_harness')
const express = require('express')
const { createMemoryRepo } = require(H.R('platform', 'memoryRepo.js'))
const { createPlatform } = require(H.R('platform', 'index.js'))
const { createDocStore } = require(H.R('logistics', 'docStore.js'))

let clock = new Date('2026-11-25T08:00:00Z')
const now = () => new Date(clock)
const tick = (ms = 60000) => { clock = new Date(clock.getTime() + ms) }

;(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lunarae-tr-'))
  const repo = createMemoryRepo()
  repo._addCompany({ id: 7, company_name: 'Acme Clearing' })                // clearing agent
  repo._addCompany({ id: 9, company_name: 'Swift Haulage' })                // will become a transporter
  repo._addCompany({ id: 11, company_name: 'Other Agent' })                 // unrelated agent
  repo._addCompany({ id: 12, company_name: 'Other Haulage', company_type: 'transporter' })
  const platform = createPlatform({ repo, verify: H.verify, requireRole: require(H.R('middleware', 'requireRole.js')), now,
    http: { post: async () => ({ status: 200 }) }, log: { error() {}, warn() {} }, docStore: createDocStore({ dir: tmp }) })
  const app = express()
  app.use(express.json())
  app.use('/api/track', platform.trackingRouter)
  app.use('/api/drive', platform.driverRouter)
  app.use('/api', platform.apiRouter)
  const srv = await H.listen(app)

  const agentOwner = { id: 701, role: 'company_owner', company_id: 7 }, agentClerk = { id: 702, role: 'clerk', company_id: 7 }
  const trOwner = { id: 901, role: 'company_owner', company_id: 9 }, trClerk = { id: 902, role: 'clerk', company_id: 9 }
  const otherAgent = { id: 1101, role: 'company_owner', company_id: 11 }, otherTr = { id: 1201, role: 'company_owner', company_id: 12 }
  const call = (m, u, user, body) => fetch(srv.base + '/api' + u, { method: m, headers: { 'Content-Type': 'application/json', ...H.auth(user) }, body: body ? JSON.stringify(body) : undefined })
  const j = async r => { try { return await r.json() } catch { return null } }
  const go = async (m, u, user, body) => { const r = await call(m, u, user, body); return { s: r.status, b: await j(r) } }

  // ── Organisation type ────────────────────────────────────────────────────
  H.section('Organisation type')
  let r = await go('GET', '/transport/profile', agentClerk)
  H.check(r.s === 200 && r.b.company_type === 'clearing_agent' && r.b.partner_code === null, 'default: clearing agent, no Transporter code')
  H.check((await go('PUT', '/transport/profile', trClerk, { company_type: 'transporter' })).s === 403, 'only the owner changes the organisation type')
  H.check((await go('PUT', '/transport/profile', trOwner, { company_type: 'airline' })).s === 400, 'unknown type rejected')
  r = await go('PUT', '/transport/profile', trOwner, { company_type: 'transporter' })
  const code = r.b.partner_code
  H.check(r.s === 200 && r.b.company_type === 'transporter' && /^[A-HJ-NP-Z2-9]{8}$/.test(code || ''), `transporter gets an 8-character Transporter code (${code})`)
  H.check((await go('GET', '/transport/profile', trOwner)).b.partner_code === code, 'code is stable')

  // ── Fleet ────────────────────────────────────────────────────────────────
  H.section('Fleet')
  H.check((await go('POST', '/transport/vehicles', trClerk, {})).s === 400, 'registration required')
  const truck = (await go('POST', '/transport/vehicles', trClerk, { reg_number: 'aed 1234', trailer_reg: 'aeh 5678', vehicle_type: 'truck_trailer', capacity_tonnes: 34 })).b
  H.check(truck.reg_number === 'AED 1234' && truck.trailer_reg === 'AEH 5678' && truck.company_id === 9, 'vehicle added (registration upper-cased)')
  H.check((await go('POST', '/transport/vehicles', trClerk, { reg_number: 'AED 1234' })).s === 409, 'duplicate registration → 409')
  H.check((await go('POST', '/transport/vehicles', trClerk, { reg_number: 'X', capacity_tonnes: 'heavy' })).s === 400, 'bad capacity rejected')
  const drv = (await go('POST', '/transport/drivers', trClerk, { full_name: 'Tinashe Moyo', phone: '+263 77 300 4000', wa_id: '263773004000', licence_number: 'L123', licence_expiry: '2027-06-30' })).b
  H.check(drv.id && drv.company_id === 9 && drv.licence_expiry === '2027-06-30', 'driver added')
  H.check((await go('POST', '/transport/drivers', trClerk, { full_name: 'X', licence_expiry: '30/06/2027' })).s === 400, 'bad licence date rejected')
  H.check((await go('PUT', `/transport/vehicles/${truck.id}`, agentOwner, { status: 'inactive' })).s === 404, "another company cannot edit this company's truck")
  H.check(!(await go('GET', '/transport/vehicles', agentOwner)).b.vehicles.some(v => v.id === truck.id), "fleet lists are per company")
  H.check((await go('PUT', `/transport/vehicles/${truck.id}`, trClerk, { status: 'maintenance' })).b.status === 'maintenance', 'vehicle status updated')
  await go('PUT', `/transport/vehicles/${truck.id}`, trClerk, { status: 'active' })

  // ── Partnerships ─────────────────────────────────────────────────────────
  H.section('Partnerships')
  H.check((await go('POST', '/transport/partners', agentClerk, { code })).s === 403, 'only the agent owner sends a partner request')
  H.check((await go('POST', '/transport/partners', agentOwner, { code: 'ZZZZZZZZ' })).s === 404, 'unknown code → 404')
  H.check((await go('POST', '/transport/partners', trOwner, { code })).s === 400, 'cannot partner with yourself')
  r = await go('POST', '/transport/partners', agentOwner, { code: code.toLowerCase().slice(0, 4) + '-' + code.slice(4).toLowerCase() })
  H.check(r.s === 201 && r.b.status === 'pending' && r.b.transporter === 'Swift Haulage', 'agent requests partnership (code typed loosely)')
  const pid = r.b.id
  // Requesting a trip before the transporter accepts is refused
  H.check((await go('POST', '/transport/trips', agentClerk, { carrier_company_id: 9, origin: 'Durban' })).s === 403, 'no trip requests before the transporter accepts')
  const trPartners = (await go('GET', '/transport/partners', trOwner)).b.partners
  H.check(trPartners.length === 1 && trPartners[0].side === 'my_agent' && trPartners[0].other.name === 'Acme Clearing' && trPartners[0].status === 'pending', 'transporter sees the pending request')
  H.check((await go('POST', `/transport/partners/${pid}/respond`, agentOwner, { accept: true })).s === 404, 'the agent cannot accept its own request')
  H.check((await go('POST', `/transport/partners/${pid}/respond`, otherTr, { accept: true })).s === 404, 'another transporter cannot accept it')
  H.check((await go('POST', `/transport/partners/${pid}/respond`, trOwner, { accept: true })).b.status === 'active', 'transporter accepts')
  H.check((await go('POST', `/transport/partners/${pid}/respond`, trOwner, { accept: true })).s === 409, 'cannot answer twice')
  H.check((await go('GET', '/transport/partners', agentOwner)).b.partners[0].status === 'active', 'agent sees the partnership as active')

  // ── Scenario: agent requests a truck from the transporter for a shipment ──
  H.section('Agent → transporter trip for a shipment')
  const client = (await go('POST', '/clients', agentClerk, { name: 'Secret Importer Ltd', tin: '2000555111' })).b
  const ship = (await go('POST', '/shipments', agentClerk, { port_code: 'BB', client_id: client.id, origin: 'Johannesburg', destination: 'Harare', transport_mode: 'road' })).b
  await go('POST', `/shipments/${ship.id}/documents`, agentClerk) // no-op (no file) — just ensures the route exists
  H.check((await go('POST', '/transport/trips', agentClerk, { carrier_company_id: 12, shipment_id: ship.id })).s === 403, 'cannot request from a transporter without a partnership')
  H.check((await go('POST', '/transport/trips', otherAgent, { carrier_company_id: 9, shipment_id: ship.id })).s === 400, "another agent cannot use this agent's shipment")
  r = await go('POST', '/transport/trips', agentClerk, { carrier_company_id: 9, shipment_id: ship.id, cargo_description: '20 pallets of tiles, 28 t', planned_pickup: '2026-11-27', notes: 'Call before loading' })
  const trip = r.b
  H.check(r.s === 201 && trip.status === 'requested' && /^TRP-\d{6}-[0-9A-F]{4}$/.test(trip.reference) && trip.my_role === 'requester', `trip requested (${trip.reference})`)
  H.check(trip.origin === 'Johannesburg' && trip.destination === 'Harare' && trip.border_post === 'Beitbridge', 'route filled from the shipment file')
  let tv = (await go('GET', `/transport/trips/${trip.id}`, trOwner)).b
  H.check(tv.my_role === 'carrier' && tv.requester.name === 'Acme Clearing' && tv.shipment.reference === ship.reference && tv.cargo_description.includes('tiles'), 'transporter sees route, cargo and the shipment reference')
  const txt = JSON.stringify(tv)
  H.check(!txt.includes('Secret Importer') && !txt.includes('2000555111') && tv.shipment.id === undefined && !('customer_wa_id' in tv), "transporter never sees the agent's client, TIN or internal shipment id")
  H.check((await go('GET', `/transport/trips/${trip.id}`, otherTr)).s === 404 && (await go('GET', `/transport/trips/${trip.id}`, otherAgent)).s === 404, 'unrelated companies cannot see the trip')
  H.check((await go('POST', `/transport/trips/${trip.id}/respond`, agentClerk, { accept: true })).s === 403, 'the agent cannot accept on behalf of the transporter')
  H.check((await go('POST', `/transport/trips/${trip.id}/assign`, trClerk, { vehicle_id: truck.id, driver_id: drv.id })).s === 400, 'cannot assign before accepting')
  H.check((await go('POST', `/transport/trips/${trip.id}/progress`, trClerk, { status: 'loading' })).s === 409, 'cannot post progress before accepting')
  H.check((await go('POST', `/transport/trips/${trip.id}/respond`, trClerk, { accept: true })).b.status === 'accepted', 'transporter accepts the trip')
  const agentTruck = (await go('POST', '/transport/vehicles', agentOwner, { reg_number: 'AAA 1111' })).b
  H.check((await go('POST', `/transport/trips/${trip.id}/assign`, trClerk, { vehicle_id: agentTruck.id })).s === 400, "transporter cannot assign another company's truck")
  tv = (await go('POST', `/transport/trips/${trip.id}/assign`, trClerk, { vehicle_id: truck.id, driver_id: drv.id })).b
  H.check(tv.status === 'assigned' && tv.vehicle.reg_number === 'AED 1234' && tv.driver.full_name === 'Tinashe Moyo', 'truck and driver assigned')
  let agentView = (await go('GET', `/transport/trips/${trip.id}`, agentClerk)).b
  H.check(agentView.driver.full_name === 'Tinashe Moyo' && agentView.driver.phone === undefined && agentView.carrier_notes === undefined, "agent sees truck and driver name, not the driver's phone or carrier notes")
  let sd = (await go('GET', `/shipments/${ship.id}`, agentClerk)).b
  H.check(sd.shipment.vehicle_reg === 'AED 1234 / AEH 5678' && sd.shipment.driver_name === 'Tinashe Moyo' && sd.shipment.carrier === 'Swift Haulage', "shipment file gets the truck, driver and transporter")
  H.check(sd.trips.length === 1 && sd.trips[0].reference === trip.reference, 'shipment file lists its trip')

  // ── Driver link ──────────────────────────────────────────────────────────
  H.section('Driver link')
  H.check((await go('POST', `/transport/trips/${trip.id}/driver-link`, agentClerk)).s === 403, 'only the transporter creates driver links')
  const dl = (await go('POST', `/transport/trips/${trip.id}/driver-link`, trClerk)).b
  H.check(/\/drive\/[A-Za-z0-9_-]{30,}$/.test(dl.url) && !repo._tables.trips[0].driver_token_hash.includes(dl.token), 'driver link created; only its hash is stored')
  const D = (m, body, tok = dl.token) => fetch(`${srv.base}/api/drive/${tok}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async x => ({ s: x.status, b: await j(x) }))
  let dv = await D('GET')
  H.check(dv.s === 200 && dv.b.reference === trip.reference && dv.b.vehicle === 'AED 1234 / AEH 5678' && dv.b.next[0].status === 'loading', 'driver page shows the trip and next steps')
  H.check(!JSON.stringify(dv.b).match(/Secret|2000555111|SIBB|Acme/), "driver page shows no client, shipment or agent details")
  tick(); dv = await D('POST', { status: 'loading', location: 'City Deep, JHB' })
  tick(); dv = await D('POST', { status: 'in_transit' })
  H.check(dv.s === 200 && dv.b.status === 'in_transit', 'driver posts Loading then In transit')
  H.check((await D('POST', { status: 'loading' })).s === 409, 'driver cannot move the trip backwards')
  H.check((await D('POST', { status: 'teleported' })).s === 400, 'unknown status rejected')
  tick(); await D('POST', { status: 'at_border', location: 'Beitbridge', note: 'Queue 3 km' })
  sd = (await go('GET', `/shipments/${ship.id}`, agentClerk)).b
  const evs = sd.events.map(e => e.event_type)
  H.check(evs.includes('dispatched') && evs.includes('in_transit') && sd.shipment.current_status === 'arrived_at_border', "the agent's shipment timeline follows the truck (dispatched → in transit → at border)")
  H.check(sd.events.find(e => e.event_type === 'arrived_at_border').note.includes(trip.reference) && sd.events.find(e => e.event_type === 'arrived_at_border').location === 'Beitbridge', 'shipment event carries the trip reference and location')
  const link = (await go('POST', `/shipments/${ship.id}/tracking-link`, agentClerk, {})).b
  const pub = await j(await fetch(`${srv.base}/api/track/${link.token}`))
  H.check(pub.status === 'Arrived at the border' && pub.events.some(e => e.status === 'Arrived at the border'), "the client's tracking page shows the truck at the border")
  // New link replaces the old one
  const dl2 = (await go('POST', `/transport/trips/${trip.id}/driver-link`, trClerk)).b
  H.check((await D('GET')).s === 404 && (await D('GET', null, dl2.token)).s === 200, 'a new driver link replaces the old one')
  tick(); await D('POST', { status: 'border_cleared' }, dl2.token)
  tick(); dv = await D('POST', { status: 'delivered', location: 'Harare' }, dl2.token)
  H.check(dv.s === 200 && dv.b.done === true, 'delivered confirmed to the driver')
  H.check((await D('GET', null, dl2.token)).s === 404, 'link stops working once the trip is delivered')
  sd = (await go('GET', `/shipments/${ship.id}`, agentClerk)).b
  H.check(sd.shipment.current_status === 'delivered', 'shipment marked delivered')
  H.check((await go('POST', `/transport/trips/${trip.id}/cancel`, agentClerk)).s === 409, 'a delivered trip cannot be cancelled')
  // Expiry
  const t2 = (await go('POST', '/transport/trips', agentClerk, { carrier_company_id: 9 })).b
  await go('POST', `/transport/trips/${t2.id}/respond`, trClerk, { accept: true })
  await go('POST', `/transport/trips/${t2.id}/assign`, trClerk, { vehicle_id: truck.id, driver_id: drv.id })
  const dl3 = (await go('POST', `/transport/trips/${t2.id}/driver-link`, trClerk, { days: 1 })).b
  tick(2 * 86400000)
  H.check((await D('GET', null, dl3.token)).s === 404, 'expired driver link refused')
  H.check((await D('GET', null, 'short')).s === 404, 'malformed token refused')

  // ── Decline / cancel ─────────────────────────────────────────────────────
  H.section('Decline and cancel')
  const t3 = (await go('POST', '/transport/trips', agentClerk, { carrier_company_id: 9, origin: 'Beira' })).b
  r = await go('POST', `/transport/trips/${t3.id}/respond`, trClerk, { accept: false, reason: 'No trucks this week' })
  H.check(r.b.status === 'declined' && r.b.decline_reason === 'No trucks this week', 'transporter declines with a reason')
  H.check((await go('GET', `/transport/trips/${t3.id}`, agentClerk)).b.decline_reason === 'No trucks this week', 'agent sees why')
  const t4 = (await go('POST', '/transport/trips', agentClerk, { carrier_company_id: 9 })).b
  await go('POST', `/transport/trips/${t4.id}/respond`, trClerk, { accept: true })
  await go('POST', `/transport/trips/${t4.id}/assign`, trClerk, { vehicle_id: truck.id, driver_id: drv.id })
  await go('POST', `/transport/trips/${t4.id}/progress`, trClerk, { status: 'loading' })
  H.check((await go('POST', `/transport/trips/${t4.id}/cancel`, agentClerk)).s === 409, 'agent cannot cancel once the truck is loading')
  H.check((await go('POST', `/transport/trips/${t4.id}/cancel`, trClerk, { reason: 'Breakdown' })).b.status === 'cancelled', 'transporter can cancel')
  const t5 = (await go('POST', '/transport/trips', agentClerk, { carrier_company_id: 9 })).b
  H.check((await go('POST', `/transport/trips/${t5.id}/cancel`, agentClerk)).b.status === 'cancelled', 'agent cancels a request not yet started')
  // Ending the partnership blocks new requests
  await go('POST', `/transport/partners/${pid}/end`, agentOwner)
  H.check((await go('POST', '/transport/trips', agentClerk, { carrier_company_id: 9 })).s === 403, 'after the partnership ends, no new requests')
  H.check((await go('POST', '/transport/partners', agentOwner, { code })).b.status === 'pending', 'agent can ask again (back to pending)')

  // ── Scenario: agent with its own trucks ──────────────────────────────────
  H.section('Agent with its own trucks')
  const ownDriver = (await go('POST', '/transport/drivers', agentClerk, { full_name: 'Own Driver' })).b
  const ship2 = (await go('POST', '/shipments', agentClerk, { port_code: 'FB', origin: 'Beira', destination: 'Mutare' })).b
  r = await go('POST', '/transport/trips', agentClerk, { shipment_id: ship2.id, vehicle_id: agentTruck.id, driver_id: ownDriver.id })
  H.check(r.s === 201 && r.b.status === 'assigned' && r.b.my_role === 'own' && r.b.carrier.name === 'Acme Clearing', 'own-fleet trip starts as assigned')
  H.check((await go('POST', '/transport/trips', agentClerk, { vehicle_id: truck.id })).s === 400, "cannot put another company's truck on an own trip")
  await go('POST', `/transport/trips/${r.b.id}/progress`, agentClerk, { status: 'in_transit', location: 'Machipanda' })
  H.check((await go('GET', `/shipments/${ship2.id}`, agentClerk)).b.shipment.current_status === 'in_transit', 'own trip progress updates the shipment')

  // ── Scenario: transporter working alone ──────────────────────────────────
  H.section('Transporter working alone')
  r = await go('POST', '/transport/trips', trClerk, { origin: 'Harare', destination: 'Lusaka', cargo_description: 'Maize', vehicle_id: truck.id, driver_id: drv.id })
  H.check(r.s === 201 && r.b.my_role === 'own' && r.b.requester === null && r.b.shipment === null, 'transporter creates its own trip (no agent, no shipment)')
  H.check(!(await go('GET', '/transport/trips', agentClerk)).b.trips.some(t => t.id === r.b.id), "the agent does not see the transporter's private trips")
  const trList = (await go('GET', '/transport/trips', trClerk)).b.trips
  H.check(trList.some(t => t.my_role === 'carrier') && trList.some(t => t.my_role === 'own'), "transporter's list shows both partner requests and its own trips")

  await srv.close()
  fs.rmSync(tmp, { recursive: true, force: true })
  process.exitCode = H.summary('Transport') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
