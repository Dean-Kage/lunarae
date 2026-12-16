'use strict'
/**
 * Monitoring for the usage-limit FAIL-OPEN path (owner decision 2026-11-21).
 *
 * When the database fails while checking monthly BOE usage, customers can still
 * save their work. That must never be silent or unlimited, so this module:
 *  1. logs EVERY occurrence as one structured line: `[USAGE_FAIL_OPEN] {...}`
 *  2. raises an administrator alert when failures repeat
 *     (≥ USAGE_FAIL_OPEN_ALERT_THRESHOLD within USAGE_FAIL_OPEN_ALERT_WINDOW_MIN):
 *     an `[ALERT] usage_fail_open_repeated` log line, plus an audit_logs row
 *     (action USAGE_FAIL_OPEN_ALERT) once the database accepts writes again
 *  3. caps unchecked saves per company (USAGE_FAIL_OPEN_MAX_PER_COMPANY_HOUR,
 *     default 10 per rolling hour). Beyond the cap the request gets 503
 *     USAGE_CHECK_UNAVAILABLE, so an outage can't become unlimited usage
 *  4. keeps an in-memory record (last 500 events) for SuperAdmin:
 *     GET /api/admin/usage-fail-open
 *  5. queues every event and writes it to audit_logs (action USAGE_FAIL_OPEN)
 *     once the database is reachable again, so it can be investigated later
 *
 * Saves made while unchecked still create rows in `boes`, and monthly usage is
 * counted from `boes`. So they count towards the quota as soon as the database
 * recovers.
 */

const intEnv = (k, d) => { const n = parseInt(process.env[k], 10); return Number.isFinite(n) && n > 0 ? n : d }

function createUsageFailOpenMonitor({
  now = () => Date.now(),
  log = console,
  persist = null,          // async (auditRecord) => void ; defaults to audit/auditStore.insert
  maxPerCompanyHour = intEnv('USAGE_FAIL_OPEN_MAX_PER_COMPANY_HOUR', 10),
  alertThreshold    = intEnv('USAGE_FAIL_OPEN_ALERT_THRESHOLD', 5),
  alertWindowMs     = intEnv('USAGE_FAIL_OPEN_ALERT_WINDOW_MIN', 10) * 60_000,
  alertCooldownMs   = intEnv('USAGE_FAIL_OPEN_ALERT_COOLDOWN_MIN', 30) * 60_000,
} = {}) {
  const HOUR = 3_600_000
  const events = []                 // { at, company_id, user_id, resource, path, error, outcome }
  const alerts = []                 // { at, count, window_min }
  const pending = []                // audit records not yet persisted
  const byCompany = new Map()       // company_id -> [timestamps of allowed fail-opens]
  let lastAlertAt = -Infinity
  let totals = { allowed: 0, blocked: 0, alerts: 0, persisted: 0, persist_failures: 0 }

  const getPersist = () => persist || (persist = rec => require('../audit/auditStore').insert(rec))

  function prune(list, horizon) { while (list.length && list[0] < horizon) list.shift() }

  /**
   * Record one fail-open. Returns { allow: boolean, remaining } — allow=false means
   * the per-company cap is exhausted and the caller must refuse the request.
   */
  function record({ company_id, user_id = null, resource, path = '', error = '' }) {
    const t = now()
    const key = String(company_id)
    const list = byCompany.get(key) || []
    prune(list, t - HOUR)
    const allow = list.length < maxPerCompanyHour
    if (allow) { list.push(t); totals.allowed++ } else totals.blocked++
    byCompany.set(key, list)

    const ev = { at: new Date(t).toISOString(), company_id, user_id, resource, path, error: String(error).slice(0, 300),
                 outcome: allow ? 'allowed_unchecked' : 'blocked_cap_reached', unchecked_this_hour: list.length }
    events.push(ev); if (events.length > 500) events.shift()
    // (1) every occurrence is logged
    ;(allow ? log.warn : log.error).call(log, `[USAGE_FAIL_OPEN] ${JSON.stringify(ev)}`)
    pending.push({ company_id, user_id, action: 'USAGE_FAIL_OPEN', entity_type: 'usage', details: JSON.stringify(ev) })
    if (pending.length > 1000) pending.shift()

    // (2) repeated failures → admin alert (rate-limited by cooldown)
    const recent = events.filter(e => Date.parse(e.at) >= t - alertWindowMs).length
    if (recent >= alertThreshold && t - lastAlertAt >= alertCooldownMs) {
      lastAlertAt = t; totals.alerts++
      const a = { at: new Date(t).toISOString(), count: recent, window_min: alertWindowMs / 60_000 }
      alerts.push(a); if (alerts.length > 50) alerts.shift()
      log.error(`[ALERT] usage_fail_open_repeated ${JSON.stringify(a)} — usage limits are not being verified; check the database`)
      pending.push({ action: 'USAGE_FAIL_OPEN_ALERT', entity_type: 'usage', details: JSON.stringify(a) })
    }
    return { allow, remaining: Math.max(0, maxPerCompanyHour - list.length) }
  }

  /** Write queued events to audit_logs; called after a successful usage check. */
  let flushing = false
  async function flush() {
    if (flushing || !pending.length) return
    flushing = true
    try {
      while (pending.length) {
        await getPersist()(pending[0])
        pending.shift(); totals.persisted++
      }
    } catch (e) { totals.persist_failures++ } finally { flushing = false }
  }

  function stats() {
    const t = now()
    const companies = []
    for (const [k, list] of byCompany) { prune(list, t - HOUR); if (list.length) companies.push({ company_id: k, unchecked_last_hour: list.length }) }
    return {
      config: { max_per_company_hour: maxPerCompanyHour, alert_threshold: alertThreshold, alert_window_min: alertWindowMs / 60_000 },
      totals: { ...totals }, pending_audit_records: pending.length,
      last_hour: events.filter(e => Date.parse(e.at) >= t - HOUR).length,
      alert_active: t - lastAlertAt < alertWindowMs,
      companies, recent_alerts: alerts.slice(-10).reverse(), recent_events: events.slice(-50).reverse(),
    }
  }

  return { record, flush, stats }
}

const monitor = createUsageFailOpenMonitor()
module.exports = { monitor, createUsageFailOpenMonitor }
