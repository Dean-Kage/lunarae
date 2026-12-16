'use strict'
/**
 * Agency billing: invoices from a clearing agent to its clients.
 *
 *  - Lines are either `fee` (the agent's own charges) or `disbursement` (money paid
 *    on the client's behalf, e.g. duty/VAT from the BOE — copied as saved, never recalculated).
 *  - Tax on lines: only lines marked taxable, at the company's rate (NULL rate = no tax).
 *    No statutory rule is assumed; the owner sets the rate.
 *  - All arithmetic is in integer cents. Totals are always recomputed on the server.
 *  - Drafts are editable and unnumbered. Issuing assigns the next number (atomic counter,
 *    no gaps) and locks the invoice. Corrections: void (with a reason) and re-issue.
 *  - Payments only on issued invoices, never more than the balance.
 */
class BillingError extends Error { constructor(m, status = 400) { super(m); this.status = status } }
const NotFound = m => new BillingError(m, 404)

const CURRENCIES = ['USD', 'ZWG', 'ZAR']
const METHODS = ['cash', 'bank_transfer', 'ecocash', 'card', 'other']
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

const clean = (v, max) => (v == null || v === '' ? null : String(v).trim().slice(0, max) || null)
const cents = v => {
  const n = typeof v === 'number' ? v : Number(String(v == null ? '' : v).replace(/,/g, ''))
  if (!isFinite(n)) throw new BillingError('amounts must be numbers')
  return Math.round(n * 100)
}
const money = c => Math.round(c) / 100
const dateOnly = (v, f) => {
  if (v == null || v === '') return null
  const s = String(v).slice(0, 10)
  if (!DATE_ONLY.test(s) || isNaN(new Date(`${s}T00:00:00Z`))) throw new BillingError(`${f} must be a date (YYYY-MM-DD)`)
  return s
}
const isoDay = d => new Date(d).toISOString().slice(0, 10)
const addDays = (day, n) => isoDay(new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86400000))

/** Compute line and invoice totals (cents in, money out). */
function computeTotals(lines, taxRate) {
  const rate = taxRate == null || taxRate === '' ? null : Number(taxRate)
  let fees = 0, disb = 0, tax = 0
  const out = lines.map((l, i) => {
    const qty = Number(l.quantity == null || l.quantity === '' ? 1 : l.quantity)
    if (!isFinite(qty) || qty <= 0 || qty > 100000) throw new BillingError(`line ${i + 1}: quantity must be more than 0`)
    const unit = cents(l.unit_amount)
    if (unit < 0) throw new BillingError(`line ${i + 1}: amount cannot be negative`)
    const total = Math.round(qty * unit)
    const taxable = !!(l.taxable === true || l.taxable === 1 || l.taxable === '1' || l.taxable === 'true')
    const lineTax = taxable && rate ? Math.round(total * rate / 100) : 0
    if (l.kind === 'disbursement') disb += total; else fees += total
    tax += lineTax
    return { kind: l.kind === 'disbursement' ? 'disbursement' : 'fee', description: clean(l.description, 500), quantity: Math.round(qty * 1000) / 1000,
      unit_amount: money(unit), taxable: taxable ? 1 : 0, line_total: money(total), tax_amount: money(lineTax), source: clean(l.source, 40), sort: i }
  })
  out.forEach((l, i) => { if (!l.description) throw new BillingError(`line ${i + 1}: description is required`) })
  return { lines: out, subtotal_fees: money(fees), subtotal_disbursements: money(disb), tax_amount: money(tax), total: money(fees + disb + tax) }
}

/* MySQL returns DECIMAL as strings and DATE as Date objects: normalise for the API. */
const toNum = v => (v == null || v === '' ? null : Number(v))
const toDay = v => (v == null || v === '' ? null : typeof v === 'string' ? v.slice(0, 10) : isoDay(v))
const normInvoice = i => i && { ...i, subtotal_fees: toNum(i.subtotal_fees), subtotal_disbursements: toNum(i.subtotal_disbursements), tax_amount: toNum(i.tax_amount),
  total: toNum(i.total), amount_paid: toNum(i.amount_paid), tax_rate: toNum(i.tax_rate), issue_date: toDay(i.issue_date), due_date: toDay(i.due_date) }
const normLine = l => ({ ...l, quantity: toNum(l.quantity), unit_amount: toNum(l.unit_amount), line_total: toNum(l.line_total), tax_amount: toNum(l.tax_amount), taxable: Number(l.taxable) ? 1 : 0 })
const normPayment = p => ({ ...p, amount: toNum(p.amount), paid_on: toDay(p.paid_on) })
const normFee = f => f && { ...f, default_amount: toNum(f.default_amount), taxable: Number(f.taxable) ? 1 : 0, active: Number(f.active) ? 1 : 0 }

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
const EMAILS_PER_HOUR = 30   // per company — stops a mistake (or misuse) from flooding inboxes

function createBillingService({ repo, boeLink = null, mailer = null, now = () => new Date() }) {
  const today = () => isoDay(now())
  const sentLog = new Map()   // company_id -> [timestamps] (in-memory hourly cap)

  async function settings(cid) {
    const s = await repo.getBillingSettings(cid)
    const out = { company_id: cid, invoice_prefix: 'INV', default_currency: 'USD', tax_label: 'VAT', tax_rate: null, payment_terms_days: 7,
      business_name: null, address: null, phone: null, email: null, tin: null, vat_number: null, bank_details: null, footer_note: null, ...(s || {}) }
    return { ...out, tax_rate: toNum(out.tax_rate), payment_terms_days: Number(out.payment_terms_days) }
  }
  async function ownInvoice(cid, id) {
    const inv = await repo.getAgencyInvoice(cid, Number(id))
    if (!inv) throw NotFound('Invoice not found')
    return normInvoice(inv)
  }
  async function full(cid, inv) {
    const [lines, payments, client, shipment] = await Promise.all([
      repo.listAgencyInvoiceLines(cid, inv.id).then(ls => ls.map(normLine)), repo.listAgencyPayments(cid, inv.id).then(ps => ps.map(normPayment)),
      repo.getClient(cid, inv.client_id), inv.shipment_id ? repo.getShipment(cid, inv.shipment_id) : null,
    ])
    const balance = money(cents(inv.total) - cents(inv.amount_paid))
    const overdue = ['issued', 'part_paid'].includes(inv.status) && inv.due_date && inv.due_date < today()
    return { ...inv, balance, overdue: !!overdue, lines, payments,
      client: client ? { id: client.id, name: client.name, tin: client.tin, vat_number: client.vat_number, address: client.address, email: client.email } : null,
      shipment: shipment ? { id: shipment.id, reference: shipment.reference, transport_doc_number: shipment.transport_doc_number } : null }
  }
  async function validateHeader(cid, input, current) {
    const client_id = input.client_id != null ? Number(input.client_id) : current && current.client_id
    if (!client_id) throw new BillingError('choose the client to invoice')
    if (!(await repo.getClient(cid, client_id))) throw new BillingError('client not found in your company')
    let shipment_id = 'shipment_id' in input ? (input.shipment_id ? Number(input.shipment_id) : null) : current ? current.shipment_id : null
    if (shipment_id && !(await repo.getShipment(cid, shipment_id))) throw new BillingError('shipment file not found in your company')
    const currency = String(input.currency || (current && current.currency) || (await settings(cid)).default_currency).toUpperCase()
    if (!CURRENCIES.includes(currency)) throw new BillingError(`currency must be one of ${CURRENCIES.join(', ')}`)
    return { client_id, shipment_id, currency, notes: 'notes' in input ? clean(input.notes, 2000) : current ? current.notes : null }
  }

  return {
    CURRENCIES, METHODS, computeTotals,

    // ── Settings & fee items ───────────────────────────────────────────────
    settings,
    async saveSettings(cid, input) {
      input = input || {}
      const patch = {}
      if ('invoice_prefix' in input) {
        const p = String(input.invoice_prefix || '').trim().toUpperCase()
        if (!/^[A-Z0-9-]{1,10}$/.test(p)) throw new BillingError('invoice prefix: up to 10 letters, digits or -')
        patch.invoice_prefix = p
      }
      if ('default_currency' in input) { const c = String(input.default_currency).toUpperCase(); if (!CURRENCIES.includes(c)) throw new BillingError('unknown currency'); patch.default_currency = c }
      if ('tax_label' in input) patch.tax_label = clean(input.tax_label, 20) || 'VAT'
      if ('tax_rate' in input) {
        if (input.tax_rate === '' || input.tax_rate == null) patch.tax_rate = null
        else { const r = Number(input.tax_rate); if (!isFinite(r) || r < 0 || r > 100) throw new BillingError('tax rate must be between 0 and 100'); patch.tax_rate = Math.round(r * 100) / 100 }
      }
      if ('payment_terms_days' in input) { const d = Number(input.payment_terms_days); if (!Number.isInteger(d) || d < 0 || d > 365) throw new BillingError('payment terms: 0–365 days'); patch.payment_terms_days = d }
      for (const [k, max] of [['business_name', 255], ['address', 500], ['phone', 40], ['email', 255], ['tin', 32], ['vat_number', 32], ['bank_details', 1000], ['footer_note', 1000]])
        if (k in input) patch[k] = clean(input[k], max)
      await repo.upsertBillingSettings(cid, patch)
      return settings(cid)
    },
    listFeeItems: async cid => (await repo.listFeeItems(cid)).map(normFee),
    async saveFeeItem(cid, input, id) {
      input = input || {}
      const rec = {}
      if (!id || 'name' in input) { rec.name = clean(input.name, 255); if (!rec.name) throw new BillingError('fee name is required') }
      if ('default_amount' in input) rec.default_amount = input.default_amount === '' || input.default_amount == null ? null : money(cents(input.default_amount))
      if ('taxable' in input) rec.taxable = input.taxable ? 1 : 0
      if ('active' in input) rec.active = input.active ? 1 : 0
      if (id) { if (!(await repo.getFeeItem(cid, Number(id)))) throw NotFound('Fee item not found'); return normFee(await repo.updateFeeItem(cid, Number(id), rec)) }
      return normFee(await repo.createFeeItem({ company_id: cid, taxable: 1, active: 1, ...rec }))
    },

    // ── Disbursement lines from the shipment's BOE (as saved) ──────────────
    async boeLines(cid, shipment_id) {
      if (!boeLink) return []
      const s = await repo.getShipment(cid, Number(shipment_id))
      if (!s) throw NotFound('Shipment file not found')
      const [latest] = await boeLink.forShipment(cid, s.id)
      if (!latest) return []
      const t = latest.totals, tag = `BOE #${latest.boe_id}`, src = `boe:${latest.boe_id}`
      const lines = []
      if (t.customs_duty_usd) lines.push({ kind: 'disbursement', description: `Customs duty paid on your behalf (${tag})`, quantity: 1, unit_amount: t.customs_duty_usd, taxable: false, source: src })
      if (t.vat_usd) lines.push({ kind: 'disbursement', description: `Import VAT paid on your behalf (${tag})`, quantity: 1, unit_amount: t.vat_usd, taxable: false, source: src })
      const other = t.total_payable_usd != null ? money(cents(t.total_payable_usd) - cents(t.customs_duty_usd || 0) - cents(t.vat_usd || 0)) : 0
      if (other > 0) lines.push({ kind: 'disbursement', description: `Other duties and levies paid on your behalf (${tag})`, quantity: 1, unit_amount: other, taxable: false, source: src })
      return lines
    },

    // ── Invoices ───────────────────────────────────────────────────────────
    async list(cid, filter = {}) {
      const rows = await repo.listAgencyInvoices(cid, { client_id: filter.client_id ? Number(filter.client_id) : null, shipment_id: filter.shipment_id ? Number(filter.shipment_id) : null })
      const t = today()
      return rows.map(normInvoice).map(r => ({ ...r, balance: money(cents(r.total) - cents(r.amount_paid)),
        overdue: ['issued', 'part_paid'].includes(r.status) && !!r.due_date && r.due_date < t }))
    },
    async get(cid, id) { return full(cid, await ownInvoice(cid, id)) },
    async createDraft(cid, input, { userId } = {}) {
      input = input || {}
      const head = await validateHeader(cid, input, null)
      const st = await settings(cid)
      const calc = computeTotals(Array.isArray(input.lines) ? input.lines : [], st.tax_rate)
      const inv = await repo.createAgencyInvoice({ company_id: cid, status: 'draft', ...head, tax_label: st.tax_label, tax_rate: st.tax_rate,
        subtotal_fees: calc.subtotal_fees, subtotal_disbursements: calc.subtotal_disbursements, tax_amount: calc.tax_amount, total: calc.total, created_by: userId || null })
      await repo.replaceAgencyInvoiceLines(cid, inv.id, calc.lines)
      return this.get(cid, inv.id)
    },
    async updateDraft(cid, id, input) {
      const inv = await ownInvoice(cid, id)
      if (inv.status !== 'draft') throw new BillingError('only draft invoices can be edited — void and re-issue instead', 409)
      input = input || {}
      const head = await validateHeader(cid, input, inv)
      const st = await settings(cid)   // a draft always uses the current rate until it is issued
      const lines = Array.isArray(input.lines) ? input.lines : await repo.listAgencyInvoiceLines(cid, inv.id)
      const calc = computeTotals(lines, st.tax_rate)
      await repo.updateAgencyInvoice(cid, inv.id, { ...head, tax_label: st.tax_label, tax_rate: st.tax_rate,
        subtotal_fees: calc.subtotal_fees, subtotal_disbursements: calc.subtotal_disbursements, tax_amount: calc.tax_amount, total: calc.total })
      await repo.replaceAgencyInvoiceLines(cid, inv.id, calc.lines)
      return this.get(cid, inv.id)
    },
    async deleteDraft(cid, id) {
      const inv = await ownInvoice(cid, id)
      if (inv.status !== 'draft') throw new BillingError('issued invoices cannot be deleted — void them instead', 409)
      await repo.deleteAgencyInvoice(cid, inv.id)
      return { deleted: true }
    },
    async issue(cid, id, input = {}, { userId } = {}) {
      const inv = await ownInvoice(cid, id)
      if (inv.status !== 'draft') throw new BillingError('this invoice is already issued', 409)
      const lines = await repo.listAgencyInvoiceLines(cid, inv.id)
      if (!lines.length || cents(inv.total) <= 0) throw new BillingError('add at least one line with an amount before issuing')
      const st = await settings(cid)
      const issue_date = dateOnly(input.issue_date, 'issue date') || today()
      const due_date = dateOnly(input.due_date, 'due date') || addDays(issue_date, st.payment_terms_days)
      if (due_date < issue_date) throw new BillingError('due date cannot be before the issue date')
      const n = await repo.nextAgencyInvoiceNumber(cid)
      const number = `${st.invoice_prefix}-${String(n).padStart(4, '0')}`
      const ok = await repo.markAgencyInvoiceIssued(cid, inv.id, { number, issue_date, due_date, issued_by: userId || null, issued_at: now() })
      if (!ok) throw new BillingError('this invoice was issued by someone else just now', 409)
      return this.get(cid, inv.id)
    },
    async void(cid, id, { reason, userId } = {}) {
      const inv = await ownInvoice(cid, id)
      if (!['issued'].includes(inv.status)) throw new BillingError(inv.status === 'draft' ? 'delete the draft instead' : inv.status === 'void' ? 'already void' : 'an invoice with payments cannot be voided — record a refund/credit with your accountant first', 409)
      const r = clean(reason, 255); if (!r) throw new BillingError('give a reason for voiding')
      await repo.updateAgencyInvoice(cid, inv.id, { status: 'void', void_reason: r, voided_at: now() })
      return this.get(cid, inv.id)
    },
    async recordPayment(cid, id, input, { userId } = {}) {
      const inv = await ownInvoice(cid, id)
      if (!['issued', 'part_paid'].includes(inv.status)) throw new BillingError(inv.status === 'draft' ? 'issue the invoice before recording payments' : 'this invoice cannot take payments', 409)
      input = input || {}
      const amt = cents(input.amount)
      if (amt <= 0) throw new BillingError('payment amount must be more than 0')
      const balance = cents(inv.total) - cents(inv.amount_paid)
      if (amt > balance) throw new BillingError(`payment is more than the balance (${money(balance).toFixed(2)})`)
      const method = METHODS.includes(input.method) ? input.method : null
      if (!method) throw new BillingError(`payment method must be one of ${METHODS.join(', ')}`)
      const paid_on = dateOnly(input.paid_on, 'payment date') || today()
      const ok = await repo.addAgencyPayment(cid, inv.id, { amount: money(amt), method, reference: clean(input.reference, 100), paid_on, recorded_by: userId || null }, money(balance))
      if (!ok) throw new BillingError('the balance changed — reload and try again', 409)
      return this.get(cid, inv.id)
    },
    /**
     * Email an issued invoice to the client (default: the client's email on file).
     * Returns { status: 'sent' | 'not_configured' }. Throws on bad input or a failed send.
     */
    async emailInvoice(cid, id, input = {}, { userId } = {}) {
      if (!mailer) throw new BillingError('email is not available on this server', 503)
      const inv = await full(cid, await ownInvoice(cid, id))
      if (inv.status === 'draft') throw new BillingError('issue the invoice before emailing it', 409)
      if (inv.status === 'void') throw new BillingError('a void invoice cannot be emailed', 409)
      const to = String(input.to || (inv.client && inv.client.email) || '').trim().toLowerCase()
      if (!to) throw new BillingError("the client has no email address — add one to the client or type it in")
      if (!EMAIL.test(to) || to.length > 254) throw new BillingError('email address is not valid')
      const t = now().getTime(), recent = (sentLog.get(cid) || []).filter(x => t - x < 3600000)
      if (recent.length >= EMAILS_PER_HOUR) throw new BillingError('too many invoice emails this hour — try again later', 429)
      const st = await settings(cid)
      const { buildInvoiceEmail } = require('./invoiceEmail')
      const msg = buildInvoiceEmail({ inv, settings: st, message: clean(input.message, 2000) })
      const replyTo = st.email && EMAIL.test(st.email) ? st.email : undefined
      let info
      try { info = await mailer.sendMail({ to, subject: msg.subject, html: msg.html, text: msg.text, replyTo }) }
      catch (e) { throw new BillingError('the email could not be sent — check the address or try again later', 502) }
      recent.push(t); sentLog.set(cid, recent)
      const status = info && info.notConfigured ? 'not_configured' : 'sent'
      if (repo.audit) await repo.audit(cid, { actor_user_id: userId || null, action: 'billing.invoice_emailed', detail: { invoice_id: inv.id, number: inv.number, to, status } })
      return { status, to }
    },
    async emailLog(cid, id) {
      await ownInvoice(cid, id)
      if (!repo.listAudit) return []
      const rows = await repo.listAudit(cid)
      return rows.map(r => ({ ...r, detail: typeof r.detail === 'string' ? (() => { try { return JSON.parse(r.detail) } catch { return {} } })() : r.detail || {} }))
        .filter(r => r.action === 'billing.invoice_emailed' && Number(r.detail.invoice_id) === Number(id))
        .map(r => ({ to: r.detail.to, status: r.detail.status, at: r.created_at }))
    },

    /** Outstanding per client (issued + part paid), one total per currency — never mixed. */
    async clientBalance(cid, client_id) {
      const rows = await this.list(cid, { client_id })
      const open = rows.filter(r => ['issued', 'part_paid'].includes(r.status))
      const by = {}
      for (const r of open) {
        const b = by[r.currency] || (by[r.currency] = { outstanding: 0, overdue: 0, open_invoices: 0 })
        b.outstanding += cents(r.balance); if (r.overdue) b.overdue += cents(r.balance); b.open_invoices++
      }
      for (const b of Object.values(by)) { b.outstanding = money(b.outstanding); b.overdue = money(b.overdue) }
      return { by_currency: by, open_invoices: open.length }
    },
  }
}

module.exports = { createBillingService, computeTotals, BillingError, CURRENCIES, METHODS }
