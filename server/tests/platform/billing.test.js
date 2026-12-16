'use strict'
/**
 * Agency billing tests (in-memory repo): cents arithmetic, tax only on taxable lines at
 * the owner's rate, BOE disbursements copied as saved, draft → issue numbering,
 * payments, voiding, per-currency balances, and tenant isolation.
 * Run: node tests/platform/billing.test.js   (from server/)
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
const { computeTotals } = require(H.R('logistics', 'billingService.js'))

let clock = new Date('2026-11-26T09:00:00Z')
const now = () => new Date(clock)

;(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lunarae-bill-'))
  const repo = createMemoryRepo()
  const outbox = []; let failMail = false
  const platform = createPlatform({ repo, verify: H.verify, requireRole: require(H.R('middleware', 'requireRole.js')), now,
    http: { post: async () => ({ status: 200 }) }, log: { error() {}, warn() {} }, docStore: createDocStore({ dir: tmp }),
    mailer: { sendMail: async m => { if (failMail) throw new Error('smtp down'); outbox.push(m); return { messageId: 'x' } } } })
  const app = express(); app.use(express.json()); app.use('/api', platform.apiRouter)
  const srv = await H.listen(app)
  const owner = { id: 701, role: 'company_owner', company_id: 7 }, clerk = { id: 702, role: 'clerk', company_id: 7 }, ownerB = { id: 901, role: 'company_owner', company_id: 9 }
  const go = async (m, u, user, body) => { const r = await fetch(srv.base + '/api' + u, { method: m, headers: { 'Content-Type': 'application/json', ...H.auth(user) }, body: body ? JSON.stringify(body) : undefined }); let b = null; try { b = await r.json() } catch {} return { s: r.status, b } }

  // ── Arithmetic ───────────────────────────────────────────────────────────
  H.section('Arithmetic (cents)')
  let t = computeTotals([{ kind: 'fee', description: 'a', quantity: 3, unit_amount: '0.10' }, { kind: 'fee', description: 'b', unit_amount: 0.2 }], null)
  H.check(t.subtotal_fees === 0.5 && t.total === 0.5, '3 × 0.10 + 0.20 = 0.50 exactly (no float drift)')
  t = computeTotals([{ kind: 'fee', description: 'Agency fee', unit_amount: 150, taxable: true }, { kind: 'disbursement', description: 'Duty', unit_amount: '1,234.56', taxable: false }], 15.5)
  H.check(t.tax_amount === 23.25 && t.subtotal_disbursements === 1234.56 && t.total === 1407.81, 'tax only on the taxable fee (150 × 15.5% = 23.25); "1,234.56" parsed')
  t = computeTotals([{ kind: 'fee', description: 'x', unit_amount: 100, taxable: true }], null)
  H.check(t.tax_amount === 0, 'no tax rate set → no tax added')
  const bad = (lines, re) => { try { computeTotals(lines, null); return false } catch (e) { return re.test(e.message) } }
  H.check(bad([{ kind: 'fee', description: 'x', unit_amount: -5 }], /negative/), 'negative amount rejected')
  H.check(bad([{ kind: 'fee', description: '', unit_amount: 5 }], /description/), 'description required')
  H.check(bad([{ kind: 'fee', description: 'x', quantity: 0, unit_amount: 5 }], /quantity/), 'zero quantity rejected')
  H.check(bad([{ kind: 'fee', description: 'x', unit_amount: 'abc' }], /numbers/), 'non-numeric amount rejected')

  // ── Settings ─────────────────────────────────────────────────────────────
  H.section('Settings and fee items')
  let r = await go('GET', '/billing/settings', clerk)
  H.check(r.b.invoice_prefix === 'INV' && r.b.tax_rate === null && r.b.payment_terms_days === 7, 'defaults: prefix INV, no tax rate, 7-day terms')
  H.check((await go('PUT', '/billing/settings', clerk, { tax_rate: 15 })).s === 403, 'only the owner changes billing settings')
  H.check((await go('PUT', '/billing/settings', owner, { tax_rate: 150 })).s === 400, 'tax rate above 100 rejected')
  H.check((await go('PUT', '/billing/settings', owner, { invoice_prefix: 'bad prefix!' })).s === 400, 'invalid prefix rejected')
  r = await go('PUT', '/billing/settings', owner, { invoice_prefix: 'acm', tax_rate: '15.5', payment_terms_days: 14, business_name: 'Acme Clearing', bank_details: 'CBZ 0123' })
  H.check(r.b.invoice_prefix === 'ACM' && r.b.tax_rate === 15.5 && r.b.payment_terms_days === 14, 'owner sets prefix ACM, tax 15.5%, 14-day terms')
  const fee = (await go('POST', '/billing/fee-items', owner, { name: 'Agency fee', default_amount: 150 })).b
  H.check(fee.id && fee.taxable === 1 && fee.default_amount === 150, 'fee item saved (taxable by default)')
  H.check((await go('POST', '/billing/fee-items', clerk, { name: 'x' })).s === 403, 'only the owner edits the fee list')

  // ── Draft from a shipment with a BOE ─────────────────────────────────────
  H.section('Draft invoice from the shipment BOE')
  const client = (await go('POST', '/clients', clerk, { name: 'Acme Hardware', tin: '2000111222' })).b
  const clientB = (await go('POST', '/clients', ownerB, { name: 'B client' })).b
  const ship = (await go('POST', '/shipments', clerk, { port_code: 'BB', client_id: client.id })).b
  const boe = repo._addBoe({ company_id: 7, user_id: 702, total_duty: 1800, total_vat: 2154.5, total_payable: 4100.75,
    result_json: JSON.stringify({ totals: { total_customs_duty_usd: 1800, total_vat_usd: 2154.5, total_duty_payable_usd: 4100.75 } }) })
  await go('POST', `/shipments/${ship.id}/boes`, clerk, { boe_id: boe.id })
  r = await go('GET', `/billing/boe-lines?shipment_id=${ship.id}`, clerk)
  const bl = r.b.lines
  H.check(bl.length === 3 && bl[0].unit_amount === 1800 && bl[1].unit_amount === 2154.5 && bl[2].unit_amount === 146.25 && bl.every(l => l.kind === 'disbursement' && !l.taxable),
    'BOE gives duty 1800, VAT 2154.50 and other levies 146.25 as untaxed disbursements (as saved)')
  H.check((await go('GET', `/billing/boe-lines?shipment_id=${ship.id}`, ownerB)).s === 404, "company B cannot read company A's BOE lines")
  H.check((await go('POST', '/billing/invoices', clerk, { client_id: clientB.id })).s === 400, "cannot invoice another company's client")
  r = await go('POST', '/billing/invoices', clerk, { client_id: client.id, shipment_id: ship.id,
    lines: [{ kind: 'fee', description: 'Agency fee', unit_amount: 150, taxable: true }, ...bl] })
  const inv = r.b
  H.check(r.s === 201 && inv.status === 'draft' && inv.number === null, 'draft created without a number')
  H.check(inv.subtotal_fees === 150 && inv.subtotal_disbursements === 4100.75 && inv.tax_amount === 23.25 && inv.total === 4274 && inv.balance === 4274, 'totals: 150 + 4100.75 + 23.25 tax = 4274.00')
  H.check((await go('GET', `/billing/invoices/${inv.id}`, ownerB)).s === 404, "company B cannot open company A's invoice")
  r = await go('PUT', `/billing/invoices/${inv.id}`, clerk, { lines: [{ kind: 'fee', description: 'Agency fee', unit_amount: 200, taxable: true }, ...bl], notes: 'Thanks' })
  H.check(r.b.total === 4331.75 && r.b.notes === 'Thanks', 'draft edited; totals recomputed on the server (200 + 31 tax + 4100.75)')

  // ── Issue ────────────────────────────────────────────────────────────────
  H.section('Issue and numbering')
  const empty = (await go('POST', '/billing/invoices', clerk, { client_id: client.id })).b
  H.check((await go('POST', `/billing/invoices/${empty.id}/issue`, clerk)).s === 400, 'an empty invoice cannot be issued')
  r = await go('POST', `/billing/invoices/${inv.id}/issue`, clerk, {})
  H.check(r.b.status === 'issued' && r.b.number === 'ACM-0001' && r.b.issue_date === '2026-11-26' && r.b.due_date === '2026-12-10', 'issued as ACM-0001, due in 14 days')
  H.check((await go('PUT', `/billing/invoices/${inv.id}`, clerk, { notes: 'x' })).s === 409, 'an issued invoice cannot be edited')
  H.check((await go('DELETE', `/billing/invoices/${inv.id}`, clerk)).s === 409, 'an issued invoice cannot be deleted')
  H.check((await go('POST', `/billing/invoices/${inv.id}/issue`, clerk)).s === 409, 'cannot issue twice')
  const inv2 = (await go('POST', '/billing/invoices', clerk, { client_id: client.id, currency: 'zwg', lines: [{ kind: 'fee', description: 'Docs', unit_amount: 500 }] })).b
  H.check(inv2.currency === 'ZWG', 'ZWG invoice')
  r = await go('POST', `/billing/invoices/${inv2.id}/issue`, clerk, { issue_date: '2026-11-01', due_date: '2026-11-15' })
  H.check(r.b.number === 'ACM-0002' && r.b.overdue === true, 'next number ACM-0002; past due date shows as overdue')
  H.check((await go('POST', `/billing/invoices/${empty.id}/issue`, clerk, { issue_date: '2026-11-10', due_date: '2026-11-01' })).s === 400, 'due date before issue date rejected')
  const invB = (await go('POST', '/billing/invoices', ownerB, { client_id: clientB.id, lines: [{ kind: 'fee', description: 'x', unit_amount: 1 }] })).b
  H.check((await go('POST', `/billing/invoices/${invB.id}/issue`, ownerB)).b.number === 'INV-0001', "company B numbers independently (its own prefix and counter)")
  H.check((await go('DELETE', `/billing/invoices/${empty.id}`, clerk)).b.deleted === true, 'a draft can be deleted')

  // ── Payments ─────────────────────────────────────────────────────────────
  H.section('Payments')
  H.check((await go('POST', `/billing/invoices/${inv.id}/payments`, clerk, { amount: 5000, method: 'cash' })).s === 400, 'payment above the balance rejected')
  H.check((await go('POST', `/billing/invoices/${inv.id}/payments`, clerk, { amount: 10, method: 'bitcoin' })).s === 400, 'unknown payment method rejected')
  H.check((await go('POST', `/billing/invoices/${inv.id}/payments`, ownerB, { amount: 10, method: 'cash' })).s === 404, "company B cannot record payments on company A's invoice")
  r = await go('POST', `/billing/invoices/${inv.id}/payments`, clerk, { amount: '1000.10', method: 'ecocash', reference: 'MP12345' })
  H.check(r.b.status === 'part_paid' && r.b.amount_paid === 1000.1 && r.b.balance === 3331.65 && r.b.payments.length === 1, 'part payment: balance 3331.65')
  H.check((await go('POST', `/billing/invoices/${inv.id}/void`, owner, { reason: 'x' })).s === 409, 'an invoice with payments cannot be voided')
  r = await go('POST', `/billing/invoices/${inv.id}/payments`, clerk, { amount: 3331.65, method: 'bank_transfer', paid_on: '2026-11-26' })
  H.check(r.b.status === 'paid' && r.b.balance === 0, 'second payment clears it: paid')
  H.check((await go('POST', `/billing/invoices/${inv.id}/payments`, clerk, { amount: 1, method: 'cash' })).s === 409, 'no payments on a paid invoice')
  H.check((await go('POST', `/billing/invoices/${empty.id}/payments`, clerk, { amount: 1, method: 'cash' })).s === 404, 'deleted draft is gone')

  // ── Void and balances ────────────────────────────────────────────────────
  H.section('Void and client balance')
  H.check((await go('POST', `/billing/invoices/${inv2.id}/void`, clerk, { reason: 'Wrong client' })).s === 403, 'only the owner voids')
  H.check((await go('POST', `/billing/invoices/${inv2.id}/void`, owner, {})).s === 400, 'void needs a reason')
  const inv3 = (await go('POST', '/billing/invoices', clerk, { client_id: client.id, lines: [{ kind: 'fee', description: 'Storage', unit_amount: 80, taxable: true }] })).b
  await go('POST', `/billing/invoices/${inv3.id}/issue`, clerk)
  r = await go('GET', `/billing/clients/${client.id}/balance`, clerk)
  H.check(r.b.by_currency.USD.outstanding === 92.4 && r.b.by_currency.ZWG.outstanding === 500 && r.b.by_currency.ZWG.overdue === 500, 'balances kept per currency (USD 92.40, ZWG 500 overdue) — never added together')
  r = await go('POST', `/billing/invoices/${inv2.id}/void`, owner, { reason: 'Wrong client' })
  H.check(r.b.status === 'void' && r.b.void_reason === 'Wrong client' && r.b.number === 'ACM-0002', 'voided invoice keeps its number (no gaps)')
  H.check(!(await go('GET', `/billing/clients/${client.id}/balance`, clerk)).b.by_currency.ZWG, 'void invoice no longer counts as owed')
  r = await go('GET', `/billing/invoices?shipment_id=${ship.id}`, clerk)
  H.check(r.b.invoices.length === 1 && r.b.invoices[0].shipment_reference === ship.reference && r.b.invoices[0].client_name === 'Acme Hardware', 'list by shipment file, with client and reference')
  H.check(!(await go('GET', '/billing/invoices', ownerB)).b.invoices.some(i => i.company_id === 7), "company B's list has none of company A's invoices")
  // ── Email ──────────────────────────────────────────────────────────────
  H.section('Email invoice')
  H.check((await go('POST', `/billing/invoices/${inv3.id}/email`, clerk, {})).s === 400, 'client without an email: asks for an address')
  H.check((await go('POST', `/billing/invoices/${inv3.id}/email`, clerk, { to: 'not-an-email' })).s === 400, 'invalid address rejected')
  H.check((await go('POST', `/billing/invoices/${inv3.id}/email`, clerk, { to: 'a@b.com\r\nBcc: x@y.com' })).s === 400, 'header-injection attempt rejected')
  H.check((await go('POST', `/billing/invoices/${inv2.id}/email`, clerk, { to: 'x@y.com' })).s === 409, 'a void invoice cannot be emailed')
  const draftE = (await go('POST', '/billing/invoices', clerk, { client_id: client.id, lines: [{ kind: 'fee', description: 'x', unit_amount: 1 }] })).b
  H.check((await go('POST', `/billing/invoices/${draftE.id}/email`, clerk, { to: 'x@y.com' })).s === 409, 'a draft cannot be emailed')
  H.check((await go('POST', `/billing/invoices/${inv3.id}/email`, ownerB, { to: 'x@y.com' })).s === 404, "company B cannot email company A's invoice")
  await go('PUT', `/clients/${client.id}`, clerk, { email: 'Accounts@AcmeHW.example' })
  await go('PUT', '/billing/settings', owner, { email: 'billing@acme.example' })
  await go('PUT', `/billing/invoices/${inv3.id}`, clerk, {})   // no-op on issued (409) — ignore
  r = await go('POST', `/billing/invoices/${inv3.id}/email`, clerk, { message: 'Hi <b>Rudo</b>, please see attached.' })
  const m = outbox[outbox.length - 1]
  H.check(r.s === 200 && r.b.status === 'sent' && r.b.to === 'accounts@acmehw.example' && m.to === 'accounts@acmehw.example', "sent to the client's email on file")
  H.check(m.replyTo === 'billing@acme.example', "replies go to the agent's billing email")
  H.check(/ACM-0003/.test(m.subject) && !/[\r\n]/.test(m.subject), 'subject has the invoice number, no line breaks')
  H.check(m.html.includes('Hi &lt;b&gt;Rudo&lt;/b&gt;') && !m.html.includes('<b>Rudo</b>'), 'message is HTML-escaped (no injected markup)')
  H.check(/Balance due/.test(m.html) && /92\.40/.test(m.html) && /Acme Clearing/.test(m.html) && /CBZ 0123/.test(m.html), 'email shows balance, agent name and bank details')
  H.check(/Balance due USD 92\.40/.test(m.text), 'plain-text version included')
  const log = (await go('GET', `/billing/invoices/${inv3.id}/emails`, clerk)).b.emails
  H.check(log.length === 1 && log[0].to === 'accounts@acmehw.example' && log[0].status === 'sent', 'send is logged on the invoice')
  failMail = true
  H.check((await go('POST', `/billing/invoices/${inv3.id}/email`, clerk, {})).s === 502, 'SMTP failure reported clearly (502), nothing logged as sent')
  failMail = false
  H.check((await go('GET', `/billing/invoices/${inv3.id}/emails`, clerk)).b.emails.length === 1, 'failed send not logged')

  // Draft uses the current rate; issued invoice keeps its rate.
  await go('PUT', '/billing/settings', owner, { tax_rate: '' })
  H.check((await go('GET', `/billing/invoices/${inv.id}`, clerk)).b.tax_rate === 15.5, 'changing the rate later does not change issued invoices')

  await srv.close(); fs.rmSync(tmp, { recursive: true, force: true })
  process.exitCode = H.summary('Agency billing') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
