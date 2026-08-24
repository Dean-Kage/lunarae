/**
 * rbzScheduler.js — Financial Intelligence: Daily Sync Scheduler
 * ──────────────────────────────────────────────────────────────
 * Runs a sync immediately on startup, then schedules subsequent runs
 * every day at RBZ_SYNC_HOUR_UTC (default 06:30 UTC = 08:30 CAT).
 *
 * Uses only Node's built-in setTimeout — no external dependencies.
 * The scheduler is non-fatal: errors in a sync run are logged but
 * do not propagate or affect other subsystems.
 */

const svc = require('./rbzService')

/* ── State ───────────────────────────────────────────────── */
let _lastSync     = null   // ISO timestamp of last completed run
let _lastStatus   = 'pending'
let _timerRef     = null

/* ── Config ──────────────────────────────────────────────── */
// RBZ publishes rates by ~08:30 Africa/Harare (CAT = UTC+2).
// Default sync at 06:30 UTC satisfies most weekday schedules.
const SYNC_HOUR_UTC = parseInt(process.env.RBZ_SYNC_HOUR_UTC || '6',  10)
const SYNC_MIN_UTC  = parseInt(process.env.RBZ_SYNC_MIN_UTC  || '30', 10)

/* ── Helpers ─────────────────────────────────────────────── */

/** Milliseconds until the next SYNC_HOUR_UTC:SYNC_MIN_UTC. */
function msUntilNextRun() {
  const now  = new Date()
  const next = new Date()
  next.setUTCHours(SYNC_HOUR_UTC, SYNC_MIN_UTC, 0, 0)
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1) // roll to tomorrow
  return next.getTime() - now.getTime()
}

async function runSync() {
  try {
    _lastStatus = 'running'
    console.log('[RBZ Scheduler] Running scheduled sync…')
    const result = await svc.syncLatestRates()
    _lastSync   = new Date().toISOString()
    _lastStatus = result.status
    console.log(`[RBZ Scheduler] Sync finished — status: ${result.status}, currencies: ${result.updated || 0}`)
  } catch (err) {
    _lastStatus = 'error'
    console.error('[RBZ Scheduler] Sync threw:', err.message)
  }
}

function scheduleNext() {
  const delay = msUntilNextRun()
  const hrs   = Math.floor(delay / 3_600_000)
  const mins  = Math.floor((delay % 3_600_000) / 60_000)
  console.log(`[RBZ Scheduler] Next run in ${hrs}h ${mins}m (at ${SYNC_HOUR_UTC}:${String(SYNC_MIN_UTC).padStart(2,'0')} UTC)`)

  _timerRef = setTimeout(async () => {
    await runSync()
    scheduleNext()    // reschedule for tomorrow
  }, delay)
}

/* ── Public interface ────────────────────────────────────── */

function start() {
  console.log('[RBZ Scheduler] Financial Intelligence Scheduler starting…')
  runSync()          // run immediately (will skip if today already synced)
  scheduleNext()     // then schedule next 08:30 CAT run
}

function stop() {
  if (_timerRef) {
    clearTimeout(_timerRef)
    _timerRef = null
    console.log('[RBZ Scheduler] Stopped')
  }
}

function getStatus() {
  return {
    lastSync:   _lastSync,
    lastStatus: _lastStatus,
    nextRunAt:  (() => {
      const d = new Date()
      d.setUTCHours(SYNC_HOUR_UTC, SYNC_MIN_UTC, 0, 0)
      if (d <= new Date()) d.setUTCDate(d.getUTCDate() + 1)
      return d.toISOString()
    })(),
  }
}

module.exports = { start, stop, getStatus, runSync }
