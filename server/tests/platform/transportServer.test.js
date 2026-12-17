'use strict'
/**
 * Real server + TEST database (migrations 0001–0010): sign-up as a transporter,
 * partnership, trip on an agent's shipment, driver link → shipment timeline.
 * Runs only when LUNARAE_TEST_DB_NAME contains "test".
 */
const crypto = require('crypto')
const { spawn } = require('child_process')
const path = require('path')
const name = process.env.LUNARAE_TEST_DB_NAME || ''
if (!/test/i.test(name)) { console.log('SKIPPED: set LUNARAE_TEST_DB_NAME (must contain "test")'); process.exit(0) }

let passed = 0, failed = 0
const check = (c, m) => { if (c) { passed++; console.log('  ✓ ' + m) } else { failed++; console.log('  ✗ ' + m) } }
const PORT = 5000 + Math.floor(Math.random() * 90)

;(async () => {
  const child = spawn(process.execPath, ['index.js'], { cwd: path.join(__dirname, '..', '..'), env: { ...process.env,
    PORT: String(PORT), NODE_ENV: 'development', PLATFORM_JOBS: 'off', JWT_SECRET: 'tr-' + crypto.randomBytes(24).toString('hex'),
    DB_HOST: process.env.LUNARAE_TEST_DB_HOST || '127.0.0.1', DB_PORT: process.env.LUNARAE_TEST_DB_PORT || '3306',
    DB_USER: process.env.LUNARAE_TEST_DB_USER || 'root', DB_PASS: process.env.LUNARAE_TEST_DB_PASS || '', DB_NAME: name,
    WHATSAPP_MODE: 'mock', INTEGRATIONS_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'), OPENROUTER_API_KEY: '', SMTP_HOST: '', GOOGLE_CLIENT_ID: '' } })
  let log = ''; child.stdout.on('data', d => { log += d }); child.stderr.on('data', d => { log += d })
  const base = `http://127.0.0.1:${PORT}`
  let up = false
  for (let i = 0; i < 120 && !up; i++) { await new Promise(r => setTimeout(r, 500)); try { up = (await fetch(base + '/api/health')).ok } catch {} }
  console.log('\n── Transport (real server, db ' + name + ') ──')
  check(up, 'server starts')
  try {
    if (!up) return
    const reg = async (who, account_type) => {
      const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: who, email: `${who}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}@example.com`, password: 'Tr-pass-123', confirm_password: 'Tr-pass-123', company_name: `${who} Co`, accept_terms: true, account_type }) })
      return { h: { Cookie: (r.headers.get('set-cookie') || '').split(';')[0] }, user: (await r.json()).user }
    }
    const go = async (m, u, h, body) => { const r = await fetch(base + '/api' + u, { method: m, headers: { ...h, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let b = null; try { b = await r.json() } catch {} return { s: r.status, b } }
    const A = await reg('agent'), T = await reg('haulier', 'transporter')
    check(A.user.company_type === 'clearing_agent' && T.user.company_type === 'transporter', 'sign-up returns company_type (transporter chosen at sign-up)')
    const me = await go('GET', '/auth/me', T.h)
    check(me.b.user.company_type === 'transporter', '/auth/me returns company_type')
    const prof = await go('GET', '/transport/profile', T.h)
    check(/^[A-Z2-9]{8}$/.test(prof.b.partner_code || ''), 'transporter code generated and stored (unique key)')
    const truck = (await go('POST', '/transport/vehicles', T.h, { reg_number: 'ADF 9090', trailer_reg: 'AGX 1' })).b
    const drv = (await go('POST', '/transport/drivers', T.h, { full_name: 'Farai D', licence_expiry: '2028-01-31' })).b
    check(truck.id && drv.id && String(drv.licence_expiry).startsWith('2028-01'), 'vehicle and driver stored')
    const pr = await go('POST', '/transport/partners', A.h, { code: prof.b.partner_code })
    check(pr.s === 201 && pr.b.status === 'pending', 'partner request')
    const partners = (await go('GET', '/transport/partners', T.h)).b.partners
    check(partners.length === 1 && /agent Co/.test(partners[0].other.name), 'transporter sees the request with the agent name (JOIN)')
    check((await go('POST', `/transport/partners/${pr.b.id}/respond`, T.h, { accept: true })).b.status === 'active', 'accepted')
    const ship = (await go('POST', '/shipments', A.h, { port_code: 'BB', origin: 'JHB', destination: 'Harare' })).b
    const trip = (await go('POST', '/transport/trips', A.h, { carrier_company_id: T.user.company_id, shipment_id: ship.id, cargo_description: 'Tiles', planned_pickup: '2026-12-01' })).b
    check(trip.status === 'requested' && /^TRP-/.test(trip.reference), `trip requested (${trip.reference})`)
    await go('POST', `/transport/trips/${trip.id}/respond`, T.h, { accept: true })
    const asg = (await go('POST', `/transport/trips/${trip.id}/assign`, T.h, { vehicle_id: truck.id, driver_id: drv.id })).b
    check(asg.status === 'assigned' && asg.vehicle.reg_number === 'ADF 9090', 'assigned')
    const dl = (await go('POST', `/transport/trips/${trip.id}/driver-link`, T.h)).b
    const D = (m, body) => fetch(`${base}/api/drive/${dl.token}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ s: r.status, b: await r.json() }))
    check((await D('GET')).b.reference === trip.reference, 'driver link works on the real server')
    await D('POST', { status: 'loading' }); await D('POST', { status: 'at_border', location: 'Beitbridge' })
    const sd = (await go('GET', `/shipments/${ship.id}`, A.h)).b
    check(sd.shipment.current_status === 'arrived_at_border' && sd.shipment.vehicle_reg === 'ADF 9090 / AGX 1' && sd.trips.length === 1, "agent's shipment follows the truck; trip listed on the file")
    const tv = JSON.stringify((await go('GET', `/transport/trips/${trip.id}`, T.h)).b)
    check(!tv.includes(`"id":${ship.id},`) && tv.includes(ship.reference), 'transporter sees the shipment reference only')
  } catch (e) { check(false, 'error: ' + e.message) }
  finally {
    child.kill()
    if (failed) console.log(log.split('\n').filter(l => /error|Error/.test(l)).slice(-15).join('\n'))
    console.log(`\n  Transport (server): ${passed} passed, ${failed} failed`)
    process.exitCode = failed ? 1 : 0
  }
})()
