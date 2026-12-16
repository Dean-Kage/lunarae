'use strict'

const { rateLimit, ipKeyGenerator } = require('express-rate-limit')

const WINDOW = parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000') // 15 min default

function limiter(max, message) {
  return rateLimit({
    windowMs: WINDOW,
    max,
    standardHeaders: true,  // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders:   false,
    message: { error: message || 'Too many requests — please try again later' },
    skipSuccessfulRequests: false,
  })
}

// ── Auth endpoints: 15 attempts per 15 min (brute-force protection) ──────────
const authLimiter = limiter(
  parseInt(process.env.AUTH_RATE_LIMIT_MAX || '15'),
  'Too many login attempts — please wait 15 minutes before trying again'
)

// ── Password reset: 5 requests per 15 min (prevents enumeration + abuse) ─────
const resetLimiter = limiter(
  parseInt(process.env.RESET_RATE_LIMIT_MAX || '5'),
  'Too many password reset requests — please wait before requesting another code'
)

// ── AI proxy: 30 requests per 15 min (cost control) ──────────────────────────
const aiLimiter = limiter(
  parseInt(process.env.AI_RATE_LIMIT_MAX || '30'),
  'AI request limit reached — please wait before making more AI requests'
)

// ── Document extraction: 20 per 15 min ───────────────────────────────────────
const extractLimiter = limiter(20, 'Document extraction limit reached — please wait')

// ── Invoice extraction (/api/invoice/extract): 60 per 15 min PER USER ─────────
// Mounted AFTER `verify`, so every request has req.user. Keyed by user id, not IP:
// the app runs behind the hosting proxy and `trust proxy` is deliberately NOT set
// (the proxy topology is unverified), so req.ip may be the proxy's address and an
// IP key could put every user in one bucket. Own store — does not share a budget
// with extractLimiter (/api/extract).
const invoiceExtractLimiter = rateLimit({
  windowMs: WINDOW,
  max: parseInt(process.env.INVOICE_EXTRACT_RATE_LIMIT_MAX || '60'),
  standardHeaders: true,
  legacyHeaders:   false,
  message: { error: 'Invoice extraction limit reached — please wait a few minutes and try again' },
  // Fallback only if mounted without verify by mistake: IPv6-safe per-IP key.
  keyGenerator: (req) => (req.user && req.user.id != null ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip || '')}`),
})

// ── Per-user limiter factory (use AFTER verify) ──────────────────────────────
function perUserLimiter(max, message) {
  return rateLimit({
    windowMs: WINDOW,
    max,
    standardHeaders: true,
    legacyHeaders:   false,
    message: { error: message },
    keyGenerator: (req) => (req.user && req.user.id != null ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip || '')}`),
  })
}

// ── Legacy customs engine (/api/customs/lookup, /calculate, …): 300 per 15 min per user
const customsEngineLimiter = perUserLimiter(
  parseInt(process.env.CUSTOMS_ENGINE_RATE_LIMIT_MAX || '300'),
  'Customs lookup limit reached — please wait a few minutes and try again'
)

// ── Password reset CODE attempts: 10 per 15 min PER EMAIL ─────────────────────
// Keyed on the account being reset, so guessing a 6-character code is bounded
// per account even if req.ip is the hosting proxy's address.
const resetAttemptLimiter = rateLimit({
  windowMs: WINDOW,
  max: parseInt(process.env.RESET_ATTEMPT_LIMIT_MAX || '10'),
  standardHeaders: true,
  legacyHeaders:   false,
  message: { error: 'Too many reset attempts for this account — please wait 15 minutes and request a new code' },
  keyGenerator: (req) => {
    const email = String((req.body && req.body.email) || '').trim().toLowerCase()
    return email ? `reset:${email}` : `ip:${ipKeyGenerator(req.ip || '')}`
  },
})

// ── Payment initiation: 10 per 15 min (prevents duplicate charges) ───────────
const paymentLimiter = limiter(10, 'Payment request limit reached — please wait')

// ── General API: 200 per 15 min ──────────────────────────────────────────────
const generalLimiter = limiter(
  parseInt(process.env.RATE_LIMIT_MAX || '200'),
  'Rate limit exceeded — please slow down'
)

module.exports = {
  authLimiter,
  resetLimiter,
  aiLimiter,
  extractLimiter,
  invoiceExtractLimiter,
  customsEngineLimiter,
  perUserLimiter,
  resetAttemptLimiter,
  paymentLimiter,
  generalLimiter,
}
