'use strict'
/**
 * Activity Center (GET /api/audit) for company owners returned 500 in production:
 * "Column 'company_id' in where clause is ambiguous" — the list query joins users and
 * companies, which also have company_id / created_at. Every filter must be qualified "al.".
 * Run: node tests/security/auditQuery.test.js   (from server/)
 */
const H = require('./_harness')
const store = require(H.R('audit', 'auditStore.js'))

;(async () => {
  H.fakeDb.hooks.push(s => (/COUNT\(\*\) AS total FROM audit_logs/.test(s) ? [[{ total: 0 }], []] : undefined))
  H.fakeDb.reset()
  await store.find({ company_id: 7, user_id: 3, action: 'LOGIN', entity_type: 'boe', entity_id: 9, from_date: '2026-01-01', to_date: '2026-12-31' })
  const [count, list] = H.fakeDb.calls.map(c => c.sql)

  H.section('Audit list query: no ambiguous columns')
  const whereOf = sql => sql.split(/\bWHERE\b/i)[1].split(/\bORDER BY\b/i)[0]
  const unqualified = sql => (whereOf(sql).match(/(?<![.\w])(company_id|user_id|action|entity_type|entity_id|created_at)\s*(=|>=|<=)/g) || [])
  H.check(/FROM audit_logs al\b/.test(count), 'count query aliases audit_logs as al')
  H.check(unqualified(count).length === 0, `count query filters are all "al." qualified (${unqualified(count).join(', ') || 'none unqualified'})`)
  H.check(/LEFT JOIN users/.test(list) && /LEFT JOIN companies/.test(list), 'list query joins users and companies (why qualification matters)')
  H.check(unqualified(list).length === 0, `list query filters are all "al." qualified (${unqualified(list).join(', ') || 'none unqualified'})`)
  H.check(/al\.company_id = \?/.test(list) && /al\.created_at >= \?/.test(list) && /al\.created_at <= \?/.test(list), 'company and date filters target audit_logs')

  H.section('Activity Center receives the events (2026-11-25)')
  {
    const service = require(H.R('audit', 'auditService.js'))
    H.fakeDb.hooks.unshift(s => (/SELECT al\.\*/.test(s) ? [[{ id: 1, action: 'BOE_CREATED', company_id: 7 }], []] : undefined))
    const r = await service.query({ company_id: 7 })
    H.check(Array.isArray(r.logs) && r.logs.length === 1 && r.logs[0].action === 'BOE_CREATED', 'response includes "logs" (what the Activity page and dashboard widget read)')
    H.check(Array.isArray(r.records) && r.records.length === 1, 'response still includes "records" for other callers')
  }

  H.section('Events from sign-in routes are recorded under the right company')
  {
    const express = require('express')
    const service = require(H.R('audit', 'auditService.js'))
    const audit = require(H.R('middleware', 'audit.js'))
    const logged = []; const realLog = service.log; service.log = e => logged.push(e)
    const app = express(); app.use(express.json())
    // No req.user (like login / accept-invite / Google sign-in): acting user comes from the response
    app.post('/login', audit('LOGIN', 'user'), (req, res) => res.json({ token: 't', user: { id: 55, company_id: 9 } }))
    // Signed-in route: req.user wins over anything in the response
    app.post('/admin-edit', (req, res, next) => { req.user = { id: 1, company_id: 3 }; next() }, audit('USER_UPDATED', 'user'),
      (req, res) => res.json({ user: { id: 77, company_id: 4 } }))
    app.post('/fail', audit('LOGIN', 'user'), (req, res) => res.status(401).json({ error: 'no' }))
    const srv = await H.listen(app)
    for (const p of ['/login', '/admin-edit', '/fail']) await fetch(srv.base + p, { method: 'POST' })
    await new Promise(r => setTimeout(r, 50))
    await srv.close(); service.log = realLog
    const login = logged.find(e => e.action === 'LOGIN'), edit = logged.find(e => e.action === 'USER_UPDATED')
    H.check(login && login.company_id === 9 && login.user_id === 55, `login with no session is recorded for the signed-in user's company (got company ${login && login.company_id})`)
    H.check(edit && edit.company_id === 3 && edit.user_id === 1, 'on signed-in routes the acting user (req.user) is recorded, not a user in the response')
    H.check(logged.filter(e => e.action === 'LOGIN').length === 1, 'failed attempts (401) are not recorded as logins')
  }

  process.exitCode = H.summary('Audit query') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
