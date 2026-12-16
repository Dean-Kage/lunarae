'use strict'
/**
 * Part F: plan limits and prices.
 * Run: node tests/security/subscriptionLimits.test.js   (from server/)
 */
const H = require('./_harness')
const express = require('express')

;(async () => {
  const sub = require(H.R('middleware', 'subscription.js'))
  const { PLANS } = require(H.R('config', 'plans.js'))

  // Emulate production as exported on 2026-11-21: no subscription_plans table.
  let subRow = null, boesUsed = 0, countFails = false
  H.fakeDb.hooks.push((s, p) => {
    if (/LEFT JOIN subscription_plans/.test(s)) { const e = new Error("Table 'subscription_plans' doesn't exist"); e.code = 'ER_NO_SUCH_TABLE'; throw e }
    if (/^SELECT \* FROM subscriptions/.test(s.trim())) {
      if (/\bs\.status\b/.test(s)) { const e = new Error("Unknown column 's.status'"); e.code = 'ER_BAD_FIELD_ERROR'; throw e }
      return [subRow ? [subRow] : [], []]
    }
    if (/SELECT COUNT\(\*\) AS used FROM boes/.test(s)) {
      if (countFails) { const e = new Error('connection lost'); e.code = 'PROTOCOL_CONNECTION_LOST'; throw e }
      return [[{ used: boesUsed }], []]
    }
  })

  const run = async () => new Promise(resolve => {
    const req = { user: { id: 1, company_id: 7 } }
    const res = { headers: {}, set(k, v) { this.headers[k] = v; return this }, status(c) { this.code = c; return this }, json(b) { resolve({ blocked: true, code: this.code, body: b }) } }
    sub.requireUsageLimit('boes')(req, res, () => resolve({ blocked: false, usage: req.usage, headers: res.headers }))
  })

  H.section('Free plan limit is enforced in the production schema state')
  subRow = { id: 1, company_id: 7, plan: 'free', status: 'active', plan_id: null }
  boesUsed = 4; let r = await run()
  H.check(!r.blocked && r.usage.limit === 5, `free plan, 4 used → allowed, limit 5 (limit=${r.usage && r.usage.limit})`)
  boesUsed = 5; r = await run()
  H.check(r.blocked && r.code === 429 && r.body.code === 'USAGE_LIMIT_EXCEEDED', `free plan, 5 used → 429 USAGE_LIMIT_EXCEEDED (got ${r.code})`)
  H.check(!H.fakeDb.calls.some(c => /\bs\.status\b/.test(c.sql) && !/FROM subscriptions s\b/.test(c.sql)), 'fallback query no longer references an undeclared alias')

  H.section('No subscription row → Free plan limits (not unlimited)')
  subRow = null; boesUsed = 5; r = await run()
  H.check(r.blocked && r.code === 429, `company without a subscription row, 5 used → 429 (got ${r.blocked ? r.code : 'allowed'})`)
  boesUsed = 2; r = await run()
  H.check(!r.blocked && r.usage.limit === 5, 'company without a subscription row, 2 used → allowed with limit 5')

  H.section('Paid plans')
  subRow = { id: 2, company_id: 7, plan: 'starter', status: 'active', plan_id: null }
  boesUsed = 49; r = await run(); H.check(!r.blocked && r.usage.limit === 50, 'starter, 49 used → allowed (limit 50)')
  boesUsed = 50; r = await run(); H.check(r.blocked, 'starter, 50 used → blocked')
  subRow = { id: 3, company_id: 7, plan: 'professional', status: 'active', plan_id: null }
  boesUsed = 10000; r = await run(); H.check(!r.blocked && r.usage.unlimited, 'professional → unlimited')

  H.section('Database error while counting → fails open (documented owner decision)')
  subRow = { id: 1, company_id: 7, plan: 'free', status: 'active', plan_id: null }
  const { monitor } = require(H.R('middleware', 'usageFailOpenMonitor.js'))
  const logged = []; const ow = console.warn, oe = console.error
  console.warn = (...a) => logged.push(['warn', a.join(' ')]); console.error = (...a) => logged.push(['error', a.join(' ')])
  countFails = true; r = await run(); countFails = false
  console.warn = ow; console.error = oe
  H.check(!r.blocked, 'DB error does not block the user mid-BOE (fail-open)')
  H.check(r.usage && r.usage.unverified === true && r.headers['X-Usage-Check'] === 'unavailable', 'request is marked unverified (req.usage.unverified, X-Usage-Check header)')
  H.check(logged.some(([, m]) => /\[USAGE_FAIL_OPEN\].*"company_id":7.*connection lost/.test(m)), 'the occurrence is logged with company and error')
  H.check(monitor.stats().totals.allowed === 1 && monitor.stats().pending_audit_records === 1, 'occurrence recorded for SuperAdmin and queued for audit_logs')

  H.section('Fail-open monitoring: alerts, cap, audit persistence')
  {
    const { createUsageFailOpenMonitor } = require(H.R('middleware', 'usageFailOpenMonitor.js'))
    let t = Date.parse('2026-11-21T10:00:00Z'); const lines = []; const saved = []; let dbUp = false
    const m = createUsageFailOpenMonitor({ now: () => t, log: { warn: s => lines.push(['warn', s]), error: s => lines.push(['error', s]) },
      persist: async rec => { if (!dbUp) throw new Error('db down'); saved.push(rec) },
      maxPerCompanyHour: 3, alertThreshold: 4, alertWindowMs: 600000, alertCooldownMs: 1800000 })
    const res = []
    for (let i = 0; i < 4; i++) { res.push(m.record({ company_id: 7, resource: 'boes', error: 'x' })); t += 1000 }
    H.check(res.slice(0, 3).every(x => x.allow) && !res[3].allow, 'per-company cap: 3 unchecked saves allowed, the 4th refused (no unlimited usage)')
    H.check(lines.filter(([, s]) => /\[USAGE_FAIL_OPEN\]/.test(s)).length === 4, 'every occurrence logged (4/4), including the refused one')
    H.check(lines.filter(([, s]) => /\[ALERT\] usage_fail_open_repeated/.test(s)).length === 1, 'repeated failures raise one admin alert')
    m.record({ company_id: 8, resource: 'boes' }); t += 1000
    H.check(lines.filter(([, s]) => /\[ALERT\]/.test(s)).length === 1, 'alert cooldown: no alert storm')
    H.check(m.record({ company_id: 9, resource: 'boes' }).allow, 'cap is per company (another company is still allowed)')
    H.check(m.stats().alert_active && m.stats().totals.blocked === 1, 'stats show an active alert and the blocked count')
    await m.flush()
    H.check(saved.length === 0 && m.stats().pending_audit_records > 0, 'while the DB is down, audit records stay queued')
    dbUp = true; await m.flush()
    H.check(saved.filter(s => s.action === 'USAGE_FAIL_OPEN').length === 6 && saved.some(s => s.action === 'USAGE_FAIL_OPEN_ALERT') && m.stats().pending_audit_records === 0,
            'after recovery, every event and the alert are written to audit_logs')
    t += 3600001
    H.check(m.record({ company_id: 7, resource: 'boes' }).allow, 'cap resets after a rolling hour')
  }
  {
    // The real middleware refuses with 503 once the cap is reached
    const { monitor: mon } = require(H.R('middleware', 'usageFailOpenMonitor.js'))
    const cap = mon.stats().config.max_per_company_hour
    const ow2 = console.warn, oe2 = console.error; console.warn = () => {}; console.error = () => {}
    countFails = true; let last
    for (let i = 0; i < cap + 1; i++) last = await run()
    countFails = false; console.warn = ow2; console.error = oe2
    H.check(last.blocked && last.code === 503 && last.body.code === 'USAGE_CHECK_UNAVAILABLE', `after ${cap} unchecked saves in an hour the next gets 503 USAGE_CHECK_UNAVAILABLE`)
  }
  {
    const fs = require('fs'), path = require('path')
    const idx = fs.readFileSync(H.R('index.js'), 'utf8'), boes = fs.readFileSync(H.R('routes', 'boes.js'), 'utf8')
    H.check(/app\.get\('\/api\/admin\/usage-fail-open',[^\n]*\r?\n?[^\n]*requireRole'\)\('super_admin'\)/.test(idx), 'GET /api/admin/usage-fail-open is super_admin only')
    H.check(/req\.usage\.unverified[\s\S]{0,400}boe_saved_usage_unverified/.test(boes), 'BOEs saved without a usage check are logged with their id')
    const sa = fs.readFileSync(path.join(H.R(), '..', 'src', 'pages', 'SuperAdmin.jsx'), 'utf8')
    H.check(/<UsageFailOpenBanner \/>/.test(sa), 'SuperAdmin shows the fail-open alert banner')
  }

  H.section('Prices: single source, Starter USD 49.99')
  H.check(PLANS.free.price === 0 && PLANS.starter.price === 49.99 && PLANS.professional.price === 149 && PLANS.enterprise.price === 499, 'config/plans.js prices: 0 / 49.99 / 149 / 499')
  H.check(PLANS.free.boes_per_month === 5 && PLANS.free.max_users === 5, 'Free plan: 5 BOEs/month, 5 users (matches marketing)')
  const subRoutes = require(H.R('routes', 'subscription.js'))
  H.check(subRoutes.PLAN_META.starter.price === 49.99 && subRoutes.PLAN_LIMITS.free === 5, 'plans API metadata derived from config (Starter 49.99)')

  H.section('Every price in the platform agrees with config/plans.js')
  {
    const fs = require('fs'), path = require('path')
    const src = f => fs.readFileSync(path.join(H.R(), '..', f), 'utf8')
    const K = ['starter', 'professional', 'enterprise']
    const num = (text, re) => { const m = text.match(re); return m ? Number(m[1]) : NaN }
    const checkout = src('src/pages/Checkout.jsx'), gate = src('src/components/SubscriptionGate.jsx'), sa = src('src/pages/SuperAdmin.jsx'), landing = src('src/pages/Landing.jsx')
    for (const k of K) {
      const want = PLANS[k].price
      H.check(num(checkout, new RegExp(k + ':\\s*\\{[^}]*price:\\s*([0-9.]+)')) === want, `Checkout page ${k} = ${want}`)
      H.check(num(gate, new RegExp(k + ":\\s*\\{[^}]*price:\\s*'\\$([0-9.]+)")) === want, `Subscription gate ${k} = ${want}`)
      H.check(num(sa, new RegExp('PLAN_PRICE = \\{[^}]*' + k + ':\\s*([0-9.]+)')) === want, `SuperAdmin PLAN_PRICE ${k} = ${want}`)
      H.check(num(landing, new RegExp(k + ':\\s*\\{[^}]*price:\\s*([0-9.]+)')) === want, `Landing fallback ${k} = ${want}`)
    }
    const adminSrc = fs.readFileSync(H.R('routes', 'admin.js'), 'utf8'), repSrc = fs.readFileSync(H.R('reporting', 'reportingStore.js'), 'utf8')
    H.check(/PLAN_PRICE = \{ \.\.\.Object\.fromEntries\(Object\.entries\(_PLANS\)/.test(adminSrc) && /PLAN_PRICE_FALLBACK = \{\s*free: _PLANS/.test(repSrc),
            'admin revenue + reporting fallback prices derive from config/plans.js')
    const svc = fs.readFileSync(H.R('payments', 'paynowService.js'), 'utf8')
    H.check(/const amount = priceFor\(plan\.name, billing_cycle\)/.test(svc) && !/plan\.monthly_price/.test(svc), 'Paynow subscription payments (/api/payments/create) price from config/plans.js, not the DB table')
    const seed = fs.readFileSync(H.R('schema', 'subscriptionSchema.sql'), 'utf8')
    H.check(!/'PROFESSIONAL', 150|'ENTERPRISE', 500/.test(seed) && /SUPERSEDED/.test(seed), 'legacy seed file no longer says 150/500 and is marked superseded')
  }

  H.fakeDb.hooks = []
  // Real MySQL returns one row for COUNT(*) (invoice-number sequence).
  H.fakeDb.hooks.push(s => /SELECT COUNT\(\*\) AS seq FROM invoices/.test(s) ? [[{ seq: 0 }], []] : undefined)
  const app = express(); app.use(express.json()); app.use('/api/payments', require(H.R('routes', 'payments.js')))
  const srv = await H.listen(app)
  H.fakeDb.reset()
  const resp = await fetch(srv.base + '/api/payments/invoice', { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...H.auth({ id: 901, role: 'company_owner', company_id: 7 }) },
    body: JSON.stringify({ plan: 'starter' }) })
  const ins = H.fakeDb.calls.find(c => /INSERT INTO invoices/i.test(c.sql))
  H.check(resp.status < 500 && ins && ins.params.includes(49.99), `Starter checkout invoice amount = 49.99 (status ${resp.status}, params ${ins ? JSON.stringify(ins.params.filter(x => typeof x === 'number')) : 'none'})`)
  const free = await fetch(srv.base + '/api/payments/invoice', { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...H.auth({ id: 901, role: 'company_owner', company_id: 7 }) },
    body: JSON.stringify({ plan: 'free' }) })
  H.check(free.status === 400, `Free plan cannot be invoiced (got ${free.status})`)
  for (const [plan, want] of [['professional', 149], ['enterprise', 499]]) {
    H.fakeDb.reset()
    const rr = await fetch(srv.base + '/api/payments/invoice', { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...H.auth({ id: 901, role: 'company_owner', company_id: 7 }) }, body: JSON.stringify({ plan }) })
    const ii = H.fakeDb.calls.find(c => /INSERT INTO invoices/i.test(c.sql))
    H.check(rr.status < 500 && ii && ii.params.includes(want), `${plan} checkout invoice amount = ${want} (status ${rr.status})`)
  }
  await srv.close()

  process.exitCode = H.summary('Subscriptions & pricing (F)') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
