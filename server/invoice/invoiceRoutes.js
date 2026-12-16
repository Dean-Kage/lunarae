'use strict'

/**
 * server/invoice/invoiceRoutes.js
 * Express routes for the Universal Document Intelligence platform.
 *
 * Mounted at: /api/invoice  (from server/index.js)
 *
 * Existing routes (backward compatible):
 *   POST /extract          — file → text/tables (no auth)
 *   POST /parse            — text/tables → rows (auth)
 *   POST /corrections      — save human corrections (auth)
 *   GET  /corrections/supplier/:name
 *   POST /ingest           — full pipeline (auth)
 *
 * Phase 2 additions:
 *   POST /ingest           — extended: security, timeline, readiness, repairs
 *   POST /repair/accept    — accept a repair suggestion (auth)
 *   POST /compare          — cross-document comparison (auth)
 *   GET  /timeline/:id     — fetch upload timeline (auth)
 *   GET  /uploads          — list user uploads (auth)
 *   GET  /analytics        — admin analytics summary (auth)
 *   GET  /analytics/suppliers
 *   GET  /analytics/hscodes
 *   GET  /analytics/products
 *   GET  /supplier/profile/:name — get stored supplier profile (auth)
 */

const router  = require('express').Router()
const verify  = require('../middleware/auth')
const { invoiceExtractLimiter, aiLimiter } = require('../middleware/rateLimiter')
const requireRole = require('../middleware/requireRole')
const multer  = require('multer')
const path    = require('path')
const fs      = require('fs')

const { extractFromFile }            = require('./extractor')
const { detectLayout }               = require('./layoutDetector')
const { parseInvoiceWithAI }         = require('./parsers')
const { checkTotals }                = require('./totalChecker')
const { cleanupFile }                = require('../utils/cleanupFile')
const { detectDocumentType }         = require('./documentDetector')
const { validateRows }               = require('./rowValidator')
const { buildUniversalResponse }     = require('./normalizer')
const { recordSuccess, buildProfile,
        incrementCorrections, applyRepair,
        getProfile }                 = require('./supplierLearning')
const { calcReadinessScore }         = require('./readinessScore')
const { suggestAllRepairs }          = require('./repairEngine')
const { createUpload, addEvent,
        getTimeline, listUploads }   = require('./uploadTimeline')
const { compareDocuments }           = require('./crossDocumentCompare')
const analytics                      = require('./analyticsEngine')
const { checkUploadSecurity }        = require('./securityValidator')

const db = require('../db')

// Ensure uploads directory exists at startup
const UPLOADS_DIR = path.join(__dirname, '../../uploads/')
if (!fs.existsSync(UPLOADS_DIR)) {
  try { fs.mkdirSync(UPLOADS_DIR, { recursive: true }) } catch (_) {}
}

// Multer — temp upload folder
const upload = multer({
  dest:   UPLOADS_DIR,
  limits: { fileSize: 52428800 },   // 50 MB hard limit at multer level
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/invoice/health  — dependency self-check (no auth)
// Visit https://lunaraeai.inka.co.zw/api/invoice/health to diagnose 503s
// ─────────────────────────────────────────────────────────────────────────────
router.get('/health', (req, res) => {
  const checks = {}

  // uploads dir
  checks.uploads_dir = fs.existsSync(UPLOADS_DIR) ? 'ok' : 'missing'

  // pdf-parse
  try { require('pdf-parse'); checks.pdf_parse = 'ok' } catch (e) { checks.pdf_parse = e.message }

  // xlsx
  try { require('xlsx'); checks.xlsx = 'ok' } catch (e) { checks.xlsx = e.message }

  // adm-zip
  try { require('adm-zip'); checks.adm_zip = 'ok' } catch (e) { checks.adm_zip = e.message }

  // mammoth
  try { require('mammoth'); checks.mammoth = 'ok' } catch (e) { checks.mammoth = e.message }

  // tesseract (optional)
  try { require('tesseract.js'); checks.tesseract = 'ok' } catch (e) { checks.tesseract = 'not installed (optional)' }

  // openrouter key
  checks.openrouter_key = process.env.OPENROUTER_API_KEY ? 'set' : 'missing'

  const allOk = Object.values(checks).every(v => v === 'ok' || v.startsWith('not installed') || v === 'set')
  return res.status(allOk ? 200 : 500).json({ status: allOk ? 'ok' : 'degraded', checks })
})

// ── Helper ────────────────────────────────────────────────────────────────────

// Company scope for invoice data. super_admin = platform-wide; any other user
// must belong to a company (a missing company_id never widens access).
function invoiceScope(req, res, next) {
  const { role, company_id } = req.user || {}
  if (role === 'super_admin') { req.invoiceScope = { platform: true, companyId: company_id ?? null }; return next() }
  if (company_id == null) return res.status(403).json({ error: 'Your account is not linked to a company' })
  req.invoiceScope = { platform: false, companyId: company_id }
  return next()
}

function userId(req) {
  return req.user ? (req.user.id || req.user.userId || null) : null
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/invoice/extract
// Auth required. Order matters: verify → per-user rate limit → multer, so an
// unauthenticated or rate-limited request is rejected before any upload is
// parsed or written to disk and before PDF/OCR processing.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/extract', verify, invoiceExtractLimiter, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' })

  // Phase 2: security check
  const sec = checkUploadSecurity(req.file, cleanupFile)
  if (!sec.valid) return res.status(400).json({ error: sec.error })

  const { path: filePath, mimetype, originalname, size } = req.file

  try {
    const result = await extractFromFile(filePath, mimetype, originalname)
    await cleanupFile(filePath)

    return res.json({
      text:        result.text,
      method:      result.method,
      confidence:  result.confidence,
      pages:       result.pages,
      tables:      result.tables,
      warnings:    [...(result.warnings || []), ...sec.warnings],
      diagnostics: result.diagnostics || {},
      language:    require('./translate').detectLanguage(result.text || ''),
      filename:    originalname,
      filesize:    size,
    })
  } catch (err) {
    await cleanupFile(filePath)
    console.error('[invoice/extract]', err.message)
    return res.status(500).json({ error: 'Extraction failed: ' + err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/invoice/detect-language   { text } → { lang, name, isEnglish, confidence }  (local)
// POST /api/invoice/translate         { text } → { text, original, from, warnings, model }
//   Sends the text to the AI provider — only called when the user clicks "Translate".
// ─────────────────────────────────────────────────────────────────────────────
router.post('/detect-language', verify, (req, res) => {
  res.json(require('./translate').detectLanguage(String((req.body || {}).text || '').slice(0, 200000)))
})
router.post('/translate', verify, aiLimiter, async (req, res) => {
  try {
    const out = await require('./translate').translateText(String((req.body || {}).text || ''))
    console.log(`[invoice/translate] user ${req.user && req.user.id} ${out.from.lang} → en, ${out.original.length} chars`)
    res.json(out)
  } catch (err) {
    const status = err.status || 500
    if (status >= 500) console.error('[invoice/translate]', err.message)
    res.status(status).json({ error: status >= 500 && status !== 502 && status !== 503 ? 'Translation failed' : err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/invoice/parse
// ─────────────────────────────────────────────────────────────────────────────
router.post('/parse', verify, async (req, res) => {
  try {
    const { text, tables, method, filename } = req.body

    if (!text && (!tables || tables.length === 0)) {
      return res.status(400).json({ error: 'text or tables is required' })
    }

    const layoutInfo    = detectLayout(text || '', tables || [], method || '')
    const parsed        = await parseInvoiceWithAI(text || '', tables || [], layoutInfo, method || '')
    const totalsResult  = checkTotals(parsed.rows, parsed.invoiceTotal)
    // A total read from a spreadsheet's TOTAL row is only compared, never used to rescale line values
    const sheetTotal    = parsed.invoiceTotalSource === 'sheet'
    const finalRows     = (!sheetTotal && totalsResult.wasRepaired && totalsResult.repaired)
      ? totalsResult.repaired
      : parsed.rows
    // Workbooks with several item sheets: every sheet's rows, so the review screen can switch sheets
    const { prepareAttempt } = require('./orchestrator')
    const sheets = parsed.parsedBy === 'native_excel' && Array.isArray(parsed.sheets)
      ? parsed.sheets.map(sh => ({
          name: sh.name, lines: sh.lines, lineSum: sh.lineSum, qtySum: sh.qtySum, hsCount: sh.hsCount,
          declaredTotal: sh.declaredTotal, rows: prepareAttempt({ rows: sh.rows }, 'native_excel').rows,
        }))
      : null

    const warnings = []
    if (totalsResult.warning) warnings.push(sheetTotal && totalsResult.wasRepaired
      ? `Lines add up to ${totalsResult.computed} but the sheet's TOTAL says ${totalsResult.declared} — line values were NOT changed; check the lines`
      : totalsResult.warning)

    return res.json({
      rows:             finalRows,
      layout:           layoutInfo.layout,
      currency:         parsed.currency,
      invoiceTotal:     parsed.invoiceTotal,
      invoiceTotalSource: parsed.invoiceTotalSource || null,
      sheets,
      sheetChoice:      sheets ? parsed.sheetChoice : null,
      computedTotal:    totalsResult.computed,
      totalsMatch:      totalsResult.match,
      totalsVariance:   totalsResult.variance,
      wasRepaired:      !sheetTotal && totalsResult.wasRepaired,
      warnings,
      layoutConfidence: layoutInfo.confidence,
      parseConfidence:  parsed.parseConfidence,
      parsedBy:         parsed.parsedBy,
      parserName:       parsed.parserName,
      confidence:       parsed.confidence,
      rejectedRows:     parsed.rejectedRows,
      rowsDetected:     finalRows.length,
      rowsRejected:     parsed.rejectedRows.length,
      stats:            parsed.stats,
    })
  } catch (err) {
    console.error('[invoice/parse]', err.message)
    return res.status(500).json({ error: 'Parse failed: ' + err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/invoice/corrections   — save human corrections
// ─────────────────────────────────────────────────────────────────────────────
router.post('/corrections', verify, async (req, res) => {
  const {
    filename, fileHash, layout,
    originalRows, correctedRows, supplierName, originalText, uploadId,
  } = req.body

  try {
    const [result] = await db.execute(
      `INSERT INTO invoice_parse_corrections
         (filename, file_hash, layout, original_rows, corrected_rows,
          supplier_name, original_text, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        filename     || null,
        fileHash     || null,
        layout       || null,
        JSON.stringify(originalRows  || []),
        JSON.stringify(correctedRows || []),
        supplierName || null,
        originalText || null,
        userId(req),
      ]
    )

    // Phase 2: increment supplier correction counter
    if (supplierName) incrementCorrections(supplierName).catch(() => {})

    // Phase 2: record timeline event
    if (uploadId) addEvent(uploadId, 'corrected', `${(correctedRows || []).length} rows corrected`).catch(() => {})

    return res.json({ success: true, id: result.insertId })
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') {
      return res.json({ success: true, id: null, warning: 'Corrections table not yet installed' })
    }
    console.error('[invoice/corrections]', err.message)
    return res.status(500).json({ error: 'Failed to save corrections: ' + err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/invoice/corrections/supplier/:name
// ─────────────────────────────────────────────────────────────────────────────
router.get('/corrections/supplier/:name', verify, invoiceScope, async (req, res) => {
  try {
    const s = req.invoiceScope
    const companyFilter = s.platform ? '' : ' AND created_by IN (SELECT id FROM users WHERE company_id = ?)'
    const [rows] = await db.execute(
      `SELECT id, filename, layout, corrected_rows, created_at
         FROM invoice_parse_corrections
        WHERE supplier_name = ?${companyFilter}
        ORDER BY created_at DESC
        LIMIT 50`,
      s.platform ? [req.params.name] : [req.params.name, s.companyId]
    )
    const parsed = rows.map(r => {
      try { return { ...r, corrected_rows: JSON.parse(r.corrected_rows) } }
      catch (_) { return r }
    })
    return res.json({ success: true, corrections: parsed })
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') return res.json({ success: true, corrections: [] })
    console.error('[invoice/corrections/supplier]', err.message)
    return res.status(500).json({ error: 'Failed to retrieve corrections: ' + err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/invoice/ingest  — full Phase 2 pipeline
// ─────────────────────────────────────────────────────────────────────────────
router.post('/ingest', verify, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' })

  // Phase 2: security gate
  const sec = checkUploadSecurity(req.file, cleanupFile)
  if (!sec.valid) return res.status(400).json({ error: sec.error })

  const { path: filePath, mimetype, originalname, size } = req.file
  const startTime = Date.now()

  // Phase 2: create timeline record immediately
  const uploadId = await createUpload({ filename: originalname, userId: userId(req) })

  try {
    // 1. Extract
    const extraction = await extractFromFile(filePath, mimetype, originalname)
    await cleanupFile(filePath)
    await addEvent(uploadId, 'extracted', extraction.method, { extractionMethod: extraction.method, fileSize: size })

    const text   = extraction.text   || ''
    const tables = extraction.tables || []

    // 2. Document type detection
    const docTypeResult = detectDocumentType(text, tables)
    await addEvent(uploadId, 'detected', docTypeResult.type, { documentType: docTypeResult.type })

    // 3. Layout + supplier profile
    const layoutInfo       = detectLayout(text, tables, extraction.method || '')
    const supplierGuess    = extraction.diagnostics?.supplier || req.body?.supplierName || ''
    const supplierProfile  = supplierGuess ? await getProfile(supplierGuess) : null

    // 4. Parse rows
    const parseResult = await parseInvoiceWithAI(text, tables, layoutInfo, extraction.method || '')
    await addEvent(uploadId, 'parsed', `${parseResult.rows.length} rows`)

    // 5. Total check
    const totalsResult = checkTotals(parseResult.rows, parseResult.invoiceTotal)
    const preValidRows = (totalsResult.wasRepaired && totalsResult.repaired)
      ? totalsResult.repaired
      : parseResult.rows

    // 6. Row validation (Phase 2: pass currency context)
    const { rows: validatedRows, summary: validationSummary } = validateRows(preValidRows, {
      invoiceCurrency: parseResult.currency,
    })
    await addEvent(uploadId, 'validated', `pass=${validationSummary.pass} warn=${validationSummary.warn} fail=${validationSummary.fail}`)

    // 7. Repair suggestions (Phase 2)
    const repairResult = suggestAllRepairs(validatedRows, {
      currency:     parseResult.currency,
      invoiceTotal: parseResult.invoiceTotal,
    })

    // 8. Normalise to universal schema
    const universal = buildUniversalResponse({
      text,
      rows:                  repairResult.rows,
      currency:              parseResult.currency,
      invoiceTotal:          parseResult.invoiceTotal,
      totalsResult,
      documentType:          docTypeResult.type,
      layoutInfo,
      parseResult,
      extractionMethod:      extraction.method,
      extractionDiagnostics: extraction.diagnostics || {},
      validationSummary,
    })

    // 9. Readiness score (Phase 2)
    const readiness = calcReadinessScore({
      rows:              repairResult.rows,
      extractionResult:  extraction,
      parseResult,
      validationSummary,
      supplierProfile,
      totalsResult,
    })

    // 10. Supplier learning
    const profile = buildProfile(universal.supplier, parseResult, extraction)
    if (profile) recordSuccess(profile).catch(() => {})

    // 11. Timeline final update
    await addEvent(uploadId, 'ingested', readiness.label, {
      supplier:       universal.supplier,
      currency:       parseResult.currency,
      rowCount:       repairResult.rows.length,
      readinessScore: readiness.score,
    })

    const elapsed = Date.now() - startTime
    return res.json({
      ...universal,
      rows:               repairResult.rows,
      document_detected:  docTypeResult,
      readiness,
      upload_id:          uploadId,
      repair_suggestions: repairResult.hasSuggestions ? {
        hasSuggestions:   true,
        totalSuggestions: repairResult.totalSuggestions,
      } : { hasSuggestions: false, totalSuggestions: 0 },
      extraction: {
        method:      extraction.method,
        confidence:  extraction.confidence,
        pages:       extraction.pages,
        warnings:    [...(extraction.warnings || []), ...sec.warnings],
        diagnostics: extraction.diagnostics || {},
      },
      supplier_profile: supplierProfile ? {
        supplier:    supplierProfile.supplier,
        fingerprint: supplierProfile.fingerprint,
        successCount: supplierProfile.successCount,
        confidence:  supplierProfile.confidence,
        lastParseAt: supplierProfile.lastParseAt,
      } : null,
      processing_ms: elapsed,
      filename:  originalname,
      filesize:  size,
    })

  } catch (err) {
    await cleanupFile(filePath).catch(() => {})
    await addEvent(uploadId, 'error', err.message).catch(() => {})
    console.error('[invoice/ingest]', err.message)
    return res.status(500).json({ error: 'Ingest failed: ' + err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/invoice/repair/accept  — accept a repair suggestion
// ─────────────────────────────────────────────────────────────────────────────
router.post('/repair/accept', verify, async (req, res) => {
  const { suggestion, supplierName, uploadId } = req.body
  if (!suggestion) return res.status(400).json({ error: 'suggestion required' })

  try {
    if (supplierName) await applyRepair(supplierName, suggestion)
    if (uploadId)     await addEvent(uploadId, 'repaired', `${suggestion.type}: ${suggestion.id}`)
    return res.json({ success: true, applied: suggestion.proposed })
  } catch (err) {
    console.error('[invoice/repair/accept]', err.message)
    return res.status(500).json({ error: 'Failed to apply repair: ' + err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/invoice/compare  — cross-document comparison
// ─────────────────────────────────────────────────────────────────────────────
router.post('/compare', verify, async (req, res) => {
  const { documents } = req.body
  if (!Array.isArray(documents) || documents.length < 2) {
    return res.status(400).json({ error: 'At least 2 documents required' })
  }
  try {
    const result = compareDocuments(documents)
    return res.json({ success: true, ...result })
  } catch (err) {
    console.error('[invoice/compare]', err.message)
    return res.status(500).json({ error: 'Comparison failed: ' + err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/invoice/timeline/:id
// ─────────────────────────────────────────────────────────────────────────────
router.get('/timeline/:id', verify, invoiceScope, async (req, res) => {
  try {
    if (!req.invoiceScope.platform) {
      const [own] = await db.execute(
        'SELECT 1 FROM document_uploads WHERE upload_id = ? AND user_id IN (SELECT id FROM users WHERE company_id = ?) LIMIT 1',
        [req.params.id, req.invoiceScope.companyId]
      )
      if (!own.length) return res.status(404).json({ error: 'Upload not found' })
    }
    const timeline = await getTimeline(req.params.id)
    if (!timeline) return res.status(404).json({ error: 'Upload not found' })
    return res.json({ success: true, timeline })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/invoice/uploads  — list user's recent uploads
// ─────────────────────────────────────────────────────────────────────────────
router.get('/uploads', verify, async (req, res) => {
  try {
    const limit   = Number(req.query.limit) || 20
    const uploads = await listUploads(userId(req), limit)
    return res.json({ success: true, uploads })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/invoice/supplier/profile/:name
// ─────────────────────────────────────────────────────────────────────────────
router.get('/supplier/profile/:name', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const profile = await getProfile(decodeURIComponent(req.params.name))
    if (!profile) return res.status(404).json({ error: 'Supplier profile not found' })
    return res.json({ success: true, profile })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Analytics routes  (admin only — caller passes auth; role check optional here)
// ─────────────────────────────────────────────────────────────────────────────

router.get('/analytics', verify, invoiceScope, async (req, res) => {
  try {
    const days   = Number(req.query.days) || 30
    const result = await analytics.fullSummary(days, req.invoiceScope)
    return res.json({ success: true, ...result })
  } catch (err) {
    console.error('[invoice/analytics]', err.message)
    return res.status(500).json({ error: err.message })
  }
})

router.get('/analytics/suppliers', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const data = await analytics.topSuppliers(Number(req.query.limit) || 10)
    return res.json({ success: true, suppliers: data })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
})

router.get('/analytics/hscodes', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const data = await analytics.topHsCodes(Number(req.query.limit) || 15)
    return res.json({ success: true, hsCodes: data })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
})

router.get('/analytics/products', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const data = await analytics.topProducts(Number(req.query.limit) || 15)
    return res.json({ success: true, products: data })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
})

module.exports = router
