'use strict'
/**
 * Terms and Conditions acceptance (2026-12-17).
 *  - sign-up without ticking "I agree" → 400, nothing written
 *  - /me, login responses carry terms_accepted + terms_version
 *  - POST /accept-terms: signed in only, needs the tick AND the current version, records it once
 *  - fail-open: table missing (migration 0015 not applied) → nobody is blocked
 * Run: node tests/platform/terms.test.js   (from server/)
 */
const H = require('../security/_harness')
const T = require('../../terms/terms')
const express = require('express')
const cookieParser = require('cookie-parser')
const { check, section, fakeDb } = H

function termsDb({ broken = false } = {}) {
  const rows = []
  return {
    rows,
    async query(sql, p) {
      if (broken) { const e = new Error("Table 'x.terms_acceptances' doesn't exist"); e.code = 'ER_NO_SUCH_TABLE'; throw e }
      if (/^SELECT id FROM terms_acceptances/.test(sql)) return [rows.filter(r => r.user_id === p[0] && r.terms_version === p[1])]
      if (/^INSERT IGNORE INTO terms_acceptances/.test(sql)) { if (!rows.some(r => r.user_id === p[0] && r.terms_version === p[1])) rows.push({ user_id: p[0], terms_version: p[1], ip: p[2], ua: p[3] }); return [{}] }
      throw new Error('unexpected ' + sql)
    },
  }
}

;(async () => {
  section('Service')
  {
    const db = termsDb()
    check((await T.termsStatus(db, 5)).accepted === false, 'new user has not accepted')
    check(await T.recordAcceptance(db, 5, { ip: '1.2.3.4', headers: { 'user-agent': 'UA' } }), 'acceptance recorded')
    await T.recordAcceptance(db, 5, null)
    check(db.rows.length === 1 && db.rows[0].ip === '1.2.3.4' && db.rows[0].terms_version === T.TERMS_VERSION, 'stored once, with version, IP and browser')
    check((await T.termsStatus(db, 5)).accepted === true, 'now accepted')
    const u = await T.withTerms(db, { id: 5, email: 'a@b.c' })
    check(u.terms_accepted === true && u.terms_version === T.TERMS_VERSION && u.email === 'a@b.c', 'withTerms adds the flags and keeps the user')
    db.rows[0].terms_version = '2000-01-01'
    check((await T.termsStatus(db, 5)).accepted === false, 'agreeing to an older version does not count (new terms → asked again)')
    const off = await T.termsStatus(termsDb({ broken: true }), 5)
    check(off.accepted === true && off.unavailable === true, 'table missing → not blocked (fail-open)')
    check(!(await T.recordAcceptance(termsDb({ broken: true }), 5)), 'table missing → record returns false, no crash')
    check(T.isAgreed(true) && T.isAgreed('on') && !T.isAgreed(false) && !T.isAgreed(undefined) && !T.isAgreed('no'), 'tick values understood')
  }

  section('HTTP (routes/auth.js)')
  {
    // Emulate just the queries these routes make, on the harness fake db
    const accepted = []
    fakeDb.hooks.push((sql, p) => {
      if (/^SELECT id FROM terms_acceptances/.test(sql)) return [accepted.filter(r => r.user_id === p[0] && r.v === p[1]), []]
      if (/^INSERT IGNORE INTO terms_acceptances/.test(sql)) { accepted.push({ user_id: p[0], v: p[1] }); return [{}, []] }
      if (/SELECT u\.\*, c\.company_name FROM users u/.test(sql) && /WHERE u\.id = \?/.test(sql)) {
        const u = fakeDb.users.get(Number(p[0])); return [u ? [{ ...u, company_name: 'Co' }] : [], []]
      }
      return undefined
    })
    const app = express(); app.use(express.json()); app.use(cookieParser())
    app.use('/api/auth', require(H.R('routes', 'auth.js')))
    const srv = await H.listen(app)
    const user = { id: 41, role: 'company_owner', company_id: 9 }
    const post = (p, body, u) => fetch(srv.base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...H.auth(u) }, body: JSON.stringify(body) })
    try {
      fakeDb.reset()
      const r = await post('/api/auth/register', { full_name: 'A B', email: 'ab@example.com', company_name: 'AB', password: 'long-enough-1', confirm_password: 'long-enough-1' })
      const d = await r.json()
      check(r.status === 400 && d.code === 'TERMS_REQUIRED', 'sign-up without ticking → 400 TERMS_REQUIRED')
      check(!fakeDb.calls.some(c => /INSERT INTO (companies|users)/.test(c.sql)), 'nothing was created')

      const me1 = await (await fetch(srv.base + '/api/auth/me', { headers: H.auth(user) })).json()
      check(me1.user && me1.user.terms_accepted === false && me1.user.terms_version === T.TERMS_VERSION, '/me says terms not yet accepted')
      check((await post('/api/auth/accept-terms', { accept_terms: true, version: T.TERMS_VERSION })).status === 401, 'accept-terms signed out → 401')
      check((await post('/api/auth/accept-terms', { accept_terms: false, version: T.TERMS_VERSION }, user)).status === 400, 'without the tick → 400')
      check((await post('/api/auth/accept-terms', { accept_terms: true, version: '1999-01-01' }, user)).status === 400 && accepted.length === 0, 'old version → 400, nothing recorded')
      const ok = await post('/api/auth/accept-terms', { accept_terms: true, version: T.TERMS_VERSION }, user)
      check(ok.status === 200 && accepted.length === 1 && accepted[0].user_id === 41, 'agreeing records it')
      const me2 = await (await fetch(srv.base + '/api/auth/me', { headers: H.auth(user) })).json()
      check(me2.user.terms_accepted === true, '/me now says accepted')
    } finally { await srv.close() }
  }

  process.exitCode = H.summary('Terms acceptance') ? 1 : 0
})()
