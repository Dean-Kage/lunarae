'use strict'
/**
 * C1 + C2: JWT secret configuration and current-user authorization.
 * Run: node tests/security/sessionAuth.test.js   (from server/)
 */
const H = require('./_harness')
const path = require('path')
const { spawnSync } = require('child_process')
const express = require('express')

// Stub Google verification (no network). The payload is set per test.
let googlePayload = null
const gal = require.resolve('google-auth-library', { paths: [H.R('routes')] })
require.cache[gal] = { id: gal, filename: gal, loaded: true, exports: {
  OAuth2Client: class { async verifyIdToken() { return { getPayload: () => googlePayload } } },
} }
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com'

;(async () => {
  const cfg = require(H.R('config', 'jwtConfig.js'))
  const STRONG = 'a8F3kq9Zp2Lw7Xv4Rt6Yh1Nm5Bc0Dg8Ej3Su7Ko2Iw9'

  H.section('C1: JWT secret rules (config/jwtConfig.js)')
  const throws = env => { try { cfg.resolveJwtSecret(env); return false } catch (e) { return e instanceof cfg.JwtConfigError } }
  H.check(throws({ NODE_ENV: 'production' }), 'production + missing secret → refuses')
  H.check(throws({}), 'NODE_ENV unset + missing secret → refuses (treated as production)')
  H.check(throws({ NODE_ENV: 'production', JWT_SECRET: '' }), 'empty secret → refuses')
  H.check(throws({ NODE_ENV: 'production', JWT_SECRET: 'lunarae-dev-only' }), "old fallback 'lunarae-dev-only' → refuses")
  H.check(throws({ NODE_ENV: 'production', JWT_SECRET: 'change_me_to_a_long_random_string_please' }), 'placeholder-looking secret → refuses')
  H.check(throws({ NODE_ENV: 'production', JWT_SECRET: 'Sh0rtButRandom!' }), 'secret shorter than 32 chars → refuses')
  H.check(throws({ NODE_ENV: 'production', JWT_SECRET: 'a'.repeat(40) }), 'low-variety secret → refuses')
  H.check(throws({ NODE_ENV: 'development' }), 'development without explicit opt-in → refuses')
  H.check(throws({ NODE_ENV: 'production', ALLOW_INSECURE_DEV_JWT: 'true' }), 'opt-in flag is ignored in production')
  H.check(cfg.resolveJwtSecret({ NODE_ENV: 'development', ALLOW_INSECURE_DEV_JWT: 'true' }).includes('DO-NOT-USE-IN-PRODUCTION'),
    'development + ALLOW_INSECURE_DEV_JWT=true → clearly-labelled dev secret')
  H.check(cfg.resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: STRONG }) === STRONG, 'strong secret → accepted as-is')
  {
    let code = null; const logs = []; const orig = console.error
    console.error = (...a) => logs.push(a.join(' '))
    cfg.assertJwtConfigOrExit({ NODE_ENV: 'production', JWT_SECRET: 'Sh0rtButRandom!' }, c => { code = c })
    console.error = orig
    H.check(code === 1, 'assertJwtConfigOrExit exits with code 1 on a weak secret')
    H.check(!logs.join(' ').includes('Sh0rtButRandom!'), 'the secret value is never written to logs')
  }

  H.section('C1: the real server refuses to start without a safe secret')
  for (const [label, secret] of [['missing', ''], ['weak', 'lunarae-dev-only']]) {
    const r = spawnSync(process.execPath, ['index.js'], {
      cwd: H.R(), timeout: 30000, encoding: 'utf8',
      // dotenv never overrides variables that are already set (even to ''), so
      // the developer's .env cannot supply a secret here. DB points nowhere.
      env: { ...process.env, JWT_SECRET: secret, NODE_ENV: 'production', PORT: '0',
             DB_HOST: '127.0.0.1', DB_PORT: '1', OPENROUTER_API_KEY: '' },
    })
    const out = (r.stdout || '') + (r.stderr || '')
    H.check(r.status === 1, `${label} secret: process exits with code 1 (got ${r.status}${r.error ? ', ' + r.error.code : ''})`)
    H.check(/Refusing to start/.test(out) && !/server running/i.test(out), `${label} secret: refuses before listening`)
    H.check(!secret || !out.includes(secret), `${label} secret: value not echoed`)
  }

  // ── C2: current-user authorization ────────────────────────────────────────
  const intelligence = require(H.R('customs', 'intelligence', 'intelligenceRoutes.js'))
  const worksheets   = require(H.R('routes', 'worksheets.js'))
  const sso          = require(H.R('routes', 'sso.js'))
  const app = express()
  app.use(express.json())
  app.use('/api/customs/intelligence', intelligence)
  app.use('/api/worksheets', worksheets)
  app.use('/api/auth/sso', sso)
  const srv = await H.listen(app)
  const call = (method, url, tok, body) => fetch(srv.base + url, {
    method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })

  H.section('C2: suspended / inactive / deleted accounts')
  {
    const u = { id: 501, role: 'company_owner', company_id: 7 }
    const t = H.token(u)
    H.check((await call('GET', '/api/customs/intelligence/tariff', t)).status === 200, 'active user → 200 (baseline)')
    H.fakeDb.users.get(501).status = 'suspended'
    H.check((await call('GET', '/api/customs/intelligence/tariff', t)).status === 401, 'same token after suspension → 401 immediately')
    H.fakeDb.users.get(501).status = 'inactive'
    H.check((await call('GET', '/api/customs/intelligence/tariff', t)).status === 401, 'inactive account → 401')
    H.fakeDb.users.delete(501)
    H.check((await call('GET', '/api/customs/intelligence/tariff', t)).status === 401, 'deleted account → 401')
  }

  H.section('C2: demoted super admin loses admin rights immediately')
  {
    const u = { id: 502, role: 'super_admin', company_id: null }
    const t = H.token(u)
    const r1 = await call('POST', '/api/customs/intelligence/health/repair', t)
    H.check(r1.status !== 401 && r1.status !== 403, `super_admin passes the admin guard (got ${r1.status})`)
    H.fakeDb.users.get(502).role = 'company_owner'
    H.fakeDb.reset()
    const r2 = await call('POST', '/api/customs/intelligence/health/repair', t)
    H.check(r2.status === 403, `token still says super_admin, DB says company_owner → 403 (got ${r2.status})`)
    H.check(H.fakeDb.appCalls().length === 0, 'repair handler never ran for the demoted user')
  }

  H.section('C2: reassigned user cannot reach the old company')
  {
    H.fakeDb.worksheets = [{ id: 701, company_id: 7, user_id: 503, status: 'draft', title: 'Old company data', line_items: '[]' }]
    const u = { id: 503, role: 'clearing_agent', company_id: 7 }
    const t = H.token(u)
    H.check((await call('GET', '/api/worksheets/701', t)).status === 200, 'while in company 7 → can read company 7 worksheet')
    H.fakeDb.users.get(503).company_id = 9
    const r = await call('GET', '/api/worksheets/701', t)
    const txt = await r.text()
    H.check(r.status === 404 && !txt.includes('Old company data'), `moved to company 9 (token still says 7) → 404, no data (got ${r.status})`)
  }

  H.section('C2: database unavailable → fail closed')
  {
    const t = H.token({ id: 504, role: 'super_admin', company_id: null })
    H.fakeDb.usersDown = true; H.fakeDb.reset()
    const r = await call('POST', '/api/customs/intelligence/health/repair', t)
    const r2 = await call('GET', '/api/worksheets/701', t)
    H.fakeDb.usersDown = false
    H.check(r.status === 503 && r2.status === 503, `protected routes refused with 503 (got ${r.status}, ${r2.status})`)
    H.check(H.fakeDb.appCalls().length === 0, 'no handler ran while authorization was unverifiable')
  }

  H.section('C2: normal active users keep working; bad tokens rejected')
  {
    const t = H.token({ id: 505, role: 'clerk', company_id: 7 })
    for (const url of ['/api/customs/intelligence/tariff', '/api/customs/intelligence/cbca', '/api/customs/intelligence/health'])
      H.check((await call('GET', url, t)).status === 200, `clerk GET ${url} → 200`)
    H.check((await call('GET', '/api/customs/intelligence/tariff', null)).status === 401, 'no token → 401')
    const jwt = require('jsonwebtoken')
    H.check((await call('GET', '/api/customs/intelligence/tariff', jwt.sign({ id: 505 }, 'wrong-secret-wrong-secret-wrong-secret'))).status === 401, 'token signed with another secret → 401')
    H.check((await call('GET', '/api/customs/intelligence/tariff', jwt.sign({ role: 'super_admin' }, process.env.JWT_SECRET))).status === 401, 'valid signature but no user id → 401')
  }

  H.section('C2: Google SSO refuses suspended accounts')
  {
    H.fakeDb.users.set(601, { id: 601, email: 'blocked@agency.example', full_name: 'Blocked', role: 'clearing_agent', status: 'suspended', company_id: 7, google_id: 'g-601' })
    googlePayload = { sub: 'g-601', email: 'blocked@agency.example', email_verified: true, name: 'Blocked' }
    H.fakeDb.reset()
    const r = await fetch(srv.base + '/api/auth/sso/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: 'x' }) })
    const setCookie = r.headers.get('set-cookie') || ''
    H.check(r.status === 403, `suspended Google user → 403 (got ${r.status})`)
    H.check(!/lunarae_token=/.test(setCookie), 'no session cookie issued')
    H.check(!H.fakeDb.calls.some(c => /^\s*UPDATE users/i.test(c.sql)), 'no account changes made (no google_id link / last_login update)')
    H.fakeDb.users.set(602, { id: 602, email: 'ok@agency.example', full_name: 'Ok', role: 'clearing_agent', status: 'active', company_id: 7, google_id: 'g-602' })
    googlePayload = { sub: 'g-602', email: 'ok@agency.example', email_verified: true, name: 'Ok' }
    const r2 = await fetch(srv.base + '/api/auth/sso/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: 'x' }) })
    H.check(r2.status === 200 && /lunarae_token=/.test(r2.headers.get('set-cookie') || ''), `active Google user still signs in with a session cookie (got ${r2.status})`)
  }

  H.section('Google sign-up makes the company creator its owner (2026-11-25)')
  {
    // Emulate the member/owner count for a company from the fake users table.
    const countHook = (s, p) => {
      if (!/COUNT\(\*\) AS members/.test(s)) return undefined
      const us = [...H.fakeDb.users.values()].filter(u => String(u.company_id) === String(p[0]))
      return [[{ members: us.length, owners: us.filter(u => u.role === 'company_owner').length }], []]
    }
    const roleHook = (s, p) => {
      if (!/UPDATE users SET role = 'company_owner' WHERE id = \?/.test(s)) return undefined
      const u = H.fakeDb.users.get(Number(p[0])); if (u && u.role === 'clearing_agent') u.role = 'company_owner'
      return [{ affectedRows: u ? 1 : 0 }, []]
    }
    H.fakeDb.hooks.push(countHook, roleHook)
    const google = async (sub, email) => {
      googlePayload = { sub, email, email_verified: true, name: 'Test' }
      H.fakeDb.reset()
      return fetch(srv.base + '/api/auth/sso/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: 'x' }) })
    }

    // New Google user → INSERT uses company_owner
    let r = await google('g-new-1', 'founder@newagency.example')
    const ins = H.fakeDb.calls.find(c => /INSERT INTO users/i.test(c.sql))
    H.check(ins && /'company_owner'/.test(ins.sql) && !/'clearing_agent'/.test(ins.sql), 'new Google sign-up creates the user as company_owner of their new company')

    // Existing account from the old bug: sole member, no owner → promoted
    H.fakeDb.users.set(701, { id: 701, email: 'solo@agency.example', full_name: 'Solo', role: 'clearing_agent', status: 'active', company_id: 70, google_id: 'g-701' })
    r = await google('g-701', 'solo@agency.example')
    H.check(r.status === 200 && H.fakeDb.users.get(701).role === 'company_owner', `sole member of an owner-less company is promoted to company_owner (got ${H.fakeDb.users.get(701).role})`)

    // Invited agent in a company that has an owner → NOT promoted
    H.fakeDb.users.set(801, { id: 801, email: 'boss@firm.example', full_name: 'Boss', role: 'company_owner', status: 'active', company_id: 80 })
    H.fakeDb.users.set(802, { id: 802, email: 'agent@firm.example', full_name: 'Agent', role: 'clearing_agent', status: 'active', company_id: 80, google_id: 'g-802' })
    r = await google('g-802', 'agent@firm.example')
    H.check(r.status === 200 && H.fakeDb.users.get(802).role === 'clearing_agent' && !H.fakeDb.calls.some(c => /SET role = 'company_owner'/.test(c.sql)), 'invited agent in a company with an owner stays clearing_agent')

    // Two agents, no owner (unusual) → NOT promoted: only a sole member is
    H.fakeDb.users.set(901, { id: 901, email: 'a1@x.example', full_name: 'A1', role: 'clearing_agent', status: 'active', company_id: 90, google_id: 'g-901' })
    H.fakeDb.users.set(902, { id: 902, email: 'a2@x.example', full_name: 'A2', role: 'clearing_agent', status: 'active', company_id: 90 })
    r = await google('g-901', 'a1@x.example')
    H.check(r.status === 200 && H.fakeDb.users.get(901).role === 'clearing_agent', 'a member of a multi-person company is never promoted automatically')
    H.fakeDb.hooks = H.fakeDb.hooks.filter(h => h !== countHook && h !== roleHook)
  }

  await srv.close()
  process.exitCode = H.summary('Session auth (C1 + C2)') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
