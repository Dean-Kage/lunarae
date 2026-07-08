'use strict'

/**
 * server/invoice/repairEngine.js
 *
 * Generates structured, human-readable repair suggestions for rows that
 * fail validation.  Each suggestion specifies:
 *   - what was detected
 *   - what we recommend
 *   - confidence in that recommendation
 *   - the field(s) to change
 *   - the new value(s) to apply if accepted
 *
 * Suggestions are returned in the API response and surfaced in the Review Grid.
 * When a user accepts a suggestion, the corrected value feeds back into the
 * continuous learning pipeline via POST /api/invoice/corrections.
 */

/**
 * Parse a numeric string, stripping currency symbols and commas.
 * Returns null on failure.
 */
function parseNum(raw) {
  if (raw == null) return null
  const s = String(raw).replace(/[,$€£¥]/g, '').trim()
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : null
}

/**
 * Attempt to split a merged token like "face cream2811.14" into
 * description + qty + unit_price components.
 *
 * Returns null when the token does not look like a merged numeric tail.
 */
function trySplitMergedToken(desc) {
  // Matches: <text><number><number>  e.g. "face cream2811.14"
  const m = String(desc || '').match(/^(.+?)(\d+)([\d,]*\.?\d+)$/)
  if (!m) return null

  const textPart  = m[1].trim()
  const qtyPart   = parseInt(m[2], 10)
  const pricePart = parseFloat(m[3])

  if (!textPart || !Number.isFinite(qtyPart) || !Number.isFinite(pricePart)) return null
  if (qtyPart < 1 || qtyPart > 99999) return null
  if (pricePart <= 0) return null

  return { description: textPart, quantity: qtyPart, unitPrice: pricePart }
}

/**
 * Generate repair suggestions for a single row.
 *
 * @param {object} row   - Validated row (with .validation, .validationErrors)
 * @param {object} [ctx] - Optional context: { supplierCurrency, invoiceTotal, rowIndex }
 * @returns {object[]}   - Array of suggestion objects (may be empty)
 */
function suggestRepairs(row, ctx = {}) {
  const suggestions = []
  const errors = row.validationErrors || []
  if (!errors.length) return suggestions

  const desc      = String(row.desc || row.description || '').trim()
  const qty       = Number(row.qty  || row.quantity) || 0
  const unitPrice = row.unitPrice != null ? Number(row.unitPrice) : null
  const value     = Number(row.value || row.total_value) || 0

  // ── S1: Merged numeric tail in description ──────────────────────────────────
  //   "face cream2811.14" → desc="face cream", qty=28, unitPrice=11.14
  if (desc.length > 4) {
    const split = trySplitMergedToken(desc)
    if (split) {
      const impliedValue = Math.round(split.quantity * split.unitPrice * 100) / 100
      const matchesExisting = value > 0
        ? Math.abs(impliedValue - value) / Math.max(value, 1) < 0.02
        : true

      suggestions.push({
        id:        `S1-${ctx.rowIndex ?? 0}`,
        type:      'merged_token',
        severity:  'HIGH',
        detected:  desc,
        field:     ['desc', 'qty', 'unitPrice'],
        proposed: {
          desc:      split.description,
          qty:       split.quantity,
          unitPrice: split.unitPrice,
        },
        explanation: `Merged token detected: "${desc}" → description="${split.description}", qty=${split.quantity}, unit_price=${split.unitPrice}`,
        confidence: matchesExisting ? 99 : 85,
        autoApply:  matchesExisting,
      })
    }
  }

  // ── S2: Math mismatch — implied unit price via value / qty ──────────────────
  const f3 = errors.find(e => e.startsWith('F3'))
  if (f3 && qty > 0 && value > 0) {
    const impliedUnit = Math.round((value / qty) * 10000) / 10000
    suggestions.push({
      id:        `S2-${ctx.rowIndex ?? 0}`,
      type:      'math_mismatch',
      severity:  'HIGH',
      detected:  `qty(${qty}) × unit_price(${unitPrice}) ≠ value(${value})`,
      field:     ['unitPrice'],
      proposed:  { unitPrice: impliedUnit },
      explanation: `Math mismatch. Implied unit_price = ${value} ÷ ${qty} = ${impliedUnit}`,
      confidence: 97,
      autoApply:  false,
    })
  }

  // ── S3: Missing description — try to pull from rawLine ────────────────────
  const f1 = errors.find(e => e.startsWith('F1'))
  if (f1 && row.rawLine) {
    const textTokens = String(row.rawLine)
      .replace(/[\d$,.]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter(t => t.length >= 2 && !/^\d+$/.test(t))
    if (textTokens.length) {
      suggestions.push({
        id:        `S3-${ctx.rowIndex ?? 0}`,
        type:      'missing_description',
        severity:  'HIGH',
        detected:  desc || '(empty)',
        field:     ['desc'],
        proposed:  { desc: textTokens.slice(0, 6).join(' ') },
        explanation: `Description appears empty. Extracted from raw line: "${textTokens.slice(0, 6).join(' ')}"`,
        confidence: 60,
        autoApply:  false,
      })
    }
  }

  // ── S4: Zero / negative value — implied from unit_price × qty ─────────────
  const f2 = errors.find(e => e.startsWith('F2'))
  if (f2 && unitPrice != null && unitPrice > 0 && qty > 0) {
    const implied = Math.round(unitPrice * qty * 100) / 100
    suggestions.push({
      id:        `S4-${ctx.rowIndex ?? 0}`,
      type:      'zero_value',
      severity:  'MEDIUM',
      detected:  `value=${value}`,
      field:     ['value'],
      proposed:  { value: implied },
      explanation: `Value is 0 but unit_price(${unitPrice}) × qty(${qty}) = ${implied}`,
      confidence: 95,
      autoApply:  qty > 1,
    })
  }

  // ── S5: Currency mismatch ──────────────────────────────────────────────────
  const curErr = errors.find(e => e.startsWith('W6'))
  if (curErr && ctx.supplierCurrency) {
    suggestions.push({
      id:        `S5-${ctx.rowIndex ?? 0}`,
      type:      'currency_mismatch',
      severity:  'LOW',
      detected:  curErr,
      field:     ['currency'],
      proposed:  { currency: ctx.supplierCurrency },
      explanation: `Invoice currency is ${ctx.supplierCurrency} but this row appears to be in a different currency`,
      confidence: 70,
      autoApply:  false,
    })
  }

  // ── S6: Duplicate product ─────────────────────────────────────────────────
  const dupErr = errors.find(e => e.startsWith('W7'))
  if (dupErr) {
    suggestions.push({
      id:        `S6-${ctx.rowIndex ?? 0}`,
      type:      'duplicate_product',
      severity:  'MEDIUM',
      detected:  desc,
      field:     ['desc'],
      proposed:  null,
      explanation: `"${desc}" appears more than once in this invoice. Verify if this is intentional.`,
      confidence: 80,
      autoApply:  false,
    })
  }

  return suggestions
}

/**
 * Generate repair suggestions for all rows in an invoice.
 *
 * @param {object[]} rows           - Validated rows
 * @param {object}   [invoiceCtx]   - { currency, invoiceTotal }
 * @returns {{ rows: object[], hasSuggestions: boolean, totalSuggestions: number }}
 */
function suggestAllRepairs(rows, invoiceCtx = {}) {
  if (!Array.isArray(rows)) {
    return { rows: [], hasSuggestions: false, totalSuggestions: 0 }
  }

  let totalSuggestions = 0
  const enriched = rows.map((row, i) => {
    const suggestions = suggestRepairs(row, {
      rowIndex:         i,
      supplierCurrency: invoiceCtx.currency,
      invoiceTotal:     invoiceCtx.invoiceTotal,
    })
    totalSuggestions += suggestions.length
    if (!suggestions.length) return row
    return { ...row, repairSuggestions: suggestions }
  })

  return {
    rows:            enriched,
    hasSuggestions:  totalSuggestions > 0,
    totalSuggestions,
  }
}

module.exports = { suggestRepairs, suggestAllRepairs, trySplitMergedToken }
