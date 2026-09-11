'use strict'

const jwt = require('jsonwebtoken')

const SECRET = () => process.env.JWT_SECRET || 'lunarae-dev-only'

module.exports = function verifyToken(req, res, next) {
  // 1. HttpOnly cookie (preferred — set by server on login/register)
  let token = req.cookies?.lunarae_token || null

  // 2. Bearer header fallback (existing API clients, mobile, Postman)
  if (!token) {
    const header = req.headers['authorization']
    token = header && header.startsWith('Bearer ') ? header.slice(7) : null
  }

  if (!token) return res.status(401).json({ error: 'Authentication required' })

  try {
    req.user = jwt.verify(token, SECRET())
    next()
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token — please log in again' })
  }
}
