'use strict'
/**
 * ASYCUDA taxation-line codes (Duty_tax_code) used by both ASYCUDA XML generators.
 *
 * Seeded with the codes seen on real Zimbabwe ASYCUDA declarations: 101 customs duty,
 * 102 VAT, 103 surtax. The other codes were not available when this was written (14 Dec 2026) —
 * they stay blank until a super admin enters them (Admin → ASYCUDA tax codes). A tax whose code is
 * blank is NOT written to the XML; the BOE page warns so it is added when capturing the entry.
 *
 * Stored as one row ('asycuda_tax_codes') in the site_content table (migration 0007). The public
 * site-content view only merges its own sections, so this row is never public.
 *
 * GET /api/process/asycuda-tax-codes          any signed-in user (the BOE page builds its own XML)
 * GET /api/admin/asycuda-tax-codes            super_admin
 * PUT /api/admin/asycuda-tax-codes            super_admin — { duty, vat, surtax, excise, vehicle_surcharge, presumptive_tax }
 */
const express = require('express')

const SECTION = 'asycuda_tax_codes'
const DEFAULT_TAX_CODES = Object.freeze({
  duty: '101', vat: '102', surtax: '103',
  excise: '', vehicle_surcharge: '', presumptive_tax: '',
})
const LABELS = {
  duty: 'Customs duty', vat: 'VAT', surtax: 'Surtax', excise: 'Excise duty',
  vehicle_surcharge: 'Vehicle surcharge', presumptive_tax: 'Presumptive tax',
}
const REQUIRED = ['duty', 'vat']
const CODE_RE = /^[A-Za-z0-9]{1,8}$/

class TaxCodeError extends Error { constructor(msg) { super(msg); this.status = 400 } }

/** Validates a full or partial update; returns the cleaned codes merged onto `current`. */
function cleanCodes(body, current = DEFAULT_TAX_CODES) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new TaxCodeError('Send an object of tax codes')
  const out = { ...current }
  for (const [k, v] of Object.entries(body)) {
    if (!(k in DEFAULT_TAX_CODES)) throw new TaxCodeError(`Unknown tax: ${k}`)
    const s = v == null ? '' : String(v).trim().toUpperCase()
    if (s && !CODE_RE.test(s)) throw new TaxCodeError(`${LABELS[k]}: code must be 1–8 letters or digits`)
    if (!s && REQUIRED.includes(k)) throw new TaxCodeError(`${LABELS[k]}: code is required`)
    out[k] = s
  }
  const used = Object.entries(out).filter(([, v]) => v)
  const dup = used.find(([k, v]) => used.some(([k2, v2]) => k2 !== k && v2 === v))
  if (dup) throw new TaxCodeError(`Code ${dup[1]} is used for more than one tax`)
  return out
}

function createTaxCodeService({ db, ttlMs = 60000 }) {
  let cache = null, cachedAt = 0
  const isMissing = e => e && (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146)
  async function get() {
    if (cache && Date.now() - cachedAt < ttlMs) return cache
    let stored = {}, meta = null
    try {
      const [rows] = await db.query('SELECT content, updated_by, updated_at FROM site_content WHERE section = ?', [SECTION])
      if (rows[0]) {
        stored = typeof rows[0].content === 'string' ? JSON.parse(rows[0].content) : (rows[0].content || {})
        meta = { updated_by: rows[0].updated_by, updated_at: rows[0].updated_at }
      }
    } catch (e) { if (!isMissing(e)) throw e }
    let codes
    try { codes = cleanCodes(stored) } catch { codes = { ...DEFAULT_TAX_CODES } }
    cache = { codes, labels: LABELS, defaults: DEFAULT_TAX_CODES, meta }
    cachedAt = Date.now()
    return cache
  }
  async function save(body, { userId }) {
    const codes = cleanCodes(body, (await get()).codes)
    await db.query(`INSERT INTO site_content (section, content, updated_by) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE content = VALUES(content), updated_by = VALUES(updated_by)`, [SECTION, JSON.stringify(codes), userId || null])
    cache = null
    return (await get())
  }
  return { get, save }
}

function createTaxCodeRouters({ db, verify, requireRole, log = console }) {
  const svc = createTaxCodeService({ db })
  const wrap = fn => async (req, res) => {
    try { await fn(req, res) } catch (e) {
      const status = e.status || 500
      if (status >= 500) log.error('[asycuda-tax-codes]', e.message)
      res.status(status).json({ error: status >= 500 ? 'Internal error' : e.message })
    }
  }
  const userRouter = express.Router()
  userRouter.get('/', verify, wrap(async (req, res) => res.json((await svc.get()).codes)))
  const adminRouter = express.Router()
  const admin = [verify, requireRole('super_admin')]
  adminRouter.get('/', ...admin, wrap(async (req, res) => res.json(await svc.get())))
  adminRouter.put('/', ...admin, wrap(async (req, res) => {
    const out = await svc.save(req.body, { userId: req.user.id })
    log.info && log.info(`[asycuda-tax-codes] updated by user ${req.user.id}`)
    res.json(out)
  }))
  return { userRouter, adminRouter, service: svc }
}

module.exports = { DEFAULT_TAX_CODES, LABELS, cleanCodes, createTaxCodeService, createTaxCodeRouters, TaxCodeError }
