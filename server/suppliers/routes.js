'use strict'
/**
 * Supplier "Look up online" API (migration 0016). Company members only; every query is scoped to the
 * signed-in user's company, and the supplier must belong to that company.
 *   GET  /api/suppliers/:id/web-profile                      latest lookup (not rejected), or null
 *   POST /api/suppliers/:id/web-lookup        { refresh }    run a lookup (re-uses one < 30 days old unless refresh)
 *   POST /api/suppliers/:id/web-profile/:pid/confirm         "Yes, this is my supplier" — fills EMPTY country/address
 *   POST /api/suppliers/:id/web-profile/:pid/reject          "Not my supplier"
 */
const express = require('express')
const L = require('./webLookup')

function createSupplierLookupRouter({ db, verify, limiter, env = process.env, fetchImpl, settings }) {
  // Admin → System Settings can turn lookups off and change the daily limit (falls back to env)
  const setting = async (key, fallback) => { if (!settings) return fallback; try { const v = await settings.get(key); return v === undefined ? fallback : v } catch { return fallback } }
  const router = express.Router()
  const company = (req, res, next) => (req.user && req.user.company_id != null ? next()
    : res.status(403).json({ error: 'Your account is not linked to a company' }))
  const guard = [verify, company]
  const pass = (req, res, next) => next()

  const fail = (res, e, where) => {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146)) {
      return res.status(503).json({ error: 'Online lookup is not installed on this server yet (database update 0016 needed).', code: 'NOT_INSTALLED' })
    }
    const status = (e && e.status) || 500
    if (status >= 500) console.error(`[suppliers/${where}]`, e && e.message)
    return res.status(status).json({ error: status >= 500 && !e.status ? 'Internal error' : e.message })
  }

  async function supplierOf(req) {
    const id = Number(req.params.id)
    if (!id) return null
    const [rows] = await db.query('SELECT id, company_id, name, country, address FROM suppliers WHERE company_id = ? AND id = ? LIMIT 1', [req.user.company_id, id])
    return rows && rows[0] ? rows[0] : null
  }

  router.get('/:id/web-profile', ...guard, async (req, res) => {
    try {
      const s = await supplierOf(req)
      if (!s) return res.status(404).json({ error: 'Supplier not found' })
      return res.json({ profile: await L.latestProfile(db, req.user.company_id, s.id) })
    } catch (e) { return fail(res, e, 'web-profile') }
  })

  router.post('/:id/web-lookup', ...guard, limiter || pass, async (req, res) => {
    try {
      const s = await supplierOf(req)
      if (!s) return res.status(404).json({ error: 'Supplier not found' })
      if (String(s.name || '').trim().length < 3) return res.status(400).json({ error: 'The supplier name is too short to search for' })

      if (!(req.body && req.body.refresh)) {
        const prev = await L.latestProfile(db, req.user.company_id, s.id)
        if (prev && Date.now() - new Date(prev.created_at).getTime() < L.CACHE_DAYS * 86400000 && prev.query_name === s.name) {
          return res.json({ profile: prev, cached: true })
        }
      }
      if ((await setting('supplier_lookup.enabled', true)) === false) {
        return res.status(503).json({ error: 'Online supplier lookups are turned off by the administrator for now.', code: 'LOOKUP_DISABLED' })
      }
      const limit = Math.max(1, Number(await setting('supplier_lookup.daily_limit', parseInt(env.SUPPLIER_LOOKUP_DAILY_LIMIT || '25', 10) || 25)) || 25)
      if (await L.lookupsToday(db, req.user.company_id) >= limit) {
        return res.status(429).json({ error: `Your company has used today's ${limit} online lookups. Try again tomorrow.` })
      }
      const result = await L.lookupSupplier(s, { env, ...(fetchImpl ? { fetchImpl } : {}) })
      const id = await L.saveProfile(db, req.user.company_id, s, result, req.user.id)
      return res.json({ profile: { id, supplier_id: s.id, match: result.match, status: 'suggested', reason: result.reason, facts: result.facts,
        prices: result.prices, sources: result.sources, query_name: s.name, query_country: s.country, model: result.model, created_at: new Date() } })
    } catch (e) { return fail(res, e, 'web-lookup') }
  })

  for (const action of ['confirm', 'reject']) {
    router.post(`/:id/web-profile/:pid/${action}`, ...guard, async (req, res) => {
      try {
        const s = await supplierOf(req)
        if (!s) return res.status(404).json({ error: 'Supplier not found' })
        const row = await L.decide(db, req.user.company_id, s.id, Number(req.params.pid), action === 'confirm' ? 'confirmed' : 'rejected', req.user.id)
        if (!row) return res.status(404).json({ error: 'Lookup not found' })
        const filled = []
        if (action === 'confirm') {
          // Only fill fields the user left empty — never overwrite what they typed
          const f = row.facts || {}
          const country = f.location && String(f.location.value).split(',').pop().trim()
          if (!String(s.country || '').trim() && country) { await db.query('UPDATE suppliers SET country = ? WHERE id = ? AND company_id = ? AND (country IS NULL OR country = \'\')', [country.slice(0, 100), s.id, req.user.company_id]); filled.push('country') }
          if (!String(s.address || '').trim() && f.address && f.address.value) { await db.query('UPDATE suppliers SET address = ? WHERE id = ? AND company_id = ? AND (address IS NULL OR address = \'\')', [String(f.address.value).slice(0, 500), s.id, req.user.company_id]); filled.push('address') }
        }
        return res.json({ profile: row, filled })
      } catch (e) { return fail(res, e, action) }
    })
  }

  return router
}

module.exports = { createSupplierLookupRouter }
