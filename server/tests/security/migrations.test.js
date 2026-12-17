'use strict'
/**
 * Migration runner: plan / safety gates / up / idempotency / verify / down,
 * against an in-memory emulation of the 2026-11-21 production schema
 * (names only). Never touches a real database.
 * Run: node tests/security/migrations.test.js   (from server/)
 */
const H = require('./_harness')
const fs = require('fs')
const os = require('os')
const path = require('path')
const runner = require(H.R('migrations', 'runner.js'))

// ── In-memory MySQL-ish schema emulator (DDL + information_schema only) ──────
function makeSchemaDb(snapshot) {
  const tables = new Map()
  for (const [t, v] of Object.entries(snapshot.tables)) tables.set(t, { columns: new Set(v.columns), indexes: new Set(v.indexes), rows: [] })
  const db = {
    tables, log: [],
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim()
      db.log.push(s)
      if (/^SELECT DATABASE\(\) AS dbname/.test(s)) return [[{ dbname: 'lunarae_test' }], []]
      if (/information_schema\.TABLES/.test(s)) return [[{ n: tables.has(params[0]) ? 1 : 0 }], []]
      if (/information_schema\.COLUMNS/.test(s)) return [[{ n: tables.get(params[0])?.columns.has(params[1]) ? 1 : 0 }], []]
      if (/information_schema\.STATISTICS/.test(s)) return [[{ n: tables.get(params[0])?.indexes.has(params[1]) ? 1 : 0 }], []]
      let m
      if ((m = s.match(/^CREATE TABLE (IF NOT EXISTS )?`?(\w+)`? \((.*)\)/))) {
        if (tables.has(m[2])) { if (m[1]) return [{}, []]; throw new Error(`Table '${m[2]}' already exists`) }
        const body = m[3]
        const cols = [...body.matchAll(/(?:^|, )(\w+) [A-Z]/g)].map(x => x[1]).filter(c => !['INDEX', 'UNIQUE', 'KEY', 'PRIMARY'].includes(c))
        const idx = [...body.matchAll(/(?:INDEX|KEY) (\w+) \(/g)].map(x => x[1])
        tables.set(m[2], { columns: new Set(cols), indexes: new Set(['PRIMARY', ...idx]), rows: [] }); return [{}, []]
      }
      if ((m = s.match(/^ALTER TABLE `(\w+)` ADD COLUMN `(\w+)`/))) {
        const t = tables.get(m[1]); if (!t) throw new Error(`no table ${m[1]}`); if (t.columns.has(m[2])) throw new Error(`Duplicate column ${m[2]}`)
        t.columns.add(m[2]); return [{}, []]
      }
      if ((m = s.match(/^ALTER TABLE `(\w+)` ADD (?:INDEX|UNIQUE KEY|KEY) `(\w+)`/))) { tables.get(m[1]).indexes.add(m[2]); return [{}, []] }
      if ((m = s.match(/^ALTER TABLE `(\w+)` DROP COLUMN `(\w+)`/))) { tables.get(m[1]).columns.delete(m[2]); return [{}, []] }
      if ((m = s.match(/^ALTER TABLE `(\w+)` DROP INDEX `(\w+)`/))) { tables.get(m[1]).indexes.delete(m[2]); return [{}, []] }
      if ((m = s.match(/^DROP TABLE IF EXISTS `(\w+)`/))) { tables.delete(m[1]); return [{}, []] }
      if (/^INSERT INTO schema_migrations/.test(s)) {
        tables.get('schema_migrations').rows.push({ id: params[0], name: params[1], checksum: params[2], created_objects: params[3], applied_at: new Date() }); return [{}, []]
      }
      if (/^SELECT id, name, checksum, created_objects, applied_at FROM schema_migrations/.test(s)) return [[...tables.get('schema_migrations').rows].sort((a, b) => a.id.localeCompare(b.id)), []]
      if (/^DELETE FROM schema_migrations WHERE id = \?/.test(s)) { const t = tables.get('schema_migrations'); t.rows = t.rows.filter(r => r.id !== params[0]); return [{}, []] }
      throw new Error('emulator: unsupported SQL: ' + s.slice(0, 90))
    },
  }
  return db
}

;(async () => {
  const snap = JSON.parse(fs.readFileSync(H.R('tests', 'fixtures', 'prod_schema_2026-11-21.json'), 'utf8'))
  const db = makeSchemaDb(snap)
  const migs = runner.loadMigrations()
  const backup = path.join(os.tmpdir(), `lunarae-backup-${process.pid}.sql`)
  fs.writeFileSync(backup, '-- pretend backup\n')
  const safe = { apply: true, backup, confirmDb: 'lunarae_test' }

  H.section('Loading')
  H.check(migs.map(m => m.id).join(',') === '0001,0002,0003,0004,0005,0006,0007,0008,0009,0010,0011,0012,0013,0014,0015,0016,0017,0018', `ordered migrations: ${migs.map(m => m.id).join(',')}`)
  H.check(migs.every(m => /^[0-9a-f]{16}$/.test(m.checksum)), 'every migration has a checksum')

  H.section('Plan (read-only) reflects the production gaps')
  const before = JSON.stringify([...db.tables.keys()].sort())
  const p = await runner.plan(db, migs)
  const all = p.flatMap(x => x.actions).join('\n')
  for (const needle of ['subscription_plans', 'usage_tracking', 'payment_events', 'tariff_codes', 'customs_rules', 'si_library',
                        'classification_reviews` ADD COLUMN `company_id', 'payments` ADD COLUMN `paynow_reference', 'invoices` ADD COLUMN `billing_cycle',
                        'subscriptions` ADD COLUMN `expires_at', 'supplier_layout_profiles` ADD COLUMN `company_id'])
    H.check(all.includes(needle), `plan includes: ${needle}`)
  H.check(!/classification_review_events|classification_feedback/.test(p.find(x => x.id === '0002').actions.join(' ')), '0002 plans nothing (both tables already exist in production)')
  H.check(JSON.stringify([...db.tables.keys()].sort()) === before && !db.tables.has('schema_migrations'), 'plan changed nothing (no tables created, no ledger)')

  H.section('Write safety gates')
  const refused = async o => { try { await runner.up(db, o, migs); return false } catch (e) { return /Refusing to write/.test(e.message) } }
  H.check(await refused({ ...safe, apply: false }), 'without --apply → refused')
  H.check(await refused({ ...safe, backup: path.join(os.tmpdir(), 'does-not-exist.sql') }), 'without an existing backup file → refused')
  H.check(await refused({ ...safe, confirmDb: 'lumoraco_lunaraeai' }), 'MIGRATE_CONFIRM_DB naming a different database → refused')
  H.check(!db.tables.has('schema_migrations'), 'refusals wrote nothing')

  H.section('up: applies, verifies, records the ledger')
  const done = await runner.up(db, safe, migs)
  H.check(done.length === 18, `18 migrations applied (${done.map(d => d.id).join(',')})`)
  const m6 = require(H.R('migrations', '0006_whatsapp_logistics.js'))
  H.check(m6.TABLE_NAMES.length === 16 && m6.TABLE_NAMES.every(t => db.tables.has(t)), `0006 created all ${m6.TABLE_NAMES.length} WhatsApp/logistics/integration tables`)
  H.check(m6.TABLE_NAMES.every(t => db.tables.get(t).columns.has('company_id') || t === 'whatsapp_webhook_events'), 'every 0006 table is tenant-owned (company_id)')
  for (const t of ['subscription_plans', 'usage_tracking', 'payment_events', 'tariff_codes', 'customs_rules', 'si_library', 'schema_migrations'])
    H.check(db.tables.has(t), `table ${t} now exists`)
  H.check(db.tables.get('classification_reviews').columns.has('company_id') && db.tables.get('classification_reviews').indexes.has('idx_cr_company'), 'classification_reviews.company_id + index added')
  H.check(['plan_id', 'starts_at', 'expires_at', 'payment_reference'].every(c => db.tables.get('subscriptions').columns.has(c)), 'subscriptions columns added')
  H.check(db.tables.get('schema_migrations').rows.length === 18, 'ledger has 18 rows')
  H.check(['hs_precedents', 'hs_precedent_batches'].every(t => db.tables.has(t)), '0012 created the learning-engine precedent tables')
  H.check(db.tables.has('welcome_outreach'), '0013 created the welcome_outreach table')
  H.check(['campaign_sends', 'email_optouts'].every(t => db.tables.has(t)), '0014 created campaign_sends + email_optouts')
  H.check(db.tables.has('terms_acceptances'), '0015 created terms_acceptances')
  H.check(db.tables.has('supplier_web_profiles') && db.tables.get('supplier_web_profiles').columns.has('company_id'), '0016 created supplier_web_profiles (tenant-owned)')
  H.check(['platform_settings', 'platform_settings_history'].every(t => db.tables.has(t)), '0017 created platform_settings + history')
  H.check(['duty_assessments', 'duty_assessment_reminders', 'duty_tracker_prefs'].every(t => db.tables.has(t)) && db.tables.get('duty_assessments').columns.has('company_id'), '0018 created the duty tracker tables (tenant-owned)')
  H.check(['billing_settings', 'billing_fee_items', 'agency_invoice_counters', 'agency_invoices', 'agency_invoice_lines', 'agency_payments'].every(t => db.tables.has(t)), '0011 created the agency billing tables')
  H.check(['vehicles', 'drivers', 'transport_partners', 'trips', 'trip_events'].every(t => db.tables.has(t)) && db.tables.get('companies').columns.has('company_type') && db.tables.get('companies').indexes.has('uk_companies_partner_code'), '0010 created fleet/trip tables and companies.company_type + partner_code')
  H.check(db.tables.get('boes').columns.has('shipment_id') && db.tables.get('boes').indexes.has('idx_boes_shipment'), '0009 added boes.shipment_id + index')
  H.check(['clients', 'suppliers', 'entry_ports', 'shipment_ref_counters'].every(t => db.tables.has(t)) && db.tables.get('clients').columns.has('company_id'), '0008 created clients, suppliers, entry_ports, shipment_ref_counters')
  H.check(['client_id', 'port_code', 'transport_doc_number'].every(c => db.tables.get('shipments').columns.has(c)) && db.tables.get('shipment_documents').columns.has('storage_key'), '0008 added the shipment-file columns')
  H.check(db.tables.has('site_content') && db.tables.get('site_content').columns.has('content'), '0007 created site_content')
  H.check(!db.log.some(s => /tariff_versions|UPDATE tariff_rules|historical/i.test(s)), 'no statement touches historical tariff rates')
  H.check(!db.log.some(s => /^(DROP|DELETE FROM (?!schema_migrations)|TRUNCATE)/i.test(s)), 'no destructive statement during up')

  H.section('Idempotency')
  const n = db.log.length
  const again = await runner.up(db, safe, migs)
  H.check(again.length === 0, 'second up applies nothing')
  // The ledger's own CREATE TABLE IF NOT EXISTS is an intentional no-op on re-run.
  H.check(!db.log.slice(n).some(s => /^(CREATE|ALTER|DROP)/.test(s) && !/^CREATE TABLE IF NOT EXISTS schema_migrations/.test(s)), 'second up issues no schema-changing DDL')
  for (const m of migs) H.check((await m.verify(runner.makeCtx(db))).length === 0, `${m.id} verify() passes`)

  H.section('down: reverts only what the migration created')
  const r18 = await runner.down(db, '0018', safe, migs)
  H.check(r18.reverted.length === 3 && !db.tables.has('duty_assessments') && db.tables.has('platform_settings'), '0018 down dropped only its 3 tables')
  const r17 = await runner.down(db, '0017', safe, migs)
  H.check(r17.reverted.length === 2 && !db.tables.has('platform_settings') && !db.tables.has('platform_settings_history') && db.tables.has('supplier_web_profiles'), '0017 down dropped only its 2 tables')
  const r16 = await runner.down(db, '0016', safe, migs)
  H.check(r16.reverted.length === 1 && !db.tables.has('supplier_web_profiles') && db.tables.has('suppliers'), '0016 down dropped only supplier_web_profiles')
  const r15 = await runner.down(db, '0015', safe, migs)
  H.check(r15.reverted.length === 1 && !db.tables.has('terms_acceptances') && db.tables.has('users'), '0015 down dropped only terms_acceptances')
  const r14 = await runner.down(db, '0014', safe, migs)
  H.check(r14.reverted.length === 2 && !db.tables.has('campaign_sends') && !db.tables.has('email_optouts') && db.tables.has('welcome_outreach'), '0014 down dropped only its 2 tables')
  const r13 = await runner.down(db, '0013', safe, migs)
  H.check(r13.reverted.length === 1 && !db.tables.has('welcome_outreach'), '0013 down dropped only welcome_outreach')
  const r12 = await runner.down(db, '0012', safe, migs)
  H.check(r12.reverted.length === 2 && !db.tables.has('hs_precedents') && !db.tables.has('hs_precedent_batches'), '0012 down dropped only its 2 tables')
  const r11 = await runner.down(db, '0011', safe, migs)
  H.check(r11.reverted.length === 6 && !db.tables.has('agency_invoices') && db.tables.has('invoices'), '0011 down dropped only its 6 tables (subscription invoices kept)')
  const r10 = await runner.down(db, '0010', safe, migs)
  H.check(!db.tables.has('trips') && !db.tables.get('companies').columns.has('company_type') && db.tables.get('companies').columns.has('company_name'), '0010 down dropped its tables and only its company columns')
  const r9 = await runner.down(db, '0009', safe, migs)
  H.check(r9.reverted.length === 2 && !db.tables.get('boes').columns.has('shipment_id') && db.tables.get('boes').columns.has('importer'), '0009 down removed only boes.shipment_id and its index')
  const r8 = await runner.down(db, '0008', safe, migs)
  H.check(!db.tables.has('clients') && db.tables.has('shipments') && !db.tables.get('shipments').columns.has('client_id') && db.tables.get('shipments').columns.has('reference'),
          '0008 down dropped its tables and only the columns it added to shipments')
  let refused7 = false; try { await runner.down(db, '0006', safe, migs) } catch (e) { refused7 = /most recently applied/.test(e.message) }
  H.check(refused7, '0006 cannot be reverted while 0007 is applied')
  const r7 = await runner.down(db, '0007', safe, migs)
  H.check(r7.reverted.length === 1 && !db.tables.has('site_content'), '0007 down dropped only site_content')
  const r6 = await runner.down(db, '0006', safe, migs)
  H.check(r6.reverted.length === 16 && !db.tables.has('shipments'), '0006 down dropped exactly the 16 tables it created')
  const r5 = await runner.down(db, '0005', safe, migs)
  H.check(!db.tables.get('supplier_layout_profiles').columns.has('company_id'), '0005 down removed the column it added')
  H.check(db.tables.has('supplier_layout_profiles') && db.tables.get('supplier_layout_profiles').columns.size > 0, 'pre-existing table supplier_layout_profiles kept')
  H.check(r5.reverted.every(o => o.type !== 'table'), '0005 created no tables, so dropped none')
  let refusedOld = false; try { await runner.down(db, '0001', safe, migs) } catch (e) { refusedOld = /most recently applied/.test(e.message) }
  H.check(refusedOld, 'cannot revert an older migration out of order')
  await runner.down(db, '0004', safe, migs)
  H.check(!db.tables.has('usage_tracking') && !db.tables.has('subscription_plans'), '0004 down dropped only the tables it created')
  H.check(db.tables.has('subscriptions') && !db.tables.get('subscriptions').columns.has('expires_at') && db.tables.get('subscriptions').columns.has('status'),
          'existing subscriptions table kept; only the added columns removed')
  H.check(db.tables.get('schema_migrations').rows.map(r => r.id).join(',') === '0001,0002,0003', 'ledger updated after down')

  H.section('Tamper detection')
  const tampered = migs.map(m => (m.id === '0001' ? { ...m, checksum: 'ffffffffffffffff' } : m))
  let tamperRefused = false; try { await runner.up(db, safe, tampered) } catch (e) { tamperRefused = /modified after being applied/.test(e.message) }
  H.check(tamperRefused, 'an applied migration whose file changed is refused')

  fs.unlinkSync(backup)
  process.exitCode = H.summary('Migrations') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
