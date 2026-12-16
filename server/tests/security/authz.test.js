'use strict'
/**
 * Authorization regression tests — customs intelligence + shadow endpoints.
 * Run: node tests/security/authz.test.js   (from server/)
 */
const H = require('./_harness')
const express = require('express')

// Non-GET intelligence routes that are intentionally NOT super_admin-only.
// Each entry needs a reason; the test fails if a new unguarded write appears.
const ALLOWED_UNGUARDED_WRITES = {
  'POST /assistant/ask': 'Read-only knowledge question (LLM answer); writes no global data',
}
const EXPECTED_GUARDED_WRITES = 26   // 25 from the remediation patch + POST /health/repair

// Walk an Express (v4) router, returning every route with its full path.
function walk(router, prefix = '') {
  const out = []
  for (const layer of router.stack) {
    if (layer.route) {
      for (const m of Object.keys(layer.route.methods)) {
        out.push({ method: m.toUpperCase(), path: prefix + layer.route.path, handlers: layer.route.stack.map(s => s.handle) })
      }
    } else if (layer.handle && layer.handle.stack) {
      const mount = layer.regexp.source.replace(/^\^\\\//, '/').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\\\//g, '/')
      out.push(...walk(layer.handle, prefix + mount))
    }
  }
  return out
}

;(async () => {
  const intelligence = require(H.R('customs', 'intelligence', 'intelligenceRoutes.js'))
  const shadow       = require(H.R('customs', 'shadow', 'shadowRoutes.js'))

  // ── 1. Static: every intelligence write route is verify → requireRole('super_admin')
  H.section('Static: intelligence write routes require super_admin')
  const routes = walk(intelligence)
  const writes = routes.filter(r => r.method !== 'GET')
  let guarded = 0
  for (const r of writes) {
    const key = `${r.method} ${r.path}`
    const vIdx = r.handlers.indexOf(H.verify)
    const rIdx = r.handlers.findIndex(h => Array.isArray(h._requiredRoles))
    const roles = rIdx >= 0 ? r.handlers[rIdx]._requiredRoles : null
    if (ALLOWED_UNGUARDED_WRITES[key]) {
      H.check(vIdx === 0, `${key} — allow-listed (${ALLOWED_UNGUARDED_WRITES[key]}), still requires verify`)
      continue
    }
    const ok = vIdx === 0 && rIdx === 1 && roles.length === 1 && roles[0] === 'super_admin'
    H.check(ok, `${key} — verify → requireRole('super_admin')`)
    if (ok) guarded++
  }
  H.check(guarded === EXPECTED_GUARDED_WRITES, `exactly ${EXPECTED_GUARDED_WRITES} guarded intelligence write routes (found ${guarded})`)
  H.check(writes.some(r => r.method === 'POST' && r.path === '/health/repair'), 'POST /health/repair is discovered by the walker')
  const reads = routes.filter(r => r.method === 'GET')
  H.check(reads.every(r => r.handlers[0] === H.verify), `all ${reads.length} intelligence GET routes still require authentication`)

  // ── 2. HTTP: 401 / 403 / pass-through, and rejected requests never reach the DB
  const app = express()
  app.use(express.json())
  app.use('/api/customs/intelligence', intelligence)
  app.use('/api/customs/shadow', shadow)
  const srv = await H.listen(app)
  const users = {
    owner:  { id: 11, role: 'company_owner',  company_id: 7 },
    agent:  { id: 12, role: 'clearing_agent', company_id: 7 },
    clerk:  { id: 13, role: 'clerk',          company_id: 7 },
    admin:  { id: 1,  role: 'super_admin',    company_id: null },
  }
  const call = (method, url, user) => fetch(srv.base + url, {
    method, headers: { 'Content-Type': 'application/json', ...H.auth(user) },
    body: method === 'GET' ? undefined : JSON.stringify({}),
  })

  const targets = [
    ...writes.filter(r => !ALLOWED_UNGUARDED_WRITES[`${r.method} ${r.path}`])
      .map(r => ({ method: r.method, url: '/api/customs/intelligence' + r.path.replace(/:[A-Za-z_]+/g, '1') })),
    { method: 'GET', url: '/api/customs/shadow/stats' },
    { method: 'GET', url: '/api/customs/shadow/mismatches' },
    { method: 'GET', url: '/api/customs/shadow/report' },
  ]

  H.section(`HTTP: ${targets.length} protected endpoints — no token → 401`)
  for (const t of targets) {
    H.fakeDb.reset()
    const r = await call(t.method, t.url, null)
    H.check(r.status === 401 && H.fakeDb.calls.length === 0, `${t.method} ${t.url} → 401, no DB access (got ${r.status}, ${H.fakeDb.calls.length} queries)`)
  }

  H.section('HTTP: invalid / forged token → 401')
  {
    const jwt = require('jsonwebtoken')
    const forged = jwt.sign({ id: 1, role: 'super_admin' }, 'not-the-secret')
    const r = await fetch(srv.base + '/api/customs/intelligence/health/repair', { method: 'POST', headers: { Authorization: `Bearer ${forged}` } })
    H.check(r.status === 401, `forged super_admin token on POST /health/repair → 401 (got ${r.status})`)
  }

  for (const who of ['owner', 'agent', 'clerk']) {
    H.section(`HTTP: ${users[who].role} → 403 on every protected endpoint`)
    let all = true, dbTouched = 0, bad = []
    for (const t of targets) {
      H.fakeDb.reset()
      const r = await call(t.method, t.url, users[who])
      if (r.status !== 403) { all = false; bad.push(`${t.method} ${t.url}=${r.status}`) }
      dbTouched += H.fakeDb.appCalls().length
    }
    H.check(all, `${users[who].role}: all ${targets.length} endpoints → 403 ${bad.length ? '(' + bad.join(', ') + ')' : ''}`)
    H.check(dbTouched === 0, `${users[who].role}: rejected requests made 0 application DB queries (made ${dbTouched})`)
  }

  H.section('HTTP: super_admin passes the guard')
  {
    let bad = []
    for (const t of targets) {
      const r = await call(t.method, t.url, users.admin)
      if (r.status === 401 || r.status === 403) bad.push(`${t.method} ${t.url}=${r.status}`)
    }
    H.check(bad.length === 0, `super_admin reaches the handler on all ${targets.length} endpoints ${bad.join(', ')}`)
  }

  H.section('Regression: ordinary users keep read access')
  for (const url of ['/api/customs/intelligence/tariff', '/api/customs/intelligence/si/active',
                     '/api/customs/intelligence/cbca', '/api/customs/intelligence/licences',
                     '/api/customs/intelligence/learning/stats', '/api/customs/intelligence/health']) {
    const r = await call('GET', url, users.owner)
    H.check(r.status === 200, `company_owner GET ${url} → 200 (got ${r.status})`)
  }

  H.section('Knowledge upload: uploader identity comes from the session')
  {
    H.fakeDb.reset()
    const r = await fetch(srv.base + '/api/customs/intelligence/knowledge/documents', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...H.auth(users.admin) },
      body: JSON.stringify({ title: 'Spoof test', uploaded_by: 'ceo@victim.example' }),
    })
    const ins = H.fakeDb.calls.filter(c => /INSERT INTO knowledge_documents/i.test(c.sql)).pop()
    const tl  = H.fakeDb.calls.filter(c => /knowledge_timeline|timeline/i.test(c.sql) && /INSERT/i.test(c.sql)).pop()
    H.check(r.status !== 401 && r.status !== 403, `super_admin upload accepted by guard (got ${r.status})`)
    const dbEmail = H.fakeDb.users.get(users.admin.id).email   // identity now comes from the users table
    H.check(ins && ins.params.includes(dbEmail) && !ins.params.includes('ceo@victim.example'),
      'knowledge_documents.uploaded_by = authenticated email, body value ignored')
    H.check(!tl || !JSON.stringify(tl.params).includes('ceo@victim.example'), 'timeline actor is not the spoofed body value')
  }

  await srv.close()
  process.exitCode = H.summary('Authorization') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exit(1) })
