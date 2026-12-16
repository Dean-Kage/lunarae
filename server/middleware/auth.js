'use strict'

const jwt = require('jsonwebtoken')
const db  = require('../db')
const { getJwtSecret } = require('../config/jwtConfig')

/**
 * Authentication + current-user authorization.
 *
 * 1. Verifies the session token (HttpOnly cookie, or Bearer header fallback).
 * 2. Loads the user's CURRENT role, status and company from the database on
 *    every request, so suspension, demotion and company reassignment take
 *    effect immediately instead of when the 7-day token expires.
 *    No cache: any cache would re-open a revocation window.
 * 3. Fails closed: if the database cannot be reached, the request is refused
 *    (503) rather than trusting the token's claims.
 *
 * req.user keeps the same shape as before (id, email, role, company_id,
 * full_name) but role/company_id/email/full_name come from the database.
 * req.tokenClaims holds the original (possibly stale) token claims.
 */
module.exports = async function verifyToken(req, res, next) {
  let token = req.cookies?.lunarae_token || null
  if (!token) {
    const header = req.headers['authorization']
    token = header && header.startsWith('Bearer ') ? header.slice(7) : null
  }
  if (!token) return res.status(401).json({ error: 'Authentication required' })

  let claims
  try {
    claims = jwt.verify(token, getJwtSecret())
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token — please log in again' })
  }
  if (claims == null || claims.id == null) {
    return res.status(401).json({ error: 'Invalid or expired token — please log in again' })
  }

  let current
  try {
    const [rows] = await db.query(
      'SELECT id, email, full_name, role, status, company_id FROM users WHERE id = ? LIMIT 1',
      [claims.id]
    )
    current = rows && rows[0]
  } catch (err) {
    console.error('[auth] current-user lookup failed:', err.code || err.message)
    return res.status(503).json({ error: 'Authorization is temporarily unavailable — please try again shortly' })
  }

  if (!current) return res.status(401).json({ error: 'Account no longer exists — please log in again' })
  if (current.status && current.status !== 'active') {
    return res.status(401).json({ error: 'Account is suspended — contact your administrator' })
  }

  req.tokenClaims = claims
  req.user = {
    ...claims,
    id:         current.id,
    email:      current.email,
    full_name:  current.full_name,
    role:       current.role,
    company_id: current.company_id,
    status:     current.status,
  }
  return next()
}
