'use strict'
/**
 * Single source of truth for the JWT signing secret.
 *
 * Rules (fail closed):
 *  - A secret is acceptable only if it is >= 32 characters and not a known
 *    placeholder.
 *  - If it is missing or weak, the app refuses to start — UNLESS the
 *    environment is explicitly development/test AND ALLOW_INSECURE_DEV_JWT=true,
 *    in which case a clearly-labelled development secret is used with a warning.
 *  - NODE_ENV unset is treated as production (no silent fallback).
 *  - The secret value is never logged.
 */

const MIN_LENGTH = 32
const DEV_SECRET = 'lunarae-insecure-development-secret-DO-NOT-USE-IN-PRODUCTION'
const KNOWN_WEAK = [
  'lunarae-dev-only', 'secret', 'changeme', 'change_me', 'change-me', 'jwt_secret',
  'your_jwt_secret', 'your-jwt-secret', 'your_secret_here', 'replace_me', 'test-secret',
  DEV_SECRET,
]

class JwtConfigError extends Error {}

function assessSecret(secret) {
  if (secret == null || String(secret).trim() === '') return 'JWT_SECRET is not set'
  const s = String(secret)
  if (KNOWN_WEAK.includes(s.toLowerCase())) return 'JWT_SECRET is a known placeholder value'
  if (/^(change|replace|your)[_-]/i.test(s)) return 'JWT_SECRET looks like an unedited placeholder'
  if (s.length < MIN_LENGTH) return `JWT_SECRET is shorter than ${MIN_LENGTH} characters`
  if (new Set(s).size < 8) return 'JWT_SECRET has too little variety (fewer than 8 distinct characters)'
  return null
}

function isExplicitDev(env) {
  return ['development', 'test'].includes(String(env.NODE_ENV || '').toLowerCase()) &&
         String(env.ALLOW_INSECURE_DEV_JWT || '').toLowerCase() === 'true'
}

/** Returns the secret to use, or throws JwtConfigError. Never returns a fallback silently. */
function resolveJwtSecret(env = process.env) {
  const problem = assessSecret(env.JWT_SECRET)
  if (!problem) return env.JWT_SECRET
  if (isExplicitDev(env)) return DEV_SECRET
  throw new JwtConfigError(
    `${problem}. Set a random JWT_SECRET of at least ${MIN_LENGTH} characters ` +
    `(e.g. node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"). ` +
    `For local development only you may set NODE_ENV=development and ALLOW_INSECURE_DEV_JWT=true.`)
}

let cached = null
/** Secret for jwt.sign / jwt.verify. Resolved once; throws if misconfigured. */
function getJwtSecret() {
  if (cached === null) cached = resolveJwtSecret(process.env)
  return cached
}

/** Call at startup, before the server listens. Exits the process on misconfiguration. */
function assertJwtConfigOrExit(env = process.env, exit = code => process.exit(code)) {
  try {
    const s = resolveJwtSecret(env)
    if (s === DEV_SECRET) {
      console.warn('⚠  JWT: using the INSECURE development secret (ALLOW_INSECURE_DEV_JWT=true). Never use this in production.')
    }
    return true
  } catch (e) {
    console.error(`\n✗  FATAL: ${e.message}\n   Refusing to start.\n`)
    exit(1)
    return false
  }
}

const JWT_EXPIRES = () => process.env.JWT_EXPIRES || '7d'

module.exports = { getJwtSecret, resolveJwtSecret, assessSecret, assertJwtConfigOrExit, JWT_EXPIRES,
                   JwtConfigError, MIN_LENGTH, _resetForTests: () => { cached = null } }
