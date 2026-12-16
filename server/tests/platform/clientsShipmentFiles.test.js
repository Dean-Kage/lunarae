'use strict'
/**
 * Client (importer) management + shipment file tests (in-memory repo, temp upload dir).
 * Covers: port-based references (SIFB202611001…), per-port/per-month counters,
 * tenant isolation of clients/suppliers/documents, transport documents by mode,
 * typed uploads with content checks, checklist, editing, public tracking fields.
 * Run: node tests/platform/clientsShipmentFiles.test.js   (from server/)
 */
const os = require('os')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
process.env.INTEGRATIONS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
process.env.WHATSAPP_MODE = 'mock'
const H = require('../security/_harness')
const express = require('express')
const { createMemoryRepo } = require(H.R('platform', 'memoryRepo.js'))
const { createPlatform } = require(H.R('platform', 'index.js'))
const { createDocStore } = require(H.R('logistics', 'docStore.js'))
const { periodOf, formatReference } = require(H.R('logistics', 'entryPorts.js'))

// Clock fixed in Nov 2026 (Harare time), movable to test the monthly restart.
let clock = new Date('2026-11-25T10:00:00Z')
const now = () => new Date(clock)

;(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lunarae-docs-'))
  const repo = createMemoryRepo()
  const platform = createPlatform({ repo, verify: H.verify, requireRole: require(H.R('middleware', 'requireRole.js')), now,
    http: { post: async () => ({ status: 200 }) }, log: { error() {}, warn() {} }, docStore: createDocStore({ dir: tmp }) })
  const app = express()
  app.use(express.json())
  app.use('/api/track', platform.trackingRouter)
  app.use('/api', platform.apiRouter)
  const srv = await H.listen(app)

  const ownerA = { id: 1001, role: 'company_owner', company_id: 7 }
  const clerkA = { id: 1002, role: 'clerk', company_id: 7 }
  const ownerB = { id: 2001, role: 'company_owner', company_id: 9 }
  const call = (method, url, user, body) => fetch(srv.base + url, { method,
    headers: { 'Content-Type': 'application/json', ...H.auth(user) }, body: body ? JSON.stringify(body) : undefined })
  const j = async r => { try { return await r.json() } catch { return null } }
  const uploadFile = (url, user, { name, bytes, doc_type }) => {
    const fd = new FormData()
    fd.append('doc_type', doc_type)
    fd.append('file', new Blob([bytes]), name)
    return fetch(srv.base + url, { method: 'POST', headers: { ...H.auth(user) }, body: fd })
  }
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')

  // ── Reference format ─────────────────────────────────────────────────────
  H.section('Reference format')
  H.check(periodOf(new Date('2026-11-25T10:00:00Z')) === '202611', 'period is YYYYMM')
  H.check(periodOf(new Date('2026-11-30T22:30:00Z')) === '202612', 'period uses Zimbabwe time (UTC+2): 30 Nov 22:30 UTC is already December')
  H.check(formatReference('FB', '202611', 1) === 'SIFB202611001', 'SIFB202611001 format')
  H.check(formatReference('BB', '202611', 1234) === 'SIBB2026111234', 'numbers above 999 keep growing, never truncated')

  // ── Ports ────────────────────────────────────────────────────────────────
  H.section('Ports of entry')
  let ports = (await j(await call('GET', '/api/entry-ports', clerkA))).ports
  H.check(ports.some(p => p.code === 'BB' && p.name === 'Beitbridge') && ports.some(p => p.code === 'FB'), 'built-in ports BB (Beitbridge) and FB (Forbes)')
  H.check((await call('POST', '/api/entry-ports', clerkA, { code: 'CH', name: 'Chirundu' })).status === 403, 'clerk cannot add ports (owner only)')
  H.check((await call('POST', '/api/entry-ports', ownerA, { code: 'c1', name: 'Bad' })).status === 400, 'invalid port code rejected')
  ports = (await j(await call('POST', '/api/entry-ports', ownerA, { code: 'ch', name: 'Chirundu' }))).ports
  H.check(ports.some(p => p.code === 'CH' && p.name === 'Chirundu'), 'owner adds Chirundu as CH (code upper-cased)')
  H.check(!(await j(await call('GET', '/api/entry-ports', ownerB))).ports.some(p => p.code === 'CH'), "company B does not see company A's custom port")

  // ── Clients & suppliers ──────────────────────────────────────────────────
  H.section('Clients & suppliers')
  H.check((await call('POST', '/api/clients', clerkA, { tin: '123' })).status === 400, 'client name required')
  H.check((await call('POST', '/api/clients', clerkA, { name: 'X', wa_id: '12' })).status === 400, 'invalid WhatsApp number rejected')
  let r = await call('POST', '/api/clients', clerkA, { name: 'Acme Hardware (Pvt) Ltd', tin: '2000123456', wa_id: '+263 77 111 2222', email: 'imports@acme.example', contact_person: 'Rudo' })
  const acme = await j(r)
  H.check(r.status === 201 && acme.wa_id === '263771112222' && acme.company_id === 7, 'clerk creates a client; WhatsApp normalised')
  H.check((await call('POST', '/api/clients', clerkA, { name: 'Acme again', tin: '2000123456' })).status === 409, 'duplicate TIN in the same company → 409')
  const bClient = await j(await call('POST', '/api/clients', ownerB, { name: 'Beta Imports', tin: '2000123456' }))
  H.check(bClient && bClient.id && bClient.company_id === 9, 'another company may register the same TIN (registers are per company)')
  const sup = await j(await call('POST', '/api/suppliers', clerkA, { name: 'Shenzhen Tools Co', country: 'China' }))
  const supB = await j(await call('POST', '/api/suppliers', ownerB, { name: 'B supplier' }))
  H.check(sup.id && sup.company_id === 7, 'supplier created')
  H.check((await call('GET', `/api/clients/${acme.id}`, ownerB)).status === 404, "company B cannot open company A's client")
  H.check((await call('PUT', `/api/clients/${acme.id}`, ownerB, { name: 'hijack' })).status === 404, "company B cannot edit company A's client")
  H.check(!(await j(await call('GET', '/api/clients', ownerB))).clients.some(c => c.id === acme.id), "company B's list excludes company A's clients")
  H.check((await j(await call('GET', '/api/clients?q=acme', clerkA))).clients.length === 1, 'search by name')
  H.check((await j(await call('GET', '/api/clients?q=2000123456', clerkA))).clients.length === 1, 'search by TIN')

  // ── Shipment files ───────────────────────────────────────────────────────
  H.section('Shipment file')
  const mk = (user, body) => call('POST', '/api/shipments', user, body).then(async x => ({ status: x.status, body: await j(x) }))
  let s1 = await mk(clerkA, { port_code: 'FB', client_id: acme.id, supplier_id: sup.id, transport_mode: 'sea', transport_doc_number: 'MAEU123456789', container_numbers: 'MSKU1234567' })
  H.check(s1.status === 201 && s1.body.reference === 'SIFB202611001', `first Forbes file → SIFB202611001 (got ${s1.body && s1.body.reference})`)
  H.check(s1.body.transport_doc_type === 'bill_of_lading' && s1.body.transport_doc_number === 'MAEU123456789', 'sea → Bill of Lading number stored')
  H.check(s1.body.customer_name === acme.name && s1.body.customer_wa_id === '263771112222', "client's name and WhatsApp fill the customer contact")
  H.check(s1.body.border_post === 'Forbes (Mutare)', 'border post defaults to the port name')
  const s2 = await mk(clerkA, { port_code: 'BB', client_id: acme.id, transport_mode: 'road', transport_doc_number: 'RM-77' })
  H.check(s2.body.reference === 'SIBB202611001', `first Beitbridge file → SIBB202611001, independent of Forbes (got ${s2.body.reference})`)
  H.check(s2.body.transport_doc_type === 'road_manifest', 'road → Road Manifest')
  const s3 = await mk(clerkA, { port_code: 'FB', transport_mode: 'air' })
  H.check(s3.body.reference === 'SIFB202611002' && s3.body.transport_doc_type === 'air_waybill', 'second Forbes file → SIFB202611002; air → Air Waybill')
  H.check((await mk(clerkA, { port_code: 'FB', transport_mode: 'rail' })).body.transport_doc_type === 'rail_note', 'rail → Rail Note')
  const b1 = await mk(ownerB, { port_code: 'FB' })
  H.check(b1.body.reference === 'SIFB202611001', 'company B has its own numbering (its first Forbes file is also 001)')
  H.check((await mk(clerkA, { port_code: 'XX' })).status === 400, 'unknown port rejected')
  H.check((await mk(clerkA, { port_code: 'FB', client_id: bClient.id })).status === 400, "cannot link company B's client to a company A shipment")
  H.check((await mk(clerkA, { port_code: 'FB', supplier_id: supB.id })).status === 400, "cannot link company B's supplier")
  H.check((await mk(clerkA, { port_code: 'CH' })).body.reference === 'SICH202611001', "company's own port code works (SICH…)")
  // A hand-typed reference that collides with the next number is skipped, not duplicated.
  await mk(clerkA, { reference: 'SIBB202611002' })
  H.check((await mk(clerkA, { port_code: 'BB' })).body.reference === 'SIBB202611003', 'a number already used by hand is skipped')
  clock = new Date('2026-12-01T08:00:00Z')
  H.check((await mk(clerkA, { port_code: 'FB' })).body.reference === 'SIFB202612001', 'numbering restarts in a new month (SIFB202612001)')
  clock = new Date('2026-11-25T10:00:00Z')
  H.check(/^LUN-/.test((await mk(clerkA, {})).body.reference), 'no port given (e.g. API) → previous LUN- reference still works')

  // ── Editing ──────────────────────────────────────────────────────────────
  H.section('Editing')
  r = await call('PATCH', `/api/shipments/${s3.body.id}`, clerkA, { client_id: acme.id, transport_doc_number: '176-12345675', vessel_or_flight: 'ET 873', expected_arrival: '2026-12-02', reference: 'HACK' })
  let e = await j(r)
  H.check(r.status === 200 && e.client_id === acme.id && e.transport_doc_number === '176-12345675' && e.vessel_or_flight === 'ET 873', 'edit links client and transport details')
  H.check(e.reference === 'SIFB202611002', 'reference cannot be changed by editing')
  H.check((await call('PATCH', `/api/shipments/${s3.body.id}`, clerkA, { expected_arrival: '02/12/2026' })).status === 400, 'bad date rejected')
  H.check((await call('PATCH', `/api/shipments/${s3.body.id}`, clerkA, { client_id: bClient.id })).status === 400, "edit cannot link another company's client")
  H.check((await call('PATCH', `/api/shipments/${s3.body.id}`, ownerB, { notes: 'x' })).status === 404, "company B cannot edit company A's shipment")
  e = await j(await call('PATCH', `/api/shipments/${s3.body.id}`, clerkA, { transport_mode: 'sea' }))
  H.check(e.transport_doc_type === 'bill_of_lading', 'changing mode updates the document type')

  // ── Client view ──────────────────────────────────────────────────────────
  const view = await j(await call('GET', `/api/clients/${acme.id}`, clerkA))
  H.check(view.record.id === acme.id && view.shipments.length === 3 && view.shipments.every(s => s.client_id === acme.id), "client view lists that client's shipment files")
  H.check((await j(await call('GET', '/api/clients', clerkA))).clients.find(c => c.id === acme.id).shipment_count === 3, 'client list shows shipment count')

  // ── Documents ────────────────────────────────────────────────────────────
  H.section('Documents')
  let det = await j(await call('GET', `/api/shipments/${s1.body.id}`, clerkA))
  H.check(det.checklist && det.checklist.commercial_invoice === false && det.checklist.transport_document === true && det.checklist.client === true, 'checklist: invoice missing, transport doc and client present')
  H.check(det.client && det.client.name === acme.name && det.supplier && det.supplier.name === sup.name, 'detail includes client and supplier')
  r = await uploadFile(`/api/shipments/${s1.body.id}/documents`, clerkA, { name: 'INV-001.pdf', bytes: PDF, doc_type: 'commercial_invoice' })
  const doc = await j(r)
  H.check(r.status === 201 && doc.doc_type === 'commercial_invoice' && !('storage_key' in doc), 'invoice uploaded; storage path not exposed')
  const files = fs.readdirSync(path.join(tmp, '7'))
  H.check(files.length === 1 && /^[a-f0-9]{32}\.pdf$/.test(files[0]), 'stored under the company folder with a random name')
  det = await j(await call('GET', `/api/shipments/${s1.body.id}`, clerkA))
  H.check(det.checklist.commercial_invoice === true, 'checklist: invoice now on file')
  H.check(det.shipment.current_status === 'documents_received' && det.events.some(x => x.event_type === 'documents_received'), 'first invoice moves a new file to "documents received"')
  await uploadFile(`/api/shipments/${s1.body.id}/documents`, clerkA, { name: 'INV-002.pdf', bytes: PDF, doc_type: 'commercial_invoice' })
  det = await j(await call('GET', `/api/shipments/${s1.body.id}`, clerkA))
  H.check(det.events.filter(x => x.event_type === 'documents_received').length === 1, 'second invoice does not add another timeline entry')
  await call('POST', `/api/shipments/${s2.body.id}/events`, clerkA, { event_type: 'customs_processing' })
  await uploadFile(`/api/shipments/${s2.body.id}/documents`, clerkA, { name: 'late.pdf', bytes: PDF, doc_type: 'commercial_invoice' })
  H.check((await j(await call('GET', `/api/shipments/${s2.body.id}`, clerkA))).shipment.current_status === 'customs_processing', 'a late invoice never moves the status backwards')
  r = await fetch(`${srv.base}/api/shipments/${s1.body.id}/documents/${doc.id}/download`, { headers: H.auth(clerkA) })
  const got = Buffer.from(await r.arrayBuffer())
  H.check(r.status === 200 && got.equals(PDF) && /attachment; filename="INV-001.pdf"/.test(r.headers.get('content-disposition')) && r.headers.get('x-content-type-options') === 'nosniff', 'download returns the same bytes as an attachment')
  r = await fetch(`${srv.base}/api/shipments/${s1.body.id}/documents/${doc.id}/download?disposition=inline`, { headers: H.auth(clerkA) })
  H.check(r.status === 200 && /^inline;/.test(r.headers.get('content-disposition')) && /sandbox/.test(r.headers.get('content-security-policy') || ''), 'inline fetch (used by the app) is sandboxed by CSP')
  H.check((await fetch(`${srv.base}/api/shipments/${s1.body.id}/documents/${doc.id}/download`, { headers: H.auth(ownerB) })).status === 404, "company B cannot download company A's document")
  H.check((await fetch(`${srv.base}/api/shipments/${s2.body.id}/documents/${doc.id}/download`, { headers: H.auth(clerkA) })).status === 404, 'document id must belong to the shipment in the URL')
  H.check((await uploadFile(`/api/shipments/${s1.body.id}/documents`, ownerB, { name: 'x.pdf', bytes: PDF, doc_type: 'other' })).status === 404, "company B cannot upload to company A's shipment")
  H.check((await uploadFile(`/api/shipments/${s1.body.id}/documents`, clerkA, { name: 'evil.pdf', bytes: Buffer.from('<script>alert(1)</script>'), doc_type: 'other' })).status === 400, 'file whose content is not a PDF is rejected')
  H.check((await uploadFile(`/api/shipments/${s1.body.id}/documents`, clerkA, { name: 'run.exe', bytes: Buffer.from('MZ....'), doc_type: 'other' })).status === 400, '.exe rejected')
  H.check((await uploadFile(`/api/shipments/${s1.body.id}/documents`, clerkA, { name: 'big.pdf', bytes: Buffer.concat([PDF, Buffer.alloc(16 * 1024 * 1024)]), doc_type: 'other' })).status === 413, 'file over 15 MB → 413')
  H.check(fs.readdirSync(path.join(tmp, '7')).length === 3, 'rejected uploads leave no files behind')
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
  H.check((await uploadFile(`/api/shipments/${s1.body.id}/documents`, clerkA, { name: 'scan.PNG', bytes: png, doc_type: 'weird_type' })).status === 201, 'PNG scan accepted')
  H.check(repo._tables.docs.find(d => d.filename === 'scan.PNG').doc_type === 'other', 'unknown document type stored as "other"')

  // ── Public tracking ──────────────────────────────────────────────────────
  H.section('Public tracking')
  const link = await j(await call('POST', `/api/shipments/${s1.body.id}/tracking-link`, clerkA, { days: 30 }))
  const pub = await j(await fetch(`${srv.base}/api/track/${link.token}`))
  H.check(pub.reference === 'SIFB202611001' && pub.transport_document && pub.transport_document.label === 'Bill of Lading' && pub.transport_document.number === 'MAEU123456789', 'tracking shows reference and Bill of Lading number')
  const txt = JSON.stringify(pub)
  H.check(!txt.includes('2000123456') && !txt.includes('Shenzhen') && !txt.includes('263771112222') && !txt.includes('INV-001'), 'tracking never shows TIN, supplier, phone or document names')

  // ── Bill of Entry link ───────────────────────────────────────────────────
  H.section('Bill of Entry link')
  const result = { importer: acme.name, totals: { total_cif_usd: 12000, total_customs_duty_usd: 1800, total_vat_usd: 2154, total_duty_payable_usd: 3954, total_duty_payable_zwg: 53379 },
    compliance_alerts: ['Line 2 needs an import licence', null], ready_to_register: false,
    line_items: [{ line_no: 1, description: 'Spanners', hs_code: '8204.11.00', regulatory_flags: { licence_required: false, cbca_required: false } },
                 { line_no: 2, description: 'Pesticide', hs_code: '3808.91.00', import_licence_required: true, review_required: true },
                 { line_no: 3, description: 'Canned fish', hs_code: '1604.14.00', regulatory_flags: { cbca_required: true } }] }
  const boeA = repo._addBoe({ company_id: 7, user_id: 1002, importer: acme.name, total_duty: 1800, total_vat: 2154, total_payable: 3954, result_json: JSON.stringify(result) })
  const boeA2 = repo._addBoe({ company_id: 7, user_id: 1002, importer: acme.name, total_duty: 10, total_vat: 5, total_payable: 15, result_json: 'not json {' })
  const boeB = repo._addBoe({ company_id: 9, user_id: 2001, importer: 'B', total_payable: 1, result_json: '{}' })
  let cands = (await j(await call('GET', `/api/shipments/${s3.body.id}/boe-candidates`, clerkA))).boes
  H.check(cands.some(b => b.boe_id === boeA.id) && !cands.some(b => b.boe_id === boeB.id), "candidates list this company's unlinked BOEs only")
  H.check((await call('POST', `/api/shipments/${s3.body.id}/boes`, clerkA, { boe_id: boeB.id })).status === 404, "cannot link company B's BOE")
  H.check((await call('POST', `/api/shipments/${s3.body.id}/boes`, ownerB, { boe_id: boeA.id })).status === 404, "company B cannot link to company A's shipment")
  r = await call('POST', `/api/shipments/${s3.body.id}/boes`, clerkA, { boe_id: boeA.id })
  let sum = await j(r)
  H.check(r.status === 201 && sum.totals.total_payable_usd === 3954 && sum.totals.customs_duty_usd === 1800 && sum.totals.total_payable_zwg === 53379, 'link returns the saved BOE totals (not recalculated)')
  H.check(sum.licence_lines.length === 1 && sum.licence_lines[0].line_no === 2 && sum.cbca_lines.length === 1 && sum.cbca_lines[0].line_no === 3 && sum.review_lines.length === 1, 'licence, CBCA and review lines picked out')
  H.check(sum.compliance_alerts.length === 1 && sum.ready_to_register === false, 'compliance alerts kept (null entries dropped)')
  det = await j(await call('GET', `/api/shipments/${s3.body.id}`, clerkA))
  H.check(det.shipment.boe_id === boeA.id && det.boes.length === 1, 'shipment file shows the linked BOE')
  H.check(det.shipment.current_status === 'boe_prepared' && det.events.some(x => x.event_type === 'boe_prepared' && x.label === 'Bill of Entry prepared'), 'timeline: "Bill of Entry prepared"')
  H.check(det.checklist.boe === true && det.checklist.permits === false, 'checklist: BOE done, permit/licence still missing')
  await call('POST', `/api/shipments/${s3.body.id}/boes`, clerkA, { boe_id: boeA.id })
  det = await j(await call('GET', `/api/shipments/${s3.body.id}`, clerkA))
  H.check(det.events.filter(x => x.event_type === 'boe_prepared').length === 1, 'linking the same BOE twice adds no second timeline entry')
  H.check((await call('POST', `/api/shipments/${s1.body.id}/boes`, clerkA, { boe_id: boeA.id })).status === 409, 'a BOE linked to one file cannot be linked to another')
  const tl = await j(await call('POST', `/api/shipments/${s3.body.id}/tracking-link`, clerkA, {}))
  const tpub = JSON.stringify(await j(await fetch(`${srv.base}/api/track/${tl.token}`)))
  H.check(/Bill of Entry prepared/.test(tpub) && !/3954|Pesticide|licence/i.test(tpub), 'client tracking shows "Bill of Entry prepared" but no duties or line details')
  await uploadFile(`/api/shipments/${s3.body.id}/documents`, clerkA, { name: 'licence.pdf', bytes: PDF, doc_type: 'permit_licence' })
  H.check((await j(await call('GET', `/api/shipments/${s3.body.id}`, clerkA))).checklist.permits === true, 'uploading a permit/licence ticks the checklist')
  // A corrected BOE: newest becomes the file's BOE; bad JSON never breaks the page.
  await call('POST', `/api/shipments/${s3.body.id}/boes`, clerkA, { boe_id: boeA2.id })
  det = await j(await call('GET', `/api/shipments/${s3.body.id}`, clerkA))
  H.check(det.shipment.boe_id === boeA2.id && det.boes.length === 2 && det.boes[0].line_count === 0 && det.boes[0].totals.total_payable_usd === 15, 'second BOE becomes the latest; unreadable result shown with saved totals only')
  H.check((await call('DELETE', `/api/shipments/${s3.body.id}/boes/${boeA2.id}`, ownerB)).status === 404, "company B cannot unlink")
  H.check((await call('DELETE', `/api/shipments/${s3.body.id}/boes/${boeA2.id}`, clerkA)).status === 200, 'unlink')
  det = await j(await call('GET', `/api/shipments/${s3.body.id}`, clerkA))
  H.check(det.shipment.boe_id === boeA.id && det.boes.length === 1, 'after unlink the previous BOE is the latest again')
  // Status never moves backwards when a BOE is linked to a file that is already further along.
  await call('POST', `/api/shipments/${s2.body.id}/events`, clerkA, { event_type: 'customs_cleared' })
  const boeA3 = repo._addBoe({ company_id: 7, user_id: 1002, total_payable: 1, result_json: '{}' })
  await call('POST', `/api/shipments/${s2.body.id}/boes`, clerkA, { boe_id: boeA3.id })
  det = await j(await call('GET', `/api/shipments/${s2.body.id}`, clerkA))
  H.check(det.shipment.current_status === 'customs_cleared' && det.events.some(x => x.event_type === 'boe_prepared'), 'late BOE recorded in the timeline without moving a cleared file backwards')

  // ── Archive ──────────────────────────────────────────────────────────────
  H.section('Archive')
  H.check((await call('POST', `/api/clients/${acme.id}/archive`, clerkA, {})).status === 403, 'clerk cannot archive a client (owner only)')
  H.check((await call('POST', `/api/clients/${acme.id}/archive`, ownerB, {})).status === 404, "company B cannot archive company A's client")
  H.check((await call('POST', `/api/clients/${acme.id}/archive`, ownerA, {})).status === 200, 'owner archives a client')
  H.check(!(await j(await call('GET', '/api/clients', clerkA))).clients.some(c => c.id === acme.id), 'archived client hidden from the active list')
  H.check((await j(await call('GET', '/api/clients?archived=1', clerkA))).clients.some(c => c.id === acme.id), '…and listed under archived')
  H.check((await j(await call('GET', `/api/shipments/${s1.body.id}`, clerkA))).shipment.client_id === acme.id, 'archiving keeps existing shipment files linked')

  await srv.close()
  fs.rmSync(tmp, { recursive: true, force: true })
  process.exitCode = H.summary('Clients + shipment files') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
