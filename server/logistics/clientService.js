'use strict'
/**
 * Client (importer) and supplier registers, plus each company's ports of entry.
 * Every call takes company_id from the signed-in user; ids from the request are
 * always looked up within that company, so one company can never read or link
 * another company's records.
 */
const { PORT_CODE, mergePorts } = require('./entryPorts')

class ValidationError extends Error { constructor(m) { super(m); this.status = 400 } }
class NotFoundError extends Error { constructor(m) { super(m); this.status = 404 } }

const clean = (v, max) => (v == null || v === '' ? null : String(v).trim().slice(0, max) || null)
const WA_ID = /^\d{8,15}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function waOf(v) {
  if (v == null || v === '') return null
  const d = String(v).replace(/\D/g, '')
  if (!WA_ID.test(d)) throw new ValidationError('WhatsApp number must be in international format, e.g. 263771234567')
  return d
}
function emailOf(v) {
  const e = clean(v, 255)
  if (e && !EMAIL.test(e)) throw new ValidationError('email address is not valid')
  return e
}

const CLIENT_FIELDS = {
  name: v => clean(v, 255), tin: v => (clean(v, 32) || '').toUpperCase() || null, vat_number: v => clean(v, 32),
  contact_person: v => clean(v, 255), email: emailOf, phone: v => clean(v, 32), wa_id: waOf,
  address: v => clean(v, 500), notes: v => clean(v, 5000),
}
const SUPPLIER_FIELDS = {
  name: v => clean(v, 255), country: v => clean(v, 100), address: v => clean(v, 500),
  email: emailOf, phone: v => clean(v, 32), notes: v => clean(v, 5000),
}

function pick(input, fields, { partial }) {
  const out = {}
  for (const [k, fn] of Object.entries(fields)) {
    if (partial && !(k in input)) continue
    out[k] = fn(input[k])
  }
  if ((!partial || 'name' in input) && !out.name) throw new ValidationError('name is required')
  return out
}

function createClientService({ repo }) {
  const dupTin = e => {
    if (e && (e.code === 'ER_DUP_ENTRY' || e.errno === 1062)) { const x = new ValidationError('a client with this TIN already exists'); x.status = 409; throw x }
    throw e
  }
  return {
    // ── Clients ────────────────────────────────────────────────────────────
    async createClient(company_id, input, { userId } = {}) {
      const rec = pick(input || {}, CLIENT_FIELDS, { partial: false })
      return repo.createClient({ company_id, ...rec, created_by: userId || null }).catch(dupTin)
    },
    async updateClient(company_id, id, input) {
      await this.getClient(company_id, id)
      const patch = pick(input || {}, CLIENT_FIELDS, { partial: true })
      return repo.updateClient(company_id, Number(id), patch).catch(dupTin)
    },
    async getClient(company_id, id) {
      const c = await repo.getClient(company_id, Number(id))
      if (!c) throw new NotFoundError('Client not found')
      return c
    },
    listClients: (company_id, { q, archived } = {}) => repo.listClients(company_id, { q: clean(q, 100), archived: !!archived }),
    async archiveClient(company_id, id, archived = true) {
      await this.getClient(company_id, id)
      return repo.updateClient(company_id, Number(id), { archived_at: archived ? new Date() : null })
    },

    // ── Suppliers ──────────────────────────────────────────────────────────
    async createSupplier(company_id, input, { userId } = {}) {
      const rec = pick(input || {}, SUPPLIER_FIELDS, { partial: false })
      return repo.createSupplier({ company_id, ...rec, created_by: userId || null })
    },
    async updateSupplier(company_id, id, input) {
      await this.getSupplier(company_id, id)
      return repo.updateSupplier(company_id, Number(id), pick(input || {}, SUPPLIER_FIELDS, { partial: true }))
    },
    async getSupplier(company_id, id) {
      const s = await repo.getSupplier(company_id, Number(id))
      if (!s) throw new NotFoundError('Supplier not found')
      return s
    },
    listSuppliers: (company_id, { q, archived } = {}) => repo.listSuppliers(company_id, { q: clean(q, 100), archived: !!archived }),
    async archiveSupplier(company_id, id, archived = true) {
      await this.getSupplier(company_id, id)
      return repo.updateSupplier(company_id, Number(id), { archived_at: archived ? new Date() : null })
    },

    // ── Ports of entry ─────────────────────────────────────────────────────
    async listPorts(company_id) { return mergePorts(await repo.listEntryPorts(company_id)) },
    async savePort(company_id, input) {
      const code = String((input && input.code) || '').trim().toUpperCase()
      const name = clean(input && input.name, 100)
      if (!PORT_CODE.test(code)) throw new ValidationError('port code must be 2–4 capital letters, e.g. BB')
      if (!name) throw new ValidationError('port name is required')
      await repo.upsertEntryPort(company_id, { code, name, active: input.active === undefined ? 1 : (input.active ? 1 : 0) })
      return this.listPorts(company_id)
    },
    async findPort(company_id, code) {
      const c = String(code || '').trim().toUpperCase()
      return (await this.listPorts(company_id)).find(p => p.code === c && p.active) || null
    },
  }
}

module.exports = { createClientService, ValidationError, NotFoundError }
