'use strict'
/**
 * Shared harness for the security regression tests.
 *
 * - Never touches a real database: `server/db.js` is replaced in the require
 *   cache with an in-memory fake BEFORE any route module is loaded (the real
 *   db.js opens a MySQL connection as soon as it is required).
 * - Wraps `requireRole` so each middleware it creates is tagged with its roles;
 *   behaviour is unchanged (it delegates to the real implementation).
 * - Starts real Express apps on an ephemeral localhost port and uses Node's
 *   built-in fetch — no extra dependencies.
 */
const path = require('path')

process.env.NODE_ENV   = 'test'
// >= 32 chars and not a placeholder, so config/jwtConfig accepts it.
process.env.JWT_SECRET = 'security-test-secret-7f3a9c1e5b2d8f4a6c0e9b7d3f1a5c8e'

const SERVER = path.resolve(__dirname, '..', '..')
const R = (...p) => path.join(SERVER, ...p)

// ── Fake database ────────────────────────────────────────────────────────────
// Emulates just enough SQL for the `worksheets` table to make tenant
// predicates observable: a statement WITHOUT `company_id = ?` matches the row
// by id alone (the vulnerable behaviour); WITH it, the company must match too.
const fakeDb = {
  calls: [],
  mutations: [],
  worksheets: [],
  users: new Map(),          // id -> { id, email, full_name, role, status, company_id, google_id }
  usersDown: false,          // simulate the database being unreachable for user lookups
  reset() { this.calls = []; this.mutations = [] },
  // Queries made by the application, excluding the per-request current-user lookup
  // done by middleware/auth.js.
  appCalls() { return this.calls.filter(c => !/FROM users WHERE id = \? LIMIT 1/i.test(c.sql)) },
  hooks: [],                 // per-test emulation: (sql, params) => result | undefined
  async query(sql, params = []) {
    const s = String(sql)
    this.calls.push({ sql: s, params })
    for (const h of this.hooks) { const r = h(s, params); if (r !== undefined) return r }
    if (/\bFROM users\b/i.test(s) && /^\s*SELECT/i.test(s)) {
      if (this.usersDown) { const e = new Error('connect ECONNREFUSED'); e.code = 'ECONNREFUSED'; throw e }
      const all = [...this.users.values()]
      let hits = []
      if (/google_id = \? OR u\.email = \?/i.test(s)) {
        hits = all.filter(u => (u.google_id && u.google_id === params[0]) || u.email === params[1])
      } else if (/WHERE id = \?/i.test(s)) {
        hits = all.filter(u => String(u.id) === String(params[0]))
      }
      return [hits.map(u => ({ ...u })), []]
    }
    if (/\bworksheets\b/i.test(s) && !/^\s*INSERT/i.test(s)) {
      const scoped = /company_id\s*=\s*\?/i.test(s)
      // Route params arrive as strings ('101'); compare loosely like MySQL does.
      const has = v => params.some(p => p != null && v != null && String(p) === String(v))
      const hits = this.worksheets.filter(r => has(r.id) && (!scoped || has(r.company_id)))
      if (/^\s*(UPDATE|DELETE)/i.test(s)) {
        if (hits.length) this.mutations.push({ sql: s, params, ids: hits.map(h => h.id) })
        return [{ affectedRows: hits.length }, []]
      }
      return [hits.map(h => ({ ...h })), []]
    }
    if (/^\s*INSERT/i.test(s)) return [{ insertId: 1, affectedRows: 1 }, []]
    if (/^\s*(UPDATE|DELETE)/i.test(s)) return [{ affectedRows: 0 }, []]
    return [[], []]
  },
  async execute(sql, params) { return this.query(sql, params) },
  async getConnection() {
    const self = this
    return { query: (...a) => self.query(...a), execute: (...a) => self.query(...a),
             beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} }
  },
}
const install = (file, exports) => {
  const id = require.resolve(R(file))
  require.cache[id] = { id, filename: id, loaded: true, exports }
}
install('db.js', fakeDb)

// ── Tagging requireRole wrapper (delegates to the real middleware) ───────────
const realRequireRole = require(R('middleware', 'requireRole.js'))
function taggedRequireRole(...roles) {
  const mw = realRequireRole(...roles)
  mw._requiredRoles = roles
  return mw
}
install(path.join('middleware', 'requireRole.js'), taggedRequireRole)

const jwt = require('jsonwebtoken')
const verify = require(R('middleware', 'auth.js'))

// Signs a token. Unless register === false, also makes sure the user exists in the
// fake users table as an ACTIVE account with the same role/company (the common case).
function token(user, { register = true } = {}) {
  const claims = { email: `${user.role}.${user.id}@test.local`, full_name: user.role, ...user }
  if (register && !fakeDb.users.has(user.id)) {
    fakeDb.users.set(user.id, { id: user.id, email: claims.email, full_name: claims.full_name,
      role: user.role, status: 'active', company_id: user.company_id ?? null })
  }
  return jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: '5m' })
}
const auth = user => (user ? { Authorization: `Bearer ${token(user)}` } : {})

async function listen(app) {
  return new Promise(resolve => {
    const srv = app.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      resolve({ base: `http://127.0.0.1:${port}`, close: () => new Promise(r => { srv.closeAllConnections?.(); srv.close(r) }) })
    })
  })
}

// ── Minimal assertion/report helpers (same style as existing suites) ─────────
let passed = 0, failed = 0
const failures = []
function check(cond, msg) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`) }
  else { failed++; failures.push(msg); console.log(`  ✗ ${msg}`) }
}
function section(t) { console.log(`\n── ${t} ──`) }
function summary(name) {
  console.log('\n══════════════════════════════════════════════════════')
  console.log(`  ${name}: ${passed} passed, ${failed} failed`)
  failures.forEach(f => console.log(`    • ${f}`))
  console.log('══════════════════════════════════════════════════════\n')
  return failed
}

module.exports = { R, fakeDb, verify, taggedRequireRole, token, auth, listen, check, section, summary }
