'use strict'
/**
 * GET    /api/site-content                  public (cached 60 s)
 * GET    /api/admin/site-content            super_admin — full content incl. unpublished testimonials
 * PUT    /api/admin/site-content/:section   super_admin — validated save
 * DELETE /api/admin/site-content/:section   super_admin — reset section to defaults
 */
const express = require('express')
const { createSiteContentService } = require('./service')

function createSiteContentRouters({ db, verify, requireRole, log = console }) {
  const svc = createSiteContentService({ db })
  const wrap = fn => async (req, res) => {
    try { await fn(req, res) } catch (e) {
      const status = e.status || 500
      if (status >= 500 && status !== 503) log.error('[site-content]', e.message)
      res.status(status).json({ error: status >= 500 && status !== 503 ? 'Internal error' : e.message })
    }
  }
  const publicRouter = express.Router()
  publicRouter.get('/', wrap(async (req, res) => {
    res.set('Cache-Control', 'public, max-age=60')
    res.json(await svc.publicView())
  }))
  const adminRouter = express.Router()
  const admin = [verify, requireRole('super_admin')]
  adminRouter.get('/', ...admin, wrap(async (req, res) => res.json(await svc.full())))
  adminRouter.put('/:section', ...admin, wrap(async (req, res) => {
    const saved = await svc.save(req.params.section, req.body, { userId: req.user.id })
    log.info && log.info(`[site-content] ${req.params.section} updated by user ${req.user.id}`)
    res.json({ section: req.params.section, content: saved })
  }))
  adminRouter.delete('/:section', ...admin, wrap(async (req, res) => res.json({ section: req.params.section, content: await svc.reset(req.params.section) })))
  return { publicRouter, adminRouter, service: svc }
}

module.exports = { createSiteContentRouters }
