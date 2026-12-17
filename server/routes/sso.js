'use strict'

const { withType, setCompanyType } = require('../utils/companyType')
const Terms = require('../terms/terms')
const router = require('express').Router()
const { OAuth2Client } = require('google-auth-library')
const bcrypt = require('bcryptjs')
const crypto = require('crypto')
const jwt    = require('jsonwebtoken')
const { getJwtSecret, JWT_EXPIRES } = require('../config/jwtConfig')
const db     = require('../db')
const { authLimiter } = require('../middleware/rateLimiter')
const audit  = require('../middleware/audit')

// Lazy Google OAuth2 client — only created when GOOGLE_CLIENT_ID is present.
// Returns 503 gracefully when unconfigured so the rest of Lunarae works unchanged.
let _googleClient = null
function getGoogleClient() {
  if (_googleClient) return _googleClient
  const clientId = process.env.GOOGLE_CLIENT_ID
  if (!clientId) throw new Error('GOOGLE_CLIENT_ID is not set')
  _googleClient = new OAuth2Client(clientId)
  return _googleClient
}

const IS_PROD = process.env.NODE_ENV === 'production'
const COOKIE_OPTS = {
  httpOnly: true,
  secure:   IS_PROD,
  sameSite: IS_PROD ? 'strict' : 'lax',
  maxAge:   7 * 24 * 60 * 60 * 1000,
  path:     '/',
}

function makeToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role,
      company_id: user.company_id, full_name: user.full_name },
    getJwtSecret(),
    { expiresIn: JWT_EXPIRES() }
  )
}

function safeUser(u) {
  return {
    id: u.id, full_name: u.full_name, email: u.email,
    phone: u.phone || null, role: u.role, status: u.status,
    company_id: u.company_id, company_name: u.company_name,
    created_at: u.created_at,
  }
}

/* ── POST /api/auth/sso/google ────────────────────────────────────────────────
   Body: { credential: string }  — the signed OIDC ID token from Google Identity Services.

   Flow:
   1. Verify credential cryptographically against Google's public JWKS (server-side).
   2. Extract {sub, email, email_verified, name, picture} from the verified payload.
   3. Find existing Lunarae user (by google_id, then by verified email) OR create new.
   4. Issue Lunarae JWT httpOnly cookie — same mechanism as email/password login.

   Security:
   - No raw profile fields from the client are trusted; every claim comes from Google.
   - GOOGLE_CLIENT_ID is verified as the JWT audience — token for another app is rejected.
   - email_verified must be true.
   - PCM database is never touched.
────────────────────────────────────────────────────────────────────────────────*/
router.post('/google', authLimiter, audit('LOGIN', 'user'), async (req, res) => {
  let googleClient
  try {
    googleClient = getGoogleClient()
  } catch {
    return res.status(503).json({ error: 'Google Sign-In is not configured on this server.' })
  }

  const { credential } = req.body
  if (!credential || typeof credential !== 'string') {
    return res.status(400).json({ error: 'Missing Google credential' })
  }

  // ── 1. Verify ID token against Google's public JWKS ──────────────────────
  let payload
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken:  credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    })
    payload = ticket.getPayload()
  } catch (verifyErr) {
    console.error('[sso/google] token verification failed:', verifyErr.message)
    return res.status(401).json({ error: 'Invalid Google credential' })
  }

  if (!payload || !payload.email) {
    return res.status(401).json({ error: 'Invalid Google credential' })
  }
  if (!payload.email_verified) {
    return res.status(401).json({ error: 'Google account email is not verified' })
  }

  const googleId    = payload.sub
  const email       = payload.email.trim().toLowerCase()
  const displayName = payload.name
    || [payload.given_name, payload.family_name].filter(Boolean).join(' ')
    || email.split('@')[0]
  const picture = payload.picture || null

  try {
    // ── 2. Find existing Lunarae user ────────────────────────────────────────
    // Match by google_id first (returning Google user),
    // then by verified email (existing email/password account linking Google for the first time).
    const [rows] = await db.query(
      `SELECT u.*, c.company_name
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       WHERE u.google_id = ? OR u.email = ?
       LIMIT 1`,
      [googleId, email]
    )

    let user
    const isNew = rows.length === 0

    if (!isNew) {
      user = rows[0]
      // Suspended / inactive accounts must not be able to sign in via Google either
      // (same rule and message as password login in routes/auth.js).
      if (user.status && user.status !== 'active') {
        return res.status(403).json({ error: 'Account is suspended — contact your administrator' })
      }
      // Link google_id to an existing email/password account on first Google sign-in
      if (!user.google_id) {
        await db.query('UPDATE users SET google_id = ? WHERE id = ?', [googleId, user.id])
        user.google_id = googleId
      }
      // Refresh avatar from Google if the account doesn't have one yet
      if (!user.profile_picture_url && picture) {
        await db.query('UPDATE users SET profile_picture_url = ? WHERE id = ?', [picture, user.id])
        user.profile_picture_url = picture
      }
      // Repair accounts created by the old Google sign-up, which made the creator of a brand-new
      // company a 'clearing_agent' instead of its owner. Promote ONLY when the user is the sole
      // member of their company and the company has no owner (an invited agent always joins a
      // company that already has an owner, so is never promoted).
      if (user.role === 'clearing_agent' && user.company_id) {
        const [countRows] = await db.query(
          `SELECT COUNT(*) AS members, SUM(role = 'company_owner') AS owners FROM users WHERE company_id = ?`,
          [user.company_id]
        )
        const c = (countRows && countRows[0]) || {}
        if (Number(c.members) === 1 && !Number(c.owners)) {
          await db.query(`UPDATE users SET role = 'company_owner' WHERE id = ? AND role = 'clearing_agent'`, [user.id])
          user.role = 'company_owner'
          console.log(`[SSO] promoted sole member user=${user.id} of company=${user.company_id} to company_owner`)
        }
      }
      await db.query('UPDATE users SET last_login = NOW() WHERE id = ?', [user.id])
    } else {
      // Admin → System Settings can pause new sign-ups (existing users above still sign in)
      if ((await require('../settings/settingsService').settingOr('signups.enabled', true)) === false) {
        return res.status(403).json({ error: 'New sign-ups are paused for now. If you already have an account, sign in with the email you used before.', code: 'SIGNUPS_PAUSED' })
      }
      // ── 3. Create new Lunarae company + user ─────────────────────────────
      const companyName = displayName.trim() || email.split('@')[0]

      const [companyResult] = await db.query(
        'INSERT INTO companies (company_name, contact_email) VALUES (?, ?)',
        [companyName, email]
      )
      const company_id = companyResult.insertId

      // Google-provisioned accounts get an unusable random bcrypt hash so that
      // the has_password=0 flag — not hash inspection — is the source of truth.
      const unusableHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10)

      const [userResult] = await db.query(
        `INSERT INTO users
          (company_id, full_name, email, password_hash, google_id, profile_picture_url,
           role, status, has_password)
         VALUES (?, ?, ?, ?, ?, ?, 'company_owner', 'active', 0)`,  // creator of a new company owns it (same as email sign-up)
        [company_id, displayName, email, unusableHash, googleId, picture]
      )

      const [newRows] = await db.query(
        `SELECT u.*, c.company_name
         FROM users u
         LEFT JOIN companies c ON c.id = u.company_id
         WHERE u.id = ?`,
        [userResult.insertId]
      )
      user = newRows[0]
      // Welcome gift (30 days Starter) + welcome email — background, never blocks sign-in
      require('../welcome/welcomeService').onUserRegistered(db, user, { ensureBase: require('./subscription').ensureSubscription })
    }

    // ── 4. Issue Lunarae JWT httpOnly cookie ─────────────────────────────────
    const token = makeToken(user)
    res.cookie('lunarae_token', token, COOKIE_OPTS)

    console.log(`[sso/google] ${isNew ? 'new' : 'existing'} user id=${user.id} email=${user.email}`)
    return res.json({ token, user: await Terms.withTerms(db, await withType(safeUser(user))), sso: 'google' })

  } catch (err) {
    console.error('[sso/google] error:', err.message)
    return res.status(500).json({ error: 'Google sign-in failed. Please try again.' })
  }
})

module.exports = router
