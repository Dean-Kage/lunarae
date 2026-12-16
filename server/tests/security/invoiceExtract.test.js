'use strict'
/**
 * Invoice extraction: authentication + per-user rate limiting.
 * Run: node tests/security/invoiceExtract.test.js   (from server/)
 */
process.env.INVOICE_EXTRACT_RATE_LIMIT_MAX = '3'   // small limit so the test is fast
const H = require('./_harness')
const fs = require('fs')
const path = require('path')
const express = require('express')

const UPLOADS = path.join(H.R('invoice'), '..', '..', 'uploads')
const countUploads = () => (fs.existsSync(UPLOADS) ? fs.readdirSync(UPLOADS).length : 0)
const CSV = 'Description,Qty,Unit Price,Amount\nSamsung Galaxy A15 smartphones,40,145.00,5800.00\nLED bulbs,500,0.55,275.00\n'

;(async () => {
  const limiters = require(H.R('middleware', 'rateLimiter.js'))
  const invoiceRoutes = require(H.R('invoice', 'invoiceRoutes.js'))
  const app = express()
  app.use(express.json())
  app.use('/api/invoice', invoiceRoutes)
  // Stand-in for the legacy /api/extract route, which keeps using extractLimiter.
  app.post('/api/extract-legacy', limiters.extractLimiter, (req, res) => res.json({ ok: true }))
  const srv = await H.listen(app)
  const uploadsAtStart = countUploads()

  const upload = (user, name = 'invoice.csv') => {
    const fd = new FormData()
    fd.append('file', new Blob([CSV], { type: 'text/csv' }), name)
    return fetch(srv.base + '/api/invoice/extract', { method: 'POST', headers: H.auth(user), body: fd })
  }
  const userA = { id: 41, role: 'company_owner', company_id: 7 }
  const userB = { id: 42, role: 'clearing_agent', company_id: 9 }

  H.section('Limiter configuration')
  H.check(typeof limiters.invoiceExtractLimiter === 'function', 'invoiceExtractLimiter is exported')
  H.check(limiters.invoiceExtractLimiter !== limiters.extractLimiter, 'invoiceExtractLimiter is a separate limiter (own budget)')
  const route = invoiceRoutes.stack.find(l => l.route && l.route.path === '/extract')
  const chain = route.route.stack.map(s => s.handle)
  H.check(chain[0] === H.verify, 'route order: verify is first')
  H.check(chain[1] === limiters.invoiceExtractLimiter, 'route order: invoiceExtractLimiter is second (before multer)')

  H.section('Authentication is required, and checked before the upload is processed')
  {
    const before = countUploads()
    const r = await upload(null)
    H.check(r.status === 401, `no token → 401 (got ${r.status})`)
    H.check(countUploads() === before, 'no file written to uploads/ for the rejected request')
    const forged = require('jsonwebtoken').sign({ id: 41, role: 'company_owner' }, 'wrong-secret')
    const r2 = await fetch(srv.base + '/api/invoice/extract', { method: 'POST', headers: { Authorization: `Bearer ${forged}` }, body: (() => { const f = new FormData(); f.append('file', new Blob([CSV]), 'x.csv'); return f })() })
    H.check(r2.status === 401, `forged token → 401 (got ${r2.status})`)
    H.check(countUploads() === before, 'no file written for the forged-token request')
  }

  H.section('Authenticated extraction works (limit = 3 per user per window)')
  for (let i = 1; i <= 3; i++) {
    const r = await upload(userA)
    const j = await r.json().catch(() => ({}))
    H.check(r.status === 200 && /Samsung/.test(j.text || ''), `user A request ${i} → 200 with extracted text (got ${r.status})`)
    if (i === 1) H.check(r.headers.get('ratelimit-limit') === '3' || /limit=3/.test(r.headers.get('ratelimit') || ''), 'RateLimit headers report the per-user limit')
  }

  H.section('Per-user limit enforced before upload processing')
  {
    const before = countUploads()
    const r = await upload(userA)
    const j = await r.json().catch(() => ({}))
    H.check(r.status === 429, `user A request 4 → 429 (got ${r.status})`)
    H.check(/limit/i.test(j.error || ''), 'limit message is returned as JSON error')
    H.check(countUploads() === before, 'no file written to uploads/ for the rate-limited request')
  }

  H.section('Budgets are isolated')
  {
    const rb = await upload(userB)
    H.check(rb.status === 200, `user B is unaffected by user A's limit → 200 (got ${rb.status})`)
    const rl = await fetch(srv.base + '/api/extract-legacy', { method: 'POST' })
    H.check(rl.status === 200, `extractLimiter (/api/extract) budget not consumed by invoice extraction → 200 (got ${rl.status})`)
    const rNoAuth = await upload(null)
    H.check(rNoAuth.status === 401, 'unauthenticated request after exhaustion still gets 401 (auth checked first)')
  }

  H.section('Uploaded temp files are cleaned up')
  H.check(countUploads() === uploadsAtStart, `no temp files left behind by this test (uploads/ ${uploadsAtStart} → ${countUploads()})`)

  await srv.close()
  process.exitCode = H.summary('Invoice extraction auth + rate limit') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
