const { withType, setCompanyType } = require('../utils/companyType')
const Terms = require('../terms/terms')
const router   = require('express').Router()
const bcrypt   = require('bcryptjs')
const crypto   = require('crypto')
const jwt      = require('jsonwebtoken')
const db       = require('../db')
const verify   = require('../middleware/auth')
const log      = require('../utils/logger')
const audit    = require('../middleware/audit')
const { sendPasswordReset } = require('../utils/mailer')
const { authLimiter, resetLimiter, resetAttemptLimiter } = require('../middleware/rateLimiter')

const { getJwtSecret, JWT_EXPIRES } = require('../config/jwtConfig')
const SALT_ROUNDS = 10

const IS_PROD = process.env.NODE_ENV === 'production'

// Shared cookie options — keep in sync with logout clearCookie call
const COOKIE_OPTS = {
  httpOnly:  true,
  secure:    IS_PROD,         // HTTPS only in prod
  sameSite:  IS_PROD ? 'strict' : 'lax',
  maxAge:    7 * 24 * 60 * 60 * 1000, // 7 days in ms
  path:      '/',
}

function setAuthCookie(res, token) {
  res.cookie('lunarae_token', token, COOKIE_OPTS)
}

/* ── GET /api/auth/test ──────────────────────────────────── */
router.get('/test', (req, res) => {
  if (!['development', 'test'].includes(process.env.NODE_ENV)) return res.status(404).json({ error: 'Not found' })
  res.json({ status: 'ok', auth: 'working', timestamp: new Date().toISOString() })
})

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
    phone: u.phone, role: u.role, status: u.status,
    company_id: u.company_id, company_name: u.company_name,
    created_at: u.created_at,
  }
}

/* ── POST /api/auth/register ─────────────────────────────── */
router.post('/register', authLimiter, audit('REGISTER', 'user'), async (req, res) => {
  console.log(`[AUTH] POST /register — body keys: ${Object.keys(req.body || {}).join(', ')}`)
  const { full_name, email, company_name, phone, password, confirm_password } = req.body

  // Admin → System Settings can pause new sign-ups (fail-open: on if settings can't be read)
  if ((await require('../settings/settingsService').settingOr('signups.enabled', true)) === false) {
    return res.status(403).json({ error: 'New sign-ups are paused for now. Please try again later.', code: 'SIGNUPS_PAUSED' })
  }

  if (!full_name || !email || !company_name || !password) {
    console.log('[AUTH] Register 400 — missing required fields')
    return res.status(400).json({ error: 'Full name, email, company name, and password are required' })
  }

  if (password.length < 8) {
    console.log('[AUTH] Register 400 — password too short')
    return res.status(400).json({ error: 'Password must be at least 8 characters' })
  }

  if (password !== confirm_password) {
    console.log('[AUTH] Register 400 — passwords do not match')
    return res.status(400).json({ error: 'Passwords do not match' })
  }

  if (!Terms.isAgreed(req.body.accept_terms)) {
    console.log('[AUTH] Register 400 — terms not accepted')
    return res.status(400).json({ error: 'Please agree to the Terms and Conditions to create an account', code: 'TERMS_REQUIRED' })
  }

  const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!emailRx.test(email)) {
    console.log('[AUTH] Register 400 — invalid email:', email)
    return res.status(400).json({ error: 'Invalid email address' })
  }

  try {
    const [existing] = await db.query('SELECT id FROM users WHERE email = ?', [email.toLowerCase()])
    if (existing.length) {
      console.log('[AUTH] Register 409 — email already exists:', email)
      return res.status(409).json({ error: 'An account with this email already exists' })
    }

    const [compRes] = await db.query(
      'INSERT INTO companies (company_name) VALUES (?)', [company_name.trim()]
    )
    const company_id = compRes.insertId
    // Optional account type chosen at sign-up (clearing agent / transporter / both). Never blocks sign-up.
    if (req.body.account_type && req.body.account_type !== 'clearing_agent') await setCompanyType(company_id, String(req.body.account_type))

    const password_hash = await bcrypt.hash(password, SALT_ROUNDS)
    const [userRes] = await db.query(
      `INSERT INTO users (company_id, full_name, email, phone, password_hash, role)
       VALUES (?, ?, ?, ?, ?, 'company_owner')`,
      [company_id, full_name.trim(), email.toLowerCase(), phone || null, password_hash]
    )

    const [rows] = await db.query(
      `SELECT u.*, c.company_name FROM users u
       LEFT JOIN companies c ON c.id = u.company_id WHERE u.id = ?`,
      [userRes.insertId]
    )

    const user  = rows[0]
    await Terms.recordAcceptance(db, user.id, req)
    const token = makeToken(user)
    console.log(`[AUTH] Register 201 — new user id=${user.id} email=${user.email} company=${company_name}`)
    log('info', 'user_register', { entity: 'user', entityId: user.id, actorId: user.id, actorName: user.full_name, details: `${user.email} registered company "${company_name}"` })
    setAuthCookie(res, token)
    // Welcome gift (30 days Starter) + welcome email — background, never blocks sign-up
    require('../welcome/welcomeService').onUserRegistered(db, user, { ensureBase: require('./subscription').ensureSubscription })
    return res.status(201).json({ token, user: await Terms.withTerms(db, await withType(safeUser(user))) })

  } catch (err) {
    console.error('[AUTH] Register 500 —', err.message, err.code || '')
    return res.status(500).json({ error: 'Registration failed — please try again' })
  }
})

/* ── POST /api/auth/login ────────────────────────────────── */
router.post('/login', authLimiter, audit('LOGIN', 'user'), async (req, res) => {
  console.log(`[AUTH] POST /login — email: ${req.body?.email || '(none)'}`)
  const { email, password } = req.body

  if (!email || !password) {
    console.log('[AUTH] Login 400 — missing email or password')
    return res.status(400).json({ error: 'Email and password are required' })
  }

  try {
    const [rows] = await db.query(
      `SELECT u.*, c.company_name FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
       WHERE u.email = ?`,
      [email.toLowerCase()]
    )

    if (!rows.length) {
      console.log('[AUTH] Login 401 — email not found:', email)
      return res.status(401).json({ error: 'Invalid email or password' })
    }

    const user = rows[0]

    if (user.status !== 'active') {
      console.log(`[AUTH] Login 403 — account suspended: ${email}`)
      return res.status(403).json({ error: 'Account is suspended — contact your administrator' })
    }

    const valid = await bcrypt.compare(password, user.password_hash)
    if (!valid) {
      console.log('[AUTH] Login 401 — wrong password for:', email)
      return res.status(401).json({ error: 'Invalid email or password' })
    }

    await db.query('UPDATE users SET last_login = NOW() WHERE id = ?', [user.id])

    const token = makeToken(user)
    console.log(`[AUTH] Login 200 — user id=${user.id} email=${user.email}`)
    log('info', 'user_login', { entity: 'user', entityId: user.id, actorId: user.id, actorName: user.full_name, details: user.email })
    setAuthCookie(res, token)
    return res.json({ token, user: await Terms.withTerms(db, await withType(safeUser(user))) })

  } catch (err) {
    console.error('[AUTH] Login 500 —', err.message, err.code || '')
    return res.status(500).json({ error: 'Login failed — please try again' })
  }
})

/* ── POST /api/auth/logout ───────────────────────────────── */
router.post('/logout', verify, audit('LOGOUT', 'user'), (req, res) => {
  console.log(`[AUTH] POST /logout — user id=${req.user.id}`)
  res.clearCookie('lunarae_token', { path: '/' })
  res.json({ message: 'Logged out successfully' })
})

/* ── GET /api/auth/me ────────────────────────────────────── */
router.get('/me', verify, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT u.*, c.company_name FROM users u
       LEFT JOIN companies c ON c.id = u.company_id WHERE u.id = ?`,
      [req.user.id]
    )
    if (!rows.length) return res.status(404).json({ error: 'User not found' })
    return res.json({ user: await Terms.withTerms(db, await withType(safeUser(rows[0]))) })
  } catch (err) {
    return res.status(500).json({ error: 'Could not fetch user' })
  }
})

/* ── POST /api/auth/accept-terms ─────────────────────────── */
// The signed-in user agrees to the current Terms and Conditions (src/pages/Terms.jsx).
router.post('/accept-terms', verify, async (req, res) => {
  if (!Terms.isAgreed(req.body?.accept_terms) || req.body?.version !== Terms.TERMS_VERSION) {
    return res.status(400).json({ error: 'Please tick the box to agree to the current Terms and Conditions', version: Terms.TERMS_VERSION })
  }
  const stored = await Terms.recordAcceptance(db, req.user.id, req)
  log('info', 'terms_accepted', { entity: 'user', entityId: req.user.id, actorId: req.user.id, actorName: req.user.full_name, details: `Terms ${Terms.TERMS_VERSION}${stored ? '' : ' (not stored — migration 0015?)'}` })
  return res.json({ ok: true, terms_accepted: true, terms_version: Terms.TERMS_VERSION })
})

/* ── POST /api/auth/forgot-password ─────────────────────── */
router.post('/forgot-password', resetLimiter, async (req, res) => {
  const { email } = req.body
  if (!email) return res.status(400).json({ error: 'Email is required' })

  const SAFE_RESPONSE = { message: 'If this email exists, a reset code has been sent' }

  try {
    const [rows] = await db.query(
      'SELECT id, full_name FROM users WHERE email = ?',
      [email.toLowerCase()]
    )

    // Always return success to prevent email enumeration
    if (!rows.length) return res.json(SAFE_RESPONSE)

    const code      = crypto.randomBytes(3).toString('hex').toUpperCase()
    const tokenHash = crypto.createHash('sha256').update(code).digest('hex')
    const expires   = new Date(Date.now() + 15 * 60 * 1000) // 15 minutes

    // Store the HASH, not the plaintext code
    await db.query(
      'UPDATE users SET reset_token = ?, reset_token_expires = ? WHERE id = ?',
      [tokenHash, expires, rows[0].id]
    )

    // Send via email (falls back to console log when SMTP not configured)
    await sendPasswordReset({
      to:       email.toLowerCase(),
      code,
      fullName: rows[0].full_name,
    }).catch(err => {
      // Mail delivery failure must not expose the code or crash the endpoint
      console.error('[AUTH] Failed to send reset email:', err.message)
    })

    return res.json(SAFE_RESPONSE)

  } catch (err) {
    console.error('[AUTH] Forgot password error:', err.message)
    return res.status(500).json({ error: 'Could not process request' })
  }
})

/* ── POST /api/auth/reset-password ──────────────────────── */
router.post('/reset-password', resetAttemptLimiter, async (req, res) => {
  const { email, code, password, confirm_password } = req.body

  if (!email || !code || !password)
    return res.status(400).json({ error: 'Email, code, and new password are required' })

  if (password !== confirm_password)
    return res.status(400).json({ error: 'Passwords do not match' })

  if (password.length < 8)
    return res.status(400).json({ error: 'Password must be at least 8 characters' })

  try {
    const tokenHash = crypto.createHash('sha256').update(code.toUpperCase()).digest('hex')
    const [rows] = await db.query(
      `SELECT id FROM users
       WHERE email = ? AND reset_token = ? AND reset_token_expires > NOW()`,
      [email.toLowerCase(), tokenHash]
    )

    if (!rows.length)
      return res.status(400).json({ error: 'Invalid or expired reset code' })

    const hash = await bcrypt.hash(password, SALT_ROUNDS)
    await db.query(
      'UPDATE users SET password_hash = ?, reset_token = NULL, reset_token_expires = NULL WHERE id = ?',
      [hash, rows[0].id]
    )

    return res.json({ message: 'Password reset successfully — please log in' })

  } catch (err) {
    return res.status(500).json({ error: 'Could not reset password' })
  }
})

/* ── PUT /api/auth/profile ───────────────────────────────── */
router.put('/profile', verify, async (req, res) => {
  const { full_name, phone, company_name } = req.body

  if (!full_name || !full_name.trim())
    return res.status(400).json({ error: 'Full name is required' })

  try {
    await db.query(
      'UPDATE users SET full_name = ?, phone = ? WHERE id = ?',
      [full_name.trim(), phone || null, req.user.id]
    )

    if (company_name && req.user.company_id) {
      await db.query(
        'UPDATE companies SET company_name = ? WHERE id = ?',
        [company_name.trim(), req.user.company_id]
      )
    }

    const [rows] = await db.query(
      `SELECT u.*, c.company_name FROM users u
       LEFT JOIN companies c ON c.id = u.company_id WHERE u.id = ?`,
      [req.user.id]
    )

    const user  = rows[0]
    const token = makeToken(user)
    setAuthCookie(res, token)
    return res.json({ token, user: await Terms.withTerms(db, await withType(safeUser(user))) })

  } catch (err) {
    return res.status(500).json({ error: 'Could not update profile' })
  }
})

/* ── PUT /api/auth/change-password ──────────────────────── */
router.put('/change-password', verify, audit('PASSWORD_CHANGE', 'user'), async (req, res) => {
  const { current_password, new_password, confirm_password } = req.body

  if (!current_password || !new_password)
    return res.status(400).json({ error: 'Current and new passwords are required' })

  if (new_password !== confirm_password)
    return res.status(400).json({ error: 'New passwords do not match' })

  if (new_password.length < 8)
    return res.status(400).json({ error: 'New password must be at least 8 characters' })

  try {
    const [rows] = await db.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id])
    if (!rows.length) return res.status(404).json({ error: 'User not found' })

    const valid = await bcrypt.compare(current_password, rows[0].password_hash)
    if (!valid) return res.status(401).json({ error: 'Current password is incorrect' })

    const hash = await bcrypt.hash(new_password, SALT_ROUNDS)
    await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id])

    return res.json({ message: 'Password changed successfully' })

  } catch (err) {
    return res.status(500).json({ error: 'Could not change password' })
  }
})

module.exports = router
