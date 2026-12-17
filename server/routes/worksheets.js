'use strict'

const router   = require('express').Router()
const db       = require('../db')
const taxCodeSvc = require('../export/asycudaTaxCodes').createTaxCodeService({ db })
const verify   = require('../middleware/auth')
const log      = require('../utils/logger')
const audit    = require('../middleware/audit')
const { buildWorkbook }    = require('../export/excelExporter')
const { validateWorksheet, generateXml, declarationItems, safeFilename } = require('../export/asycudaXmlExporter')
const { getLatestRate } = require('../intelligence/rbz/rbzService')

/* ── Ensure the worksheets table exists (auto-run on first import) ──────────── */
;(async () => {
  const sql = `
    CREATE TABLE IF NOT EXISTS worksheets (
      id                INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
      company_id        INT          NOT NULL,
      user_id           INT          NOT NULL,
      boe_id            INT          NULL,
      title             VARCHAR(255) NOT NULL DEFAULT 'Customs Worksheet',
      status            ENUM('draft','reviewed','approved','exported') DEFAULT 'draft',
      importer          VARCHAR(255) NULL,
      exporter          VARCHAR(255) NULL,
      consignee         VARCHAR(255) NULL,
      supplier          VARCHAR(255) NULL,
      invoice_number    VARCHAR(100) NULL,
      invoice_date      DATE         NULL,
      transport_mode    ENUM('sea','air','road','rail','courier') NULL,
      country_of_origin VARCHAR(100) NULL,
      country_of_export VARCHAR(100) NULL,
      destination       VARCHAR(100) DEFAULT 'Zimbabwe',
      incoterms         VARCHAR(20)  NULL,
      currency          VARCHAR(3)   DEFAULT 'USD',
      exchange_rate     DECIMAL(12,6) NULL,
      invoice_value_usd DECIMAL(15,4) NULL,
      freight_usd       DECIMAL(15,4) NULL,
      insurance_usd     DECIMAL(15,4) NULL,
      cif_value_usd     DECIMAL(15,4) NULL,
      total_duty_usd    DECIMAL(15,4) NULL,
      total_vat_usd     DECIMAL(15,4) NULL,
      total_surtax_usd  DECIMAL(15,4) NULL,
      total_payable_usd DECIMAL(15,4) NULL,
      total_payable_zwg DECIMAL(15,4) NULL,
      line_items        LONGTEXT     NULL,
      notes             TEXT         NULL,
      reviewed_by       INT          NULL,
      reviewed_at       DATETIME     NULL,
      approved_by       INT          NULL,
      approved_at       DATETIME     NULL,
      created_at        TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
      updated_at        TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_ws_company (company_id),
      INDEX idx_ws_boe     (boe_id),
      INDEX idx_ws_status  (status),
      INDEX idx_ws_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  try {
    await db.query(sql)
  } catch (e) {
    console.warn('[worksheets] Table init warn:', e.message)
  }
})()

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function parseItems(row) {
  if (!row) return row
  if (row.line_items && typeof row.line_items === 'string') {
    try { row.line_items = JSON.parse(row.line_items) } catch { row.line_items = [] }
  }
  return row
}

function safeNum(v) {
  const n = parseFloat(v)
  return Number.isFinite(n) ? n : null
}

/* ══ GET /api/worksheets — list company worksheets ══════════ */
router.get('/', verify, async (req, res) => {
  const { company_id } = req.user
  const { page = 1, limit = 30, status } = req.query
  const offset = (Math.max(1, parseInt(page)) - 1) * parseInt(limit)

  const conds  = ['w.company_id = ?']
  const params = [company_id]
  if (status) { conds.push('w.status = ?'); params.push(status) }

  try {
    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total FROM worksheets w WHERE ${conds.join(' AND ')}`,
      params
    )
    const [rows] = await db.query(
      `SELECT w.id, w.title, w.status, w.importer, w.exporter, w.invoice_number,
              w.invoice_date, w.total_payable_usd, w.total_payable_zwg,
              w.created_at, w.updated_at,
              u.full_name AS created_by
       FROM worksheets w
       JOIN users u ON u.id = w.user_id
       WHERE ${conds.join(' AND ')}
       ORDER BY w.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), offset]
    )
    return res.json({ worksheets: rows, total, page: parseInt(page) })
  } catch (err) {
    console.error('[WS] list error:', err.message)
    return res.status(500).json({ error: 'Could not fetch worksheets' })
  }
})

/* ══ GET /api/worksheets/:id — single worksheet ════════════ */
router.get('/:id', verify, async (req, res) => {
  const { company_id } = req.user
  try {
    const [rows] = await db.query(
      `SELECT w.*,
              u.full_name  AS created_by_name,
              rv.full_name AS reviewed_by_name,
              ap.full_name AS approved_by_name
       FROM worksheets w
       JOIN users u ON u.id = w.user_id
       LEFT JOIN users rv ON rv.id = w.reviewed_by
       LEFT JOIN users ap ON ap.id = w.approved_by
       WHERE w.id = ? AND w.company_id = ?`,
      [req.params.id, company_id]
    )
    if (!rows.length) return res.status(404).json({ error: 'Worksheet not found' })
    return res.json({ worksheet: parseItems(rows[0]) })
  } catch (err) {
    return res.status(500).json({ error: 'Could not fetch worksheet' })
  }
})

/* ══ POST /api/worksheets — create worksheet ═══════════════ */
router.post('/', verify, audit('WORKSHEET_CREATED', 'worksheet'), async (req, res) => {
  const { company_id, id: user_id } = req.user
  const {
    title, boe_id, importer, exporter, consignee, supplier,
    invoice_number, invoice_date, transport_mode,
    country_of_origin, country_of_export, destination, incoterms,
    currency, exchange_rate,
    invoice_value_usd, freight_usd, insurance_usd,
    cif_value_usd, total_duty_usd, total_vat_usd, total_surtax_usd,
    total_payable_usd, total_payable_zwg,
    line_items, notes,
  } = req.body

  const itemsJson = line_items
    ? (typeof line_items === 'string' ? line_items : JSON.stringify(line_items))
    : null

  try {
    const [r] = await db.query(
      `INSERT INTO worksheets
         (company_id, user_id, boe_id, title, importer, exporter, consignee, supplier,
          invoice_number, invoice_date, transport_mode, country_of_origin, country_of_export,
          destination, incoterms, currency, exchange_rate,
          invoice_value_usd, freight_usd, insurance_usd, cif_value_usd,
          total_duty_usd, total_vat_usd, total_surtax_usd, total_payable_usd, total_payable_zwg,
          line_items, notes)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        company_id, user_id, boe_id || null,
        title || 'Customs Worksheet',
        importer || null, exporter || null, consignee || null, supplier || null,
        invoice_number || null, invoice_date || null, transport_mode || null,
        country_of_origin || null, country_of_export || null,
        destination || 'Zimbabwe', incoterms || null,
        currency || 'USD', safeNum(exchange_rate),
        safeNum(invoice_value_usd), safeNum(freight_usd), safeNum(insurance_usd),
        safeNum(cif_value_usd), safeNum(total_duty_usd), safeNum(total_vat_usd),
        safeNum(total_surtax_usd), safeNum(total_payable_usd), safeNum(total_payable_zwg),
        itemsJson, notes || null,
      ]
    )
    log('info', 'worksheet_created', { entity: 'worksheet', entityId: r.insertId, actorId: user_id, actorName: req.user.full_name, details: `"${title || 'Customs Worksheet'}"` })
    const [rows] = await db.query('SELECT * FROM worksheets WHERE id = ? AND company_id = ?', [r.insertId, company_id])
    return res.status(201).json({ worksheet: parseItems(rows[0]) })
  } catch (err) {
    console.error('[WS] create error:', err.message)
    return res.status(500).json({ error: 'Could not create worksheet' })
  }
})

/* ══ PUT /api/worksheets/:id — update worksheet ═══════════ */
router.put('/:id', verify, async (req, res) => {
  const { company_id, id: user_id } = req.user
  const {
    title, importer, exporter, consignee, supplier,
    invoice_number, invoice_date, transport_mode,
    country_of_origin, country_of_export, destination, incoterms,
    currency, exchange_rate,
    invoice_value_usd, freight_usd, insurance_usd,
    cif_value_usd, total_duty_usd, total_vat_usd, total_surtax_usd,
    total_payable_usd, total_payable_zwg,
    line_items, notes, status,
  } = req.body

  const itemsJson = line_items !== undefined
    ? (typeof line_items === 'string' ? line_items : JSON.stringify(line_items))
    : undefined

  const allowed_status = ['draft','reviewed','approved','exported']

  try {
    const [check] = await db.query(
      'SELECT id, status FROM worksheets WHERE id = ? AND company_id = ?',
      [req.params.id, company_id]
    )
    if (!check.length) return res.status(404).json({ error: 'Worksheet not found' })

    const updates = []
    const vals    = []

    const maybeSet = (col, val) => { if (val !== undefined) { updates.push(`${col} = ?`); vals.push(val) } }

    maybeSet('title',             title)
    maybeSet('importer',          importer)
    maybeSet('exporter',          exporter)
    maybeSet('consignee',         consignee)
    maybeSet('supplier',          supplier)
    maybeSet('invoice_number',    invoice_number)
    maybeSet('invoice_date',      invoice_date)
    maybeSet('transport_mode',    transport_mode)
    maybeSet('country_of_origin', country_of_origin)
    maybeSet('country_of_export', country_of_export)
    maybeSet('destination',       destination)
    maybeSet('incoterms',         incoterms)
    maybeSet('currency',          currency)
    maybeSet('exchange_rate',     exchange_rate !== undefined ? safeNum(exchange_rate) : undefined)
    maybeSet('invoice_value_usd', invoice_value_usd !== undefined ? safeNum(invoice_value_usd) : undefined)
    maybeSet('freight_usd',       freight_usd !== undefined ? safeNum(freight_usd) : undefined)
    maybeSet('insurance_usd',     insurance_usd !== undefined ? safeNum(insurance_usd) : undefined)
    maybeSet('cif_value_usd',     cif_value_usd !== undefined ? safeNum(cif_value_usd) : undefined)
    maybeSet('total_duty_usd',    total_duty_usd !== undefined ? safeNum(total_duty_usd) : undefined)
    maybeSet('total_vat_usd',     total_vat_usd !== undefined ? safeNum(total_vat_usd) : undefined)
    maybeSet('total_surtax_usd',  total_surtax_usd !== undefined ? safeNum(total_surtax_usd) : undefined)
    maybeSet('total_payable_usd', total_payable_usd !== undefined ? safeNum(total_payable_usd) : undefined)
    maybeSet('total_payable_zwg', total_payable_zwg !== undefined ? safeNum(total_payable_zwg) : undefined)
    maybeSet('notes',             notes)
    if (itemsJson !== undefined) { updates.push('line_items = ?'); vals.push(itemsJson) }
    if (status && allowed_status.includes(status)) {
      updates.push('status = ?')
      vals.push(status)
      if (status === 'reviewed') {
        updates.push('reviewed_by = ?', 'reviewed_at = NOW()')
        vals.push(user_id)
      }
      if (status === 'approved') {
        updates.push('approved_by = ?', 'approved_at = NOW()')
        vals.push(user_id)
      }
    }

    if (!updates.length) return res.status(400).json({ error: 'No fields to update' })

    await db.query(
      `UPDATE worksheets SET ${updates.join(', ')} WHERE id = ? AND company_id = ?`,
      [...vals, req.params.id, company_id]
    )
    const [rows] = await db.query('SELECT * FROM worksheets WHERE id = ? AND company_id = ?', [req.params.id, company_id])
    return res.json({ worksheet: parseItems(rows[0]) })
  } catch (err) {
    console.error('[WS] update error:', err.message)
    return res.status(500).json({ error: 'Could not update worksheet' })
  }
})

/* ══ DELETE /api/worksheets/:id — delete draft worksheet ══ */
router.delete('/:id', verify, async (req, res) => {
  const { company_id } = req.user
  try {
    const [check] = await db.query(
      'SELECT id, status FROM worksheets WHERE id = ? AND company_id = ?',
      [req.params.id, company_id]
    )
    if (!check.length) return res.status(404).json({ error: 'Worksheet not found' })
    if (check[0].status === 'approved') return res.status(400).json({ error: 'Cannot delete an approved worksheet' })
    await db.query('DELETE FROM worksheets WHERE id = ? AND company_id = ?', [req.params.id, company_id])
    return res.json({ deleted: true })
  } catch (err) {
    return res.status(500).json({ error: 'Could not delete worksheet' })
  }
})

/* ══ GET /api/worksheets/:id/export — Excel download ══════ */
router.get('/:id/export', verify, async (req, res) => {
  const { company_id } = req.user
  try {
    const [rows] = await db.query(
      `SELECT w.*, c.company_name, u.full_name AS created_by_name
       FROM worksheets w
       JOIN users u     ON u.id = w.user_id
       JOIN companies c ON c.id = w.company_id
       WHERE w.id = ? AND w.company_id = ?`,
      [req.params.id, company_id]
    )
    if (!rows.length) return res.status(404).json({ error: 'Worksheet not found' })
    const ws = parseItems(rows[0])

    // ── Auto-apply RBZ rate if worksheet has no exchange rate ─────────────────
    if (!ws.exchange_rate || ws.exchange_rate === 0) {
      try {
        const rbzRow = await getLatestRate('USD')
        if (rbzRow) {
          const rate = parseFloat(rbzRow.mid_rate || rbzRow.sell_rate || 0)
          if (rate > 0) {
            const effectiveDate = rbzRow.effective_date
              ? new Date(rbzRow.effective_date).toISOString().slice(0, 10)
              : null
            // Calculate ZWG total from USD total if not already set
            const payableUsd = parseFloat(ws.total_payable_usd || 0)
            const payableZwg = payableUsd > 0 ? +(payableUsd * rate).toFixed(4) : ws.total_payable_zwg

            await db.query(
              `UPDATE worksheets SET exchange_rate = ?, exchange_rate_source = 'rbz_auto',
               exchange_rate_date = ?, total_payable_zwg = ? WHERE id = ? AND company_id = ?`,
              [rate, effectiveDate, payableZwg || null, ws.id, company_id]
            ).catch(() => {})
            // Update ws object for export
            ws.exchange_rate    = rate
            ws.total_payable_zwg = payableZwg
          }
        }
      } catch { /* non-fatal — export continues with null rate */ }
    }

    const buf = buildWorkbook(ws)
    const filename = `worksheet_${ws.invoice_number || ws.id}_${new Date().toISOString().slice(0,10)}.xlsx`

    // Update status to 'exported' if it was draft/reviewed
    if (ws.status === 'draft' || ws.status === 'reviewed') {
      await db.query(
        "UPDATE worksheets SET status = 'exported' WHERE id = ? AND company_id = ?",
        [ws.id, company_id]
      ).catch(() => {})
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.setHeader('Content-Length', buf.length)
    return res.send(buf)
  } catch (err) {
    console.error('[WS] export error:', err.message)
    return res.status(500).json({ error: 'Could not generate Excel export' })
  }
})

/* ══ POST /api/worksheets/:id/export/xml — ASYCUDA XML download ══════════════
 *
 * Generates server-side ASYCUDA XML from an approved (or reviewed) worksheet.
 * Validates the worksheet before generation and returns structured errors if any
 * mandatory field is missing or a classification is unapproved.
 *
 * Security:
 *   - verifyToken: authentication required
 *   - company isolation: worksheet must belong to req.user.company_id (returns 404 otherwise)
 *   - audit trail: every generation is logged to the audit system
 *   - no values are trusted from the request body — all values come from the stored worksheet
 */
router.post('/:id/export/xml', verify, audit('WORKSHEET_XML_EXPORTED', 'worksheet'), async (req, res) => {
  const { company_id, id: user_id } = req.user
  const wsId = parseInt(req.params.id)
  if (!wsId || wsId <= 0) return res.status(400).json({ error: 'Invalid worksheet id' })

  try {
    // ── 1. Fetch worksheet with company isolation ────────────────────────────
    const [rows] = await db.query(
      `SELECT w.*, c.company_name
       FROM worksheets w
       JOIN companies c ON c.id = w.company_id
       WHERE w.id = ? AND w.company_id = ?`,
      [wsId, company_id]
    )
    // Return generic 404 — do not reveal whether the worksheet exists in another company
    if (!rows.length) return res.status(404).json({ error: 'Worksheet not found' })
    const ws = parseItems(rows[0])

    // ── 2. Approval gate ────────────────────────────────────────────────────
    // XML may only be generated from worksheets in 'reviewed' or 'approved' status.
    // 'draft' worksheets have not been signed off and must not produce declarations.
    if (ws.status === 'draft') {
      return res.status(422).json({
        error: 'DECLARATION_NOT_READY',
        message: 'XML cannot be generated from a draft worksheet. Mark it as Reviewed or Approved first.',
      })
    }

    // ── 3. Validate declaration fields ──────────────────────────────────────
    const validation = validateWorksheet(ws)
    if (!validation.valid) {
      return res.status(422).json({
        error: 'DECLARATION_VALIDATION_FAILED',
        message: 'The worksheet is missing required declaration fields.',
        fields: validation.fields,
      })
    }

    // ── 4. Resolve exchange rate ─────────────────────────────────────────────
    let rbzRate = parseFloat(ws.exchange_rate) || 0
    if (!rbzRate || rbzRate <= 0) {
      try {
        const rbzRow = await getLatestRate('USD')
        if (rbzRow) {
          rbzRate = parseFloat(rbzRow.mid_rate || rbzRow.sell_rate || 0)
        }
      } catch { /* non-fatal — will be caught by validate */ }
    }
    if (!rbzRate || rbzRate <= 0) {
      return res.status(422).json({
        error: 'DECLARATION_VALIDATION_FAILED',
        message: 'No exchange rate available. Set an exchange rate on the worksheet before exporting.',
        fields: ['exchange_rate'],
      })
    }

    // ── 5. Generate XML ──────────────────────────────────────────────────────
    // Same-tariff lines are combined into one ASYCUDA item unless the user turned it off
    // (?consolidate=0 or body.consolidate === false). Amounts are summed, never recalculated.
    const consolidate = !(req.query.consolidate === '0' || (req.body && req.body.consolidate === false))
    const xml      = generateXml(ws, rbzRate, (await taxCodeSvc.get()).codes, { consolidate })
    const filename = safeFilename(ws)
    const { items: xmlItems } = declarationItems(ws, { consolidate })
    res.setHeader('X-Asycuda-Items', String(xmlItems.length))
    res.setHeader('X-Invoice-Lines', String((ws.line_items || []).length))
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Asycuda-Items, X-Invoice-Lines')

    // ── 6. Record XML generation audit ─────────────────────────────────────
    await db.query(
      `UPDATE worksheets
       SET xml_generated_at = NOW(), xml_generated_by = ?
       WHERE id = ? AND company_id = ?`,
      [user_id, wsId, company_id]
    ).catch(() => {}) // non-fatal — audit failure must not prevent file delivery

    // Mark exported if currently reviewed
    if (ws.status === 'reviewed' || ws.status === 'approved') {
      await db.query(
        "UPDATE worksheets SET status = 'exported' WHERE id = ? AND company_id = ? AND status != 'exported'",
        [wsId, company_id]
      ).catch(() => {})
    }

    log('info', 'worksheet_xml_exported', {
      entity: 'worksheet', entityId: wsId,
      actorId: user_id, actorName: req.user.full_name,
      details: `${(ws.line_items || []).length} lines -> ${xmlItems.length} ASYCUDA items (combine=${consolidate}), exchange_rate=${rbzRate}`,
    })

    res.setHeader('Content-Type', 'application/xml; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    return res.send(xml)

  } catch (err) {
    console.error('[WS] xml export error:', err.message)
    return res.status(500).json({ error: 'Could not generate ASYCUDA XML' })
  }
})

/* ══ POST /api/worksheets/:id/apply-review — propagate approved HS to a line item ══
 *
 * When a reviewer approves (or changes) a classification via /api/customs/review/approve,
 * the approved HS is stored in classification_reviews but the worksheet line item still
 * holds the original AI-suggested HS code.  This endpoint closes that gap.
 *
 * Body:  { review_id, line_index }
 *   review_id   — classification_reviews.id of the approved review
 *   line_index  — 0-based index into ws.line_items to update
 *                 (required when line item lacks classification_review_id)
 *
 * Security:
 *   - verifyToken: authentication required
 *   - worksheet company isolation: ws.company_id must equal req.user.company_id (404 otherwise)
 *   - review company isolation: review.company_id must equal req.user.company_id (404 otherwise)
 *   - reviewer identity from authenticated session — NOT from request body
 *   - original_ai_hs preserved in line item for provenance audit
 *   - financial values recalculated when HS code changes materially
 *
 * Returns the updated worksheet.
 */
router.post('/:id/apply-review', verify, audit('WORKSHEET_REVIEW_APPLIED', 'worksheet'), async (req, res) => {
  const { company_id, id: user_id } = req.user
  const wsId = parseInt(req.params.id)
  if (!wsId || wsId <= 0) return res.status(400).json({ error: 'Invalid worksheet id' })

  const { review_id, line_index } = req.body
  if (!review_id) return res.status(400).json({ error: 'review_id is required' })
  if (line_index === undefined || line_index === null || isNaN(parseInt(line_index))) {
    return res.status(400).json({ error: 'line_index (0-based) is required' })
  }
  const lineIdx = parseInt(line_index)

  try {
    // ── 1. Fetch worksheet with company isolation ────────────────────────────
    const [wsRows] = await db.query(
      'SELECT id, company_id, status, line_items FROM worksheets WHERE id = ? AND company_id = ?',
      [wsId, company_id]
    )
    if (!wsRows.length) return res.status(404).json({ error: 'Worksheet not found' })
    const ws = parseItems(wsRows[0])

    // ── 2. Fetch review with company isolation ──────────────────────────────
    // Cross-company reviewer cannot update another company's worksheet:
    // the review must belong to the same company.
    const [revRows] = await db.query(
      `SELECT id, company_id, approved_hs, suggested_hs, status, description
       FROM classification_reviews WHERE id = ? AND company_id = ?`,
      [parseInt(review_id), company_id]
    )
    if (!revRows.length) return res.status(404).json({ error: 'Classification review not found' })
    const review = revRows[0]

    if (!['approved', 'auto_approved'].includes(review.status) || !review.approved_hs) {
      return res.status(422).json({
        error: 'REVIEW_NOT_APPROVED',
        message: 'This classification review has not been approved yet. Approve the HS code first before applying it to the worksheet.',
      })
    }

    // ── 3. Validate line_index ───────────────────────────────────────────────
    const items = Array.isArray(ws.line_items) ? ws.line_items : []
    if (lineIdx < 0 || lineIdx >= items.length) {
      return res.status(400).json({
        error: 'LINE_INDEX_OUT_OF_RANGE',
        message: `line_index ${lineIdx} is out of range — worksheet has ${items.length} line item(s)`,
      })
    }

    const item = items[lineIdx]
    const oldHs = String(item.hs_code || item.approved_hs || '').replace(/\D/g, '')
    const newHs = String(review.approved_hs).replace(/\D/g, '')
    const hsChanged = oldHs !== newHs

    // ── 4. Apply approved HS to line item ────────────────────────────────────
    // Preserve original_ai_hs for provenance. If it is already set (e.g. from a
    // previous apply-review call) keep it — only capture from the first change.
    if (!item.original_ai_hs) item.original_ai_hs = item.hs_code || item.approved_hs || null
    item.hs_code          = review.approved_hs
    item.approved_hs      = review.approved_hs
    item.review_status    = 'approved'
    item.classification_review_id = parseInt(review_id)
    item.reviewed_at      = new Date().toISOString()
    item.reviewer_id      = user_id
    item.hs_changed       = hsChanged
    if (hsChanged) item.hs_change_from = oldHs

    // ── 5. Recalculate financial values when HS changed ──────────────────────
    // Fetches new duty/VAT/excise/surtax rates for the approved HS code and
    // recalculates all per-line financial values from the stored CIF value.
    // This prevents stale duty figures surviving an HS code correction.
    if (hsChanged) {
      try {
        const tariffSvc = require('../customs-engine/services/tariffService')
        const exciseSvc  = require('../customs-engine/services/exciseService')
        const { ZW_VAT_RATE: ZWV } = require('../constants')
        const newTariff = tariffSvc.getFullTariff(newHs, 'general')
        if (newTariff) {
          const cif         = parseFloat(item.cif_value_usd || 0)
          const newDutyRate = (newTariff.duty_rate ?? 20) / 100
          const newVatRate  = (newTariff.vat_rate  ?? ZWV)  / 100
          const newExcRate  = (newTariff.excise_rate ?? 0)  / 100
          const newSurRate  = (newTariff.surtax_rate ?? 0)  / 100

          const duty      = +(cif * newDutyRate).toFixed(2)
          // Excise base = CIF + duty (per exciseService.calculateExcise — matches buildLineItem)
          const excise    = +((cif + duty) * newExcRate).toFixed(2)
          const surtax    = +(cif * newSurRate).toFixed(2)
          // VAT base = CIF + duty + excise, surtax excluded (owner decision 2026-12-14; customs/vatRule.js)
          const vatBase   = require('../customs/vatRule').vatBase({ cif, duty, excise, surtax })
          const vat       = +(vatBase * newVatRate).toFixed(2)
          const totalDuty = +(duty + excise + vat + surtax).toFixed(2)

          item.duty_rate          = newDutyRate
          item.customs_duty_usd   = duty
          item.excise_usd         = excise
          item.vat_base_usd       = +vatBase.toFixed(2)
          item.vat_usd            = vat
          item.surtax_usd         = surtax
          item.total_duty_usd     = totalDuty
          item.hs_description     = newTariff.description || item.hs_description || ''
          item._recalculated_at   = new Date().toISOString()
        }
      } catch (recalcErr) {
        console.warn('[WS] apply-review recalc warn:', recalcErr.message)
        // Non-fatal — the HS update proceeds even if recalculation fails
        item._recalc_error = 'Recalculation failed — financial values may be stale'
      }
    }

    items[lineIdx] = item

    // ── 6. Persist updated line items ────────────────────────────────────────
    await db.query(
      'UPDATE worksheets SET line_items = ? WHERE id = ? AND company_id = ?',
      [JSON.stringify(items), wsId, company_id]
    )

    log('info', 'worksheet_review_applied', {
      entity: 'worksheet', entityId: wsId,
      actorId: user_id, actorName: req.user.full_name,
      details: `review_id=${review_id}, line_index=${lineIdx}, old_hs=${oldHs}, new_hs=${newHs}, hs_changed=${hsChanged}`,
    })

    const [rows] = await db.query('SELECT * FROM worksheets WHERE id = ? AND company_id = ?', [wsId, company_id])
    return res.json({
      worksheet:       parseItems(rows[0]),
      applied_review_id: parseInt(review_id),
      line_index:      lineIdx,
      old_hs:          oldHs || null,
      new_hs:          newHs,
      hs_changed:      hsChanged,
    })

  } catch (err) {
    console.error('[WS] apply-review error:', err.message)
    return res.status(500).json({ error: 'Could not apply review to worksheet' })
  }
})

/* ══ POST /api/worksheets/from-classification — create from invoice classification ══
 *
 * Creates a worksheet directly from the output of /api/process/classify-items.
 * Auto-fetches the latest RBZ exchange rate.
 *
 * Body:
 *   line_items  — array of classified line items (from processingRoutes response)
 *   shipment    — { importer, exporter, invoice_number, invoice_date, currency, transport_mode }
 */
router.post('/from-classification', verify, audit('WORKSHEET_FROM_CLASSIFICATION', 'worksheet'), async (req, res) => {
  const { company_id, id: user_id } = req.user
  const { line_items = [], shipment = {} } = req.body

  if (!Array.isArray(line_items) || line_items.length === 0) {
    return res.status(400).json({ error: 'line_items array is required' })
  }

  try {
    // ── 1. Auto-calculate worksheet totals from line_items ─────────────────
    let total_fob     = 0
    let total_cif     = 0
    let total_duty    = 0
    let total_excise  = 0
    let total_vat     = 0
    let total_surtax  = 0

    for (const item of line_items) {
      total_fob    += parseFloat(item.fob_value_usd   || 0)
      total_cif    += parseFloat(item.cif_value_usd   || 0)
      total_duty   += parseFloat(item.customs_duty_usd || 0)
      total_excise += parseFloat(item.excise_usd       || 0)
      total_vat    += parseFloat(item.vat_usd          || 0)
      total_surtax += parseFloat(item.surtax_usd       || 0)
    }

    const total_payable_usd = +(total_duty + total_excise + total_vat + total_surtax).toFixed(4)

    // ── 2. Fetch latest RBZ rate ───────────────────────────────────────────
    let exchange_rate        = null
    let exchange_rate_source = 'manual'
    let exchange_rate_date   = null
    let total_payable_zwg    = null

    try {
      const rbzRow = await getLatestRate('USD')
      if (rbzRow) {
        exchange_rate        = parseFloat(rbzRow.mid_rate || rbzRow.sell_rate || 0)
        exchange_rate_source = 'rbz_auto'
        exchange_rate_date   = rbzRow.effective_date
          ? new Date(rbzRow.effective_date).toISOString().slice(0, 10)
          : null
        if (exchange_rate > 0 && total_payable_usd > 0) {
          total_payable_zwg = +(total_payable_usd * exchange_rate).toFixed(4)
        }
      }
    } catch { /* non-fatal — worksheet created without rate */ }

    // ── 3. Resolve shipment header ─────────────────────────────────────────
    const title = shipment.invoice_number
      ? `Worksheet — Invoice ${shipment.invoice_number}`
      : `Worksheet — ${new Date().toISOString().slice(0, 10)}`

    const transport_mode_raw = String(shipment.transport_mode || '').toLowerCase()
    const VALID_MODES = ['sea','air','road','rail','courier']
    const transport_mode = VALID_MODES.includes(transport_mode_raw) ? transport_mode_raw : null

    // ── 4. Insert worksheet ────────────────────────────────────────────────
    const [r] = await db.query(
      `INSERT INTO worksheets
         (company_id, user_id, title, importer, exporter,
          invoice_number, invoice_date, transport_mode,
          currency, exchange_rate, exchange_rate_source, exchange_rate_date,
          invoice_value_usd, cif_value_usd,
          total_duty_usd, total_vat_usd, total_surtax_usd,
          total_payable_usd, total_payable_zwg,
          line_items, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        company_id, user_id,
        title,
        shipment.importer || null,
        shipment.exporter || null,
        shipment.invoice_number || null,
        shipment.invoice_date   || null,
        transport_mode,
        shipment.currency || 'USD',
        exchange_rate,
        exchange_rate_source,
        exchange_rate_date,
        +total_fob.toFixed(4),
        +total_cif.toFixed(4),
        +total_duty.toFixed(4),
        +total_vat.toFixed(4),
        +total_surtax.toFixed(4),
        total_payable_usd,
        total_payable_zwg,
        JSON.stringify(line_items),
        'draft',
      ]
    )

    const worksheetId = r.insertId
    log('info', 'worksheet_from_classification', {
      entity: 'worksheet', entityId: worksheetId,
      actorId: user_id, actorName: req.user.full_name,
      details: `${line_items.length} items, total_payable_usd=${total_payable_usd}`,
    })

    return res.status(201).json({
      worksheet_id: worksheetId,
      redirect:     `/worksheet/${worksheetId}`,
      totals: {
        total_fob_usd:     +total_fob.toFixed(2),
        total_cif_usd:     +total_cif.toFixed(2),
        total_duty_usd:    +total_duty.toFixed(2),
        total_vat_usd:     +total_vat.toFixed(2),
        total_surtax_usd:  +total_surtax.toFixed(2),
        total_payable_usd,
        total_payable_zwg,
        exchange_rate,
        exchange_rate_source,
        exchange_rate_date,
      },
    })

  } catch (err) {
    console.error('[WS] from-classification error:', err.message)
    return res.status(500).json({ error: 'Could not create worksheet from classification' })
  }
})

/* ══ POST /api/worksheets/from-boe/:boeId — create from BOE ══ */
router.post('/from-boe/:boeId', verify, audit('WORKSHEET_FROM_BOE', 'worksheet'), async (req, res) => {
  const { company_id, id: user_id } = req.user
  try {
    const [boeRows] = await db.query(
      'SELECT * FROM boes WHERE id = ? AND company_id = ?',
      [req.params.boeId, company_id]
    )
    if (!boeRows.length) return res.status(404).json({ error: 'BOE not found' })
    const boe = boeRows[0]

    let lineItems = []
    if (boe.result_json) {
      try {
        const parsed = JSON.parse(boe.result_json)
        lineItems = Array.isArray(parsed) ? parsed : (parsed.line_items || [])
      } catch { /* malformed JSON — start with empty */ }
    }

    const [r] = await db.query(
      `INSERT INTO worksheets
         (company_id, user_id, boe_id, title, importer, exporter,
          total_duty_usd, total_vat_usd, total_payable_usd, line_items)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        company_id, user_id, boe.id,
        `Worksheet — BOE #${boe.id}`,
        boe.importer, boe.exporter,
        boe.total_duty, boe.total_vat, boe.total_payable,
        JSON.stringify(lineItems),
      ]
    )
    const [rows] = await db.query('SELECT * FROM worksheets WHERE id = ? AND company_id = ?', [r.insertId, company_id])
    log('info', 'worksheet_from_boe', { entity: 'worksheet', entityId: r.insertId, actorId: user_id, actorName: req.user.full_name, details: `from BOE #${boe.id}` })
    return res.status(201).json({ worksheet: parseItems(rows[0]) })
  } catch (err) {
    console.error('[WS] from-boe error:', err.message)
    return res.status(500).json({ error: 'Could not create worksheet from BOE' })
  }
})

module.exports = router
