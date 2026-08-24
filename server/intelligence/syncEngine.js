/**
 * syncEngine.js — Financial Intelligence: Sync Engine Entry Point
 * ──────────────────────────────────────────────────────────────
 * Initialises all Financial Intelligence sub-modules in the correct order:
 *
 *   1. Ensure the database schema is ready (exchange_rates table + indexes)
 *   2. Start the RBZ daily scheduler (immediate + daily cron-style timer)
 *
 * Called once from server/index.js inside the startup async IIFE.
 * Non-fatal: errors are logged but never crash the main server process.
 *
 * Future sub-modules (Freight Cost Models, AI Forecasting, etc.) plug in
 * here as additional init() calls, keeping server/index.js clean.
 */

const { ensureTable } = require('./rbz/rbzDatabase')
const scheduler       = require('./rbz/rbzScheduler')

let _ready = false

async function init() {
  if (_ready) return   // idempotent — safe to call multiple times
  _ready = true

  console.log('[Intelligence Engine] Initialising Financial Intelligence module…')

  try {
    // Phase 1 — database
    await ensureTable()

    // Phase 2 — scheduler (runs immediate sync + arms daily timer)
    scheduler.start()

    console.log('[Intelligence Engine] Financial Intelligence module ready ✓')
  } catch (err) {
    console.error('[Intelligence Engine] Initialisation failed (non-fatal):', err.message)
  }
}

module.exports = { init }
