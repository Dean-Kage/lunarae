'use strict'
/**
 * Learning engine admin API (super_admin only) — mounted at /api/admin/learning-engine
 *
 *   GET  /stats                 precedents, codes, chapters, import batches
 *   POST /import                multipart "files" (.xml .xlsx .xls .csv, up to 50 × 20 MB), "label"
 *   POST /batches/:id/undo      withdraw what a batch added
 *   GET  /match?q=…             what the engine would suggest for a description
 *   POST /evaluate              hold-out accuracy test
 */
const express = require('express')
const multer = require('multer')
const { parseFile } = require('./importers')
const engine = require('./index')

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 50 },
  fileFilter: (req, file, cb) => cb(null, /\.(xml|xlsx|xls|csv)$/i.test(file.originalname)),
})

function createLearningRouter({ verify, requireRole, log = console }) {
  const router = express.Router()
  const admin = [verify, requireRole('super_admin')]
  const wrap = fn => async (req, res) => {
    try { await fn(req, res) } catch (e) {
      const status = e.status || 500
      if (status >= 500 && status !== 503) log.error('[learning-engine]', e.message)
      res.status(status).json({ error: status >= 500 && status !== 503 ? 'Internal error' : e.message })
    }
  }

  router.get('/stats', ...admin, wrap(async (req, res) => {
    const s = await engine.getStore().stats()
    const index = await engine.getStore().getIndex()
    res.json({ ...s, in_memory: index.size, enabled: String(process.env.LEARNING_PRECEDENTS || 'on').toLowerCase() !== 'off' })
  }))

  router.post('/import', ...admin, upload.array('files', 50), wrap(async (req, res) => {
    const files = req.files || []
    if (!files.length) return res.status(400).json({ error: 'Attach at least one .xml, .xlsx, .xls or .csv file' })
    const records = [], rejected = {}, perFile = []
    let read = 0
    for (const f of files) {
      const r = parseFile({ name: f.originalname, buffer: f.buffer })
      records.push(...r.records); read += r.read
      for (const [k, v] of Object.entries(r.rejected)) rejected[k] = (rejected[k] || 0) + v
      perFile.push({ file: f.originalname, format: r.format, lines: r.read, usable: r.records.length, error: r.error || null })
    }
    const rejectedCount = Object.values(rejected).reduce((a, b) => a + b, 0)
    if (!records.length) return res.status(422).json({ error: 'No usable declaration lines found', perFile, rejected })
    const formats = new Set(perFile.map(p => p.format))
    const out = await engine.getStore().importRecords(records, {
      label: String(req.body.label || '').slice(0, 255) || null,
      sourceType: formats.size === 1 ? [...formats][0] : 'mixed',
      files: files.length, rowsRead: read, rejected: rejectedCount, userId: req.user && req.user.id,
    })
    log.info && log.info(`[learning-engine] batch ${out.batchId}: ${out.added} new, ${out.duplicate} repeats, ${rejectedCount} rejected (user ${req.user && req.user.id})`)
    res.json({ ...out, read, rejected, perFile, not_in_tariff_book: records.filter(r => !r.inTariffBook).length })
  }))

  router.post('/batches/:id/undo', ...admin, wrap(async (req, res) => {
    res.json(await engine.getStore().undoBatch(Number(req.params.id)))
  }))

  router.get('/match', ...admin, wrap(async (req, res) => {
    const q = String(req.query.q || '').slice(0, 500)
    if (!q.trim()) return res.status(400).json({ error: 'q is required' })
    const index = await engine.getStore().getIndex()
    const p = index.predict(q)
    res.json({ prediction: p, would_be_used: engine.usable(p) })
  }))

  router.post('/evaluate', ...admin, wrap(async (req, res) => res.json(await engine.evaluate())))

  return router
}

module.exports = { createLearningRouter }
