'use strict'
/**
 * GET  /api/settings/public          — anyone: announcement banner + whether sign-ups are open
 * GET  /api/admin/settings           — super_admin: settings (definitions + values) and the health view
 * PUT  /api/admin/settings           — super_admin: { changes: { key: value } } → saved with history
 * GET  /api/admin/settings/history   — super_admin: last changes
 */
const express = require('express')
const { systemStatus } = require('./systemStatus')

function createSettingsRouters({ db, verify, requireRole, settings, env = process.env, runner }) {
  const publicRouter = express.Router()
  const adminRouter = express.Router()
  const fail = (res, e) => res.status(e.status || 500).json({ error: e.status ? e.message : 'Settings error' })

  publicRouter.get('/public', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try { return res.json(await settings.publicView()) } catch { return res.json({ announcement: null, signups_enabled: true }) }
  })

  adminRouter.use(verify, requireRole('super_admin'))

  adminRouter.get('/', async (req, res) => {
    try {
      const [values, status] = await Promise.all([settings.all(), systemStatus({ db, env, runner })])
      return res.json({ definitions: settings.definitions, values, storage_warning: settings.status(), status })
    } catch (e) { return fail(res, e) }
  })

  adminRouter.put('/', async (req, res) => {
    try {
      const out = await settings.update(req.body && req.body.changes, req.user.id)
      return res.json(out)
    } catch (e) { return fail(res, e) }
  })

  adminRouter.get('/history', async (req, res) => {
    try { return res.json({ history: await settings.history(req.query.limit) }) } catch (e) { return fail(res, e) }
  })

  return { publicRouter, adminRouter }
}

module.exports = { createSettingsRouters }
