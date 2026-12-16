'use strict'
/**
 * C6 hardening: password-reset attempt limiting and debug endpoints.
 * Run: node tests/security/hardening.test.js   (from server/)
 */
process.env.RESET_ATTEMPT_LIMIT_MAX = '10'
const H = require('./_harness')
const express = require('express')

;(async () => {
  const app = express()
  app.use(express.json())
  app.use('/api/auth', require(H.R('routes', 'auth.js')))
  const srv = await H.listen(app)
  const reset = email => fetch(srv.base + '/api/auth/reset-password', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code: 'ABC123', password: 'NewPassw0rd!', confirm_password: 'NewPassw0rd!' }),
  })

  H.section('Password reset: per-account attempt limit')
  const statuses = []
  for (let i = 0; i < 11; i++) statuses.push((await reset('victim@agency.example')).status)
  H.check(statuses.slice(0, 10).every(s => s !== 429), `first 10 attempts are processed (${statuses.slice(0, 10).join(',')})`)
  H.check(statuses[10] === 429, `11th attempt for the same account → 429 (got ${statuses[10]})`)
  H.check((await reset('VICTIM@agency.example ')).status === 429, 'case/whitespace variants of the same email share the limit')
  H.check((await reset('someone.else@agency.example')).status !== 429, 'a different account is not affected')

  H.section('Debug endpoints hidden outside development')
  H.check((await fetch(srv.base + '/api/auth/test')).status === 200, 'GET /api/auth/test available in NODE_ENV=test')
  const prev = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  H.check((await fetch(srv.base + '/api/auth/test')).status === 404, 'GET /api/auth/test → 404 in production')
  delete process.env.NODE_ENV
  H.check((await fetch(srv.base + '/api/auth/test')).status === 404, 'GET /api/auth/test → 404 when NODE_ENV is unset')
  process.env.NODE_ENV = prev

  await srv.close()
  process.exitCode = H.summary('Hardening (C6)') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
