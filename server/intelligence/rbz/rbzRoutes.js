/**
 * rbzRoutes.js — Financial Intelligence: REST API
 * ─────────────────────────────────────────────────
 * Mounted at:  /api/intelligence/rbz
 *
 * Endpoints:
 *   GET  /latest               — all currencies, most recent row
 *   GET  /status               — engine health + sync metadata
 *   GET  /history?currency=USD — historical rows, newest first
 *   GET  /:currency            — single currency latest rate
 *   POST /sync                 — manual sync trigger (admin only)
 */

const router      = require('express').Router()
const db          = require('../../db')
const verify      = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const svc         = require('./rbzService')
const scheduler   = require('./rbzScheduler')

const authGuard  = [verify]
const adminGuard = [verify, requireRole('super_admin')]

/* ── GET /status ────────────────────────────────────────── */
router.get('/status', ...adminGuard, async (req, res) => {
  try {
    const { lastSync, lastStatus, nextRunAt } = scheduler.getStatus()
    const [[row]] = await db.query(
      'SELECT COUNT(*) AS total_rows, MAX(effective_date) AS latest_date FROM exchange_rates'
    )
    return res.json({
      service:       'RBZ Financial Intelligence Engine',
      version:       '1.0.0',
      current_date:  new Date().toISOString().split('T')[0],
      last_sync:     lastSync,
      sync_status:   lastStatus,
      next_run_at:   nextRunAt,
      total_rows:    Number(row.total_rows || 0),
      latest_date:   row.latest_date || null,
    })
  } catch (err) {
    console.error('[RBZ Routes] /status error:', err.message)
    return res.status(500).json({ error: err.message })
  }
})

/* ── GET /latest ────────────────────────────────────────── */
router.get('/latest', ...authGuard, async (req, res) => {
  try {
    const rates = await svc.getAllLatestRates()
    return res.json({
      rates,
      count:    rates.length,
      as_of:    rates[0]?.effective_date || null,
    })
  } catch (err) {
    console.error('[RBZ Routes] /latest error:', err.message)
    return res.status(500).json({ error: err.message })
  }
})

/* ── GET /history?currency=USD&limit=90 ─────────────────── */
router.get('/history', ...authGuard, async (req, res) => {
  try {
    const { currency = 'USD', limit = 90 } = req.query
    const rows = await svc.getHistoricalRates(currency, parseInt(limit) || 90)
    return res.json({
      currency: currency.toUpperCase(),
      rates:    rows,
      count:    rows.length,
    })
  } catch (err) {
    console.error('[RBZ Routes] /history error:', err.message)
    return res.status(500).json({ error: err.message })
  }
})

/* ── POST /sync ─────────────────────────────────────────── */
router.post('/sync', ...adminGuard, async (req, res) => {
  try {
    // Manual sync always forces a fresh download — this overrides any stale
    // auto-sync that may have saved incorrect data (e.g. from HTML fallback).
    const force = req.body?.force !== false   // default true for manual calls
    console.log(`[RBZ Routes] Manual sync requested by user ${req.user?.id} (force=${force})`)
    const result = await svc.syncLatestRates({ force })
    return res.json(result)
  } catch (err) {
    console.error('[RBZ Routes] /sync error:', err.message)
    return res.status(500).json({ error: err.message })
  }
})

/* ── GET /:currency  (must be last to avoid catching /status, /latest etc.) */
router.get('/:currency', ...authGuard, async (req, res) => {
  try {
    const currency = req.params.currency.toUpperCase()
    if (currency === 'HISTORY' || currency === 'STATUS' || currency === 'LATEST' || currency === 'SYNC') {
      return res.status(400).json({ error: 'Reserved path' })
    }
    const rate = await svc.getLatestRate(currency)
    if (!rate) {
      return res.status(404).json({ error: `No rate found for ${currency}` })
    }
    return res.json({ rate })
  } catch (err) {
    console.error('[RBZ Routes] /:currency error:', err.message)
    return res.status(500).json({ error: err.message })
  }
})

module.exports = router
