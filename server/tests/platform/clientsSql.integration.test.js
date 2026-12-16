'use strict'
/**
 * Integration test of the 0008 additions in platform/sqlRepo.js (clients, suppliers,
 * ports, per-port reference counters, shipment-file columns, typed documents)
 * against a REAL MariaDB/MySQL TEST database with migrations 0001–0008 applied.
 *
 * Safety: runs only when LUNARAE_TEST_DB_NAME is set AND contains "test".
 *   LUNARAE_TEST_DB_PORT=3307 LUNARAE_TEST_DB_NAME=lunarae_platform_test node tests/platform/clientsSql.integration.test.js
 */
const crypto = require('crypto')
const name = process.env.LUNARAE_TEST_DB_NAME || ''
if (!/test/i.test(name)) { console.log('SKIPPED: set LUNARAE_TEST_DB_NAME (must contain "test") to run against a test database'); process.exit(0) }

const path = require('path')
const mysql = require(path.join(__dirname, '..', '..', 'node_modules', 'mysql2', 'promise'))
const { createSqlRepo } = require('../../platform/sqlRepo')
const { createShipmentService } = require('../../logistics/shipmentService')
const { createClientService } = require('../../logistics/clientService')
const { periodOf } = require('../../logistics/entryPorts')

let passed = 0, failed = 0
const check = (c, m) => { if (c) { passed++; console.log('  ✓ ' + m) } else { failed++; console.log('  ✗ ' + m) } }

;(async () => {
  const db = mysql.createPool({ host: process.env.LUNARAE_TEST_DB_HOST || '127.0.0.1', port: Number(process.env.LUNARAE_TEST_DB_PORT || 3306),
    user: process.env.LUNARAE_TEST_DB_USER || 'root', password: process.env.LUNARAE_TEST_DB_PASS || '', database: name, timezone: '+00:00', connectionLimit: 10 })
  const [[{ d }]] = await db.query('SELECT DATABASE() AS d'); if (!/test/i.test(d)) throw new Error('refusing: not a test database')
  const A = 800000 + Math.floor(Math.random() * 100000), B = A + 1
  const repo = createSqlRepo(db)
  const clients = createClientService({ repo })
  const shipments = createShipmentService({ repo, bus: null, clients })
  const period = periodOf(new Date())
  try {
    console.log('\n── Clients / suppliers (SQL) ──')
    const c = await clients.createClient(A, { name: 'Acme 100% Hardware_Ltd', tin: 'tin' + A, wa_id: '263771234567', email: 'a@acme.example' }, { userId: 1 })
    check(c.id && c.company_id === A && c.tin === ('TIN' + A), 'client inserted (TIN upper-cased)')
    let dup = null; try { await clients.createClient(A, { name: 'dup', tin: 'TIN' + A }) } catch (e) { dup = e }
    check(dup && dup.status === 409, 'duplicate TIN in the same company → 409 (unique key)')
    const cb = await clients.createClient(B, { name: 'Other co client', tin: 'TIN' + A })
    check(cb.company_id === B, 'same TIN allowed in another company')
    await clients.createClient(A, { name: 'Zeta Traders' })
    let list = await clients.listClients(A, { q: '100%' })
    check(list.length === 1 && list[0].id === c.id, "search treats % literally (no LIKE wildcard injection)")
    list = await clients.listClients(A, { q: '_' })
    check(list.length === 1 && list[0].id === c.id, 'search treats _ literally')
    check((await clients.listClients(A)).length === 2 && !(await clients.listClients(A)).some(x => x.company_id !== A), 'list is company-scoped')
    check((await repo.getClient(B, c.id)) === null, "company B cannot read company A's client by id")
    const up = await clients.updateClient(A, c.id, { contact_person: 'Rudo', phone: '+263 77 123 4567' })
    check(up.contact_person === 'Rudo' && up.name === c.name, 'partial update keeps other fields')
    const s = await clients.createSupplier(A, { name: 'Shenzhen Tools', country: 'China' })
    check(s.id && (await clients.listSuppliers(A, { q: 'china' })).length === 1, 'supplier insert + search by country')

    console.log('\n── Ports + reference counters (SQL) ──')
    await clients.savePort(A, { code: 'CH', name: 'Chirundu' })
    await clients.savePort(A, { code: 'CH', name: 'Chirundu Border' })
    const ports = await clients.listPorts(A)
    check(ports.find(p => p.code === 'CH').name === 'Chirundu Border' && ports.some(p => p.code === 'BB'), 'port upsert + defaults merged')
    check(!(await clients.listPorts(B)).some(p => p.code === 'CH'), 'ports are per company')
    const nums = await Promise.all(Array.from({ length: 25 }, () => repo.nextRefNumber(A, 'FB', period)))
    const sorted = [...nums].sort((x, y) => x - y)
    check(new Set(nums).size === 25 && sorted[0] === 1 && sorted[24] === 25, `25 concurrent requests get 1..25 with no repeats (got ${sorted.slice(0, 3).join(',')}…${sorted[24]})`)
    check((await repo.nextRefNumber(A, 'BB', period)) === 1, 'Beitbridge counter independent of Forbes')
    check((await repo.nextRefNumber(B, 'FB', period)) === 1, "company B's counter independent of company A")

    console.log('\n── Shipment file (SQL) ──')
    const sh = await shipments.create(A, { port_code: 'BB', client_id: c.id, supplier_id: s.id, transport_mode: 'sea', transport_doc_number: 'MAEU1',
                                           container_numbers: 'MSKU1234567', vessel_or_flight: 'MAERSK X', expected_arrival: '2026-12-10' }, { userId: 1 })
    check(sh.reference === `SIBB${period}002`, `reference from the DB counter: ${sh.reference}`)
    check(sh.client_id === c.id && sh.supplier_id === s.id && sh.port_code === 'BB' && sh.transport_doc_type === 'bill_of_lading', 'new columns stored')
    check(sh.customer_wa_id === '263771234567' && sh.customer_name === c.name, 'customer contact filled from client')
    const ed = await shipments.update(A, sh.id, { transport_mode: 'road', transport_doc_number: 'RM-1', expected_arrival: null })
    check(ed.transport_doc_type === 'road_manifest' && ed.transport_doc_number === 'RM-1' && ed.expected_arrival === null, 'update writes new columns')
    check((await shipments.list(A, { client_id: c.id })).length === 1, 'list filtered by client')
    let cross = null; try { await shipments.create(A, { client_id: cb.id }) } catch (e) { cross = e }
    check(cross && cross.status === 400, "linking company B's client is refused")

    console.log('\n── Documents (SQL) ──')
    const doc = await shipments.addDocument(A, sh.id, { doc_type: 'commercial_invoice', filename: 'inv.pdf', mime_type: 'application/pdf', size_bytes: 10,
                                                        storage_key: `${A}/${'a'.repeat(32)}.pdf`, sha256: 'b'.repeat(64) }, { userId: 1 })
    const docs = await repo.listShipmentDocuments(A, sh.id)
    check(docs.length === 1 && docs[0].doc_type === 'commercial_invoice' && docs[0].storage_key && docs[0].uploaded_by === 1, 'typed document row stored')
    check((await repo.getShipmentDocument(B, doc.id)) === null, "company B cannot read company A's document row")
    check((await repo.getShipment(A, sh.id)).current_status === 'documents_received', 'invoice moved the new file to documents_received')
    check(shipments.checklist(await repo.getShipment(A, sh.id), docs).commercial_invoice === true, 'checklist sees the invoice')
  } finally {
    // Remove only rows created by this run (both test company ids).
    for (const t of ['shipment_events', 'shipment_documents', 'shipments', 'clients', 'suppliers', 'entry_ports', 'shipment_ref_counters']) {
      await db.query(`DELETE FROM ${t} WHERE company_id IN (?, ?)`, [A, B]).catch(e => console.log('cleanup', t, e.message))
    }
    await db.end()
  }
  console.log(`\nClients SQL integration: ${passed} passed, ${failed} failed`)
  process.exitCode = failed ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
