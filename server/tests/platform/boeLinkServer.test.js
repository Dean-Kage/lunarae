'use strict'
/**
 * Real server + TEST database: saving a BOE with shipment_id (as the BOE page's
 * "Shipment file" picker does) links it to the shipment file and updates the timeline.
 * Runs only when LUNARAE_TEST_DB_NAME contains "test" (migrations 0001–0009 applied).
 */
const crypto = require('crypto')
const { spawn } = require('child_process')
const path = require('path')
const name = process.env.LUNARAE_TEST_DB_NAME || ''
if (!/test/i.test(name)) { console.log('SKIPPED: set LUNARAE_TEST_DB_NAME (must contain "test")'); process.exit(0) }

let passed = 0, failed = 0
const check = (c, m) => { if (c) { passed++; console.log('  ✓ ' + m) } else { failed++; console.log('  ✗ ' + m) } }
const PORT = 4900 + Math.floor(Math.random() * 90)

;(async () => {
  const child = spawn(process.execPath, ['index.js'], { cwd: path.join(__dirname, '..', '..'), env: { ...process.env,
    PORT: String(PORT), NODE_ENV: 'development', PLATFORM_JOBS: 'off', JWT_SECRET: 'boe-' + crypto.randomBytes(24).toString('hex'),
    DB_HOST: process.env.LUNARAE_TEST_DB_HOST || '127.0.0.1', DB_PORT: process.env.LUNARAE_TEST_DB_PORT || '3306',
    DB_USER: process.env.LUNARAE_TEST_DB_USER || 'root', DB_PASS: process.env.LUNARAE_TEST_DB_PASS || '', DB_NAME: name,
    WHATSAPP_MODE: 'mock', INTEGRATIONS_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'), OPENROUTER_API_KEY: '', SMTP_HOST: '', GOOGLE_CLIENT_ID: '' } })
  let log = ''; child.stdout.on('data', d => { log += d }); child.stderr.on('data', d => { log += d })
  const base = `http://127.0.0.1:${PORT}`
  let up = false
  for (let i = 0; i < 120 && !up; i++) { await new Promise(r => setTimeout(r, 500)); try { up = (await fetch(base + '/api/health')).ok } catch {} }
  console.log('\n── BOE → shipment file (real server, db ' + name + ') ──')
  check(up, 'server starts')
  try {
    if (!up) return
    const reg = async who => {
      const r = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: who, email: `${who}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}@example.com`, password: 'Boe-pass-123', confirm_password: 'Boe-pass-123', company_name: `${who} Co`, accept_terms: true }) })
      return { Cookie: (r.headers.get('set-cookie') || '').split(';')[0] }
    }
    const A = await reg('boea'), B = await reg('boeb')
    const J = (h, body) => ({ ...h, 'Content-Type': 'application/json' })
    const ship = await (await fetch(base + '/api/shipments', { method: 'POST', headers: J(A), body: JSON.stringify({ port_code: 'BB', transport_mode: 'road' }) })).json()
    check(/^SIBB\d{9}$/.test(ship.reference), `shipment file opened (${ship.reference})`)
    const result = { importer: 'Acme', totals: { total_customs_duty_usd: 100, total_vat_usd: 31, total_duty_payable_usd: 131 },
      line_items: [{ line_no: 1, description: 'Tyres', hs_code: '4011.10.00', import_licence_required: true }] }
    const save = (h, body) => fetch(base + '/api/boes', { method: 'POST', headers: J(h), body: JSON.stringify({ importer: 'Acme', exporter: 'X', total_duty: 100, total_vat: 31, total_payable: 131, xml_data: '<x/>', result_json: JSON.stringify(result), ...body }) })

    let r = await save(A, { shipment_id: ship.id }); let b = await r.json()
    check(r.status === 201 && b.id && b.shipment && b.shipment.linked === true, 'BOE saved with shipment_id → linked')
    let det = await (await fetch(`${base}/api/shipments/${ship.id}`, { headers: A })).json()
    check(det.shipment.boe_id === b.id && det.boes.length === 1 && det.boes[0].totals.total_payable_usd === 131, 'file shows the BOE and its saved total payable')
    check(det.shipment.current_status === 'boe_prepared' && det.events.some(e => e.label === 'Bill of Entry prepared'), 'timeline: Bill of Entry prepared')
    check(det.boes[0].licence_lines.length === 1 && det.checklist.permits === false, 'licence line flagged; checklist asks for the permit')

    r = await save(A, {}); b = await r.json()
    check(r.status === 201 && !b.shipment, 'BOE without a shipment saves exactly as before')
    r = await save(B, { shipment_id: ship.id }); b = await r.json()
    check(r.status === 201 && b.id && b.shipment && b.shipment.linked === false, "company B's BOE is saved but NOT linked to company A's file")
    det = await (await fetch(`${base}/api/shipments/${ship.id}`, { headers: A })).json()
    check(det.boes.length === 1, "company A's file still has only its own BOE")
    r = await save(A, { shipment_id: 99999999 }); b = await r.json()
    check(r.status === 201 && b.shipment.linked === false && /not found/i.test(b.shipment.error), 'unknown shipment: BOE still saved, link error reported')
    const cand = await (await fetch(`${base}/api/shipments/${ship.id}/boe-candidates`, { headers: A })).json()
    check(Array.isArray(cand.boes) && cand.boes.length >= 1 && cand.boes.every(x => !x.result_json), 'candidates list unlinked BOEs (summary fields only)')
  } catch (e) { check(false, 'error: ' + e.message) }
  finally {
    child.kill()
    if (failed) console.log(log.split('\n').filter(l => /error|Error|BOE/.test(l)).slice(-15).join('\n'))
    console.log(`\n  BOE link (server): ${passed} passed, ${failed} failed`)
    process.exitCode = failed ? 1 : 0
  }
})()
