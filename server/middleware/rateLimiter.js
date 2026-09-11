'use strict'

const { rateLimit } = require('express-rate-limit')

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
  paymentLimiter,
  generalLimiter,
}
