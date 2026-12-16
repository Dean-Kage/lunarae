'use strict'
/**
 * Tenant-isolation regression tests — /api/worksheets.
 * A user from company B must not read, change, delete, export or apply a
 * review to company A's worksheet; and every worksheet SQL statement in
 * routes/worksheets.js must carry a company_id predicate.
 * Run: node tests/security/worksheetTenant.test.js   (from server/)
 */
const H = require('./_harness')
const fs = require('fs')
const express = require('express')

const WS_ID = 101, COMPANY_A = 7, COMPANY_B = 9

;(async () => {
  const worksheets = require(H.R('routes', 'worksheets.js'))
  const app = express()
  app.use(express.json())
  app.use('/api/worksheets', worksheets)
  const srv = await H.listen(app)

  const owner    = { id: 21, role: 'company_owner', company_id: COMPANY_A }
  const outsider = { id: 31, role: 'company_owner', company_id: COMPANY_B }
  const seed = () => {
    H.fakeDb.worksheets = [{ id: WS_ID, company_id: COMPANY_A, user_id: 21, status: 'reviewed', title: 'A secret',
      line_items: JSON.stringify([{ description: 'x', hs_code: '8517.13.00' }]), exchange_rate: 0, total_payable_usd: 10 }]
    H.fakeDb.reset()
  }
  const call = (method, url, user, body) => fetch(srv.base + url, {
    method, headers: { 'Content-Type': 'application/json', ...H.auth(user) },
    body: body ? JSON.stringify(body) : undefined,
  })

  H.section('Sanity: the owning company can read its worksheet')
  seed()
  {
    const r = await call('GET', `/api/worksheets/${WS_ID}`, owner)
    H.check(r.status === 200, `owner GET /api/worksheets/${WS_ID} → 200 (got ${r.status})`)
  }

  H.section('Cross-company access is rejected and nothing is mutated')
  const cases = [
    ['GET',    `/api/worksheets/${WS_ID}`,              null,                                'get'],
    ['PUT',    `/api/worksheets/${WS_ID}`,              { title: 'pwned' },                  'update'],
    ['DELETE', `/api/worksheets/${WS_ID}`,              null,                                'delete'],
    ['GET',    `/api/worksheets/${WS_ID}/export`,       null,                                'XLSX export'],
    ['POST',   `/api/worksheets/${WS_ID}/export/xml`,   {},                                  'XML export'],
    ['POST',   `/api/worksheets/${WS_ID}/apply-review`, { review_id: 5, line_index: 0 },     'apply-review'],
  ]
  for (const [m, url, body, label] of cases) {
    seed()
    const r = await call(m, url, outsider, body)
    const text = await r.text()
    H.check(r.status === 404, `${label}: company B → 404 (got ${r.status})`)
    H.check(H.fakeDb.mutations.length === 0, `${label}: company A's row not updated/deleted (${H.fakeDb.mutations.length} mutations)`)
    H.check(!text.includes('A secret'), `${label}: response does not leak company A data`)
  }

  H.section('Unauthenticated access is rejected')
  for (const [m, url, body, label] of cases) {
    seed()
    const r = await call(m, url, null, body)
    H.check(r.status === 401 && H.fakeDb.calls.length === 0, `${label}: no token → 401, no DB access (got ${r.status})`)
  }

  H.section('Static: every worksheet SQL statement is company-scoped')
  {
    const src = fs.readFileSync(H.R('routes', 'worksheets.js'), 'utf8')
    // String/template literals that touch the worksheets table.
    const lits = [...src.matchAll(/(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g)].map(m => m[2])
      .filter(s => /\b(SELECT|UPDATE|DELETE)\b[\s\S]*\bworksheets\b|\bUPDATE\s+worksheets\b|\bDELETE\s+FROM\s+worksheets\b/i.test(s))
      .filter(s => /\bWHERE\b/i.test(s))
    // The list/count queries build WHERE from a `conds` array; accept them only if
    // that array is seeded with the company predicate.
    const condsSeeded = /const conds\s*=\s*\['w\.company_id = \?'\]/.test(src)
    const unscoped = lits.filter(s => !/company_id\s*=\s*\?/i.test(s) && !(condsSeeded && /\$\{conds\.join/.test(s)))
    H.check(condsSeeded, 'list/count queries: conds array starts with w.company_id = ?')
    H.check(lits.length >= 15, `found ${lits.length} worksheet SQL statements with WHERE`)
    H.check(unscoped.length === 0, `all are scoped by company_id ${unscoped.length ? '— UNSCOPED: ' + unscoped.map(s => s.replace(/\s+/g, ' ').slice(0, 70)).join(' | ') : ''}`)
  }

  await srv.close()
  process.exitCode = H.summary('Worksheet tenant isolation') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exit(1) })
