'use strict'
/**
 * Agency billing against a REAL MariaDB/MySQL TEST database (migrations 0001–0011):
 * DECIMAL/DATE handling, concurrent invoice numbering, concurrent payments never
 * exceeding the balance, and company scoping.
 *   LUNARAE_TEST_DB_PORT=3307 LUNARAE_TEST_DB_NAME=lunarae_platform_test node tests/platform/billingSql.integration.test.js
 */
const crypto = require('crypto')
const name = process.env.LUNARAE_TEST_DB_NAME || ''
if (!/test/i.test(name)) { console.log('SKIPPED: set LUNARAE_TEST_DB_NAME (must contain "test") to run against a test database'); process.exit(0) }
const path = require('path')
const mysql = require(path.join(__dirname, '..', '..', 'node_modules', 'mysql2', 'promise'))
const { createSqlRepo } = require('../../platform/sqlRepo')
const { createBillingService } = require('../../logistics/billingService')

let passed = 0, failed = 0
const check = (c, m) => { if (c) { passed++; console.log('  ✓ ' + m) } else { failed++; console.log('  ✗ ' + m) } }

;(async () => {
  const db = mysql.createPool({ host: process.env.LUNARAE_TEST_DB_HOST || '127.0.0.1', port: Number(process.env.LUNARAE_TEST_DB_PORT || 3306),
    user: process.env.LUNARAE_TEST_DB_USER || 'root', password: process.env.LUNARAE_TEST_DB_PASS || '', database: name, timezone: '+00:00', connectionLimit: 10 })
  const [[{ d }]] = await db.query('SELECT DATABASE() AS d'); if (!/test/i.test(d)) throw new Error('refusing: not a test database')
  const A = 900000 + Math.floor(Math.random() * 50000), B = A + 1
  const repo = createSqlRepo(db)
  const billing = createBillingService({ repo, now: () => new Date('2026-11-26T09:00:00Z') })
  try {
    console.log('\n── Agency billing (SQL) ──')
    const c = await repo.createClient({ company_id: A, name: 'SQL Client' })
    const cb = await repo.createClient({ company_id: B, name: 'Other' })
    const st = await billing.saveSettings(A, { invoice_prefix: 'SQL', tax_rate: '15.5', payment_terms_days: 30 })
    check(st.tax_rate === 15.5 && st.payment_terms_days === 30 && st.invoice_prefix === 'SQL', 'settings stored; DECIMAL rate returned as a number')
    const fee = await billing.saveFeeItem(A, { name: 'Agency fee', default_amount: '150.00' })
    check(fee.default_amount === 150 && fee.taxable === 1, 'fee item: DECIMAL default returned as number')
    const draft = await billing.createDraft(A, { client_id: c.id, lines: [{ kind: 'fee', description: 'Agency fee', unit_amount: 150, taxable: true }, { kind: 'disbursement', description: 'Duty', unit_amount: '1234.56' }] })
    check(draft.total === 1407.81 && draft.tax_amount === 23.25 && typeof draft.total === 'number' && draft.lines.length === 2 && draft.lines[1].unit_amount === 1234.56, 'draft totals exact; DECIMALs returned as numbers')
    const ed = await billing.updateDraft(A, draft.id, { notes: 'n' })
    check(ed.total === 1407.81 && ed.lines.length === 2, 'editing the header re-reads stored lines (DECIMAL strings) without drift')
    // concurrent issue of 10 drafts → unique, gap-free numbers
    const drafts = await Promise.all(Array.from({ length: 10 }, () => billing.createDraft(A, { client_id: c.id, lines: [{ kind: 'fee', description: 'x', unit_amount: 10 }] })))
    const issued = await Promise.all(drafts.map(dr => billing.issue(A, dr.id)))
    const nums = issued.map(i => i.number).sort()
    check(new Set(nums).size === 10 && nums[0] === 'SQL-0001' && nums[9] === 'SQL-0010', `10 concurrent issues → SQL-0001…SQL-0010, no repeats (${nums[0]}…${nums[9]})`)
    check(issued[0].issue_date === '2026-11-26' && issued[0].due_date === '2026-12-26', 'DATE columns returned as YYYY-MM-DD (no time-zone shift)')
    // concurrent payments: 8 × 3.00 against a 10.00 balance → only 3 succeed
    const target = issued[0]
    const results = await Promise.all(Array.from({ length: 8 }, () => billing.recordPayment(A, target.id, { amount: 3, method: 'cash' }).then(() => 'ok', e => e.status)))
    const after = await billing.get(A, target.id)
    check(results.filter(x => x === 'ok').length === 3 && after.amount_paid === 9 && after.balance === 1 && after.payments.length === 3 && after.status === 'part_paid',
      `8 simultaneous 3.00 payments on 10.00: 3 accepted, never overpaid (paid ${after.amount_paid})`)
    await billing.recordPayment(A, target.id, { amount: 1, method: 'ecocash' })
    check((await billing.get(A, target.id)).status === 'paid', 'final 1.00 → paid')
    let err = null; try { await billing.get(B, target.id) } catch (e) { err = e }
    check(err && err.status === 404, "company B cannot read company A's invoice")
    err = null; try { await billing.createDraft(A, { client_id: cb.id }) } catch (e) { err = e }
    check(err && err.status === 400, "cannot invoice another company's client")
    const bal = await billing.clientBalance(A, c.id)
    check(bal.by_currency.USD && bal.by_currency.USD.outstanding === 90 && bal.open_invoices === 9, 'client balance: 9 open × 10.00 = USD 90.00')
    check(await repo.deleteAgencyInvoice(A, target.id) === false, 'repo refuses to delete an issued invoice')
  } catch (e) { check(false, 'error: ' + e.message) }
  finally {
    for (const t of ['agency_payments', 'agency_invoice_lines', 'agency_invoices', 'agency_invoice_counters', 'billing_fee_items', 'billing_settings', 'clients'])
      await db.query(`DELETE FROM ${t} WHERE company_id IN (?, ?)`, [A, B]).catch(e => console.log('cleanup', t, e.message))
    await db.end()
  }
  console.log(`\nBilling SQL integration: ${passed} passed, ${failed} failed`)
  process.exitCode = failed ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
