'use strict'
/**
 * Version-agnostic catch-all handlers (work on Express 4 AND Express 5).
 *
 * Express 5 (path-to-regexp v8) throws at startup on `app.get('*')` and
 * `app.use('*')` ("Missing parameter name at index 1: *"). The repo root
 * manifest declares Express 5 while server/ declares Express 4, so which one
 * loads depends on which node_modules exists on the host. Path-less
 * middleware behaves identically on both.
 */
const path = require('path')

/** Production: serve the SPA for browser routes; JSON 404 for unknown /api paths. */
function spaFallback(distDir) {
  const indexHtml = path.join(distDir, 'index.html')
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      return res.status(404).json({ error: `Route ${req.originalUrl} not found` })
    }
    return res.sendFile(indexHtml)
  }
}

/** Development / API-only: JSON 404 for anything unmatched. */
function jsonNotFound() {
  return (req, res) => res.status(404).json({ error: `Route ${req.originalUrl} not found` })
}

module.exports = { spaFallback, jsonNotFound }
