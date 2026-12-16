'use strict'

/**
 * server/invoice/parsers.js
 *
 * Public entry point for the invoice parsing pipeline.
 * Delegates to the orchestrator which runs every compatible parser
 * and selects the best result by coverage then confidence.
 *
 * API is unchanged from the previous version:
 *   parseInvoice(text, tables, layoutInfo) → { rows, currency, invoiceTotal, parsedBy, parseConfidence, stats }
 *   normalizeRows(input) → row[]
 */

const { orchestrate }   = require('./orchestrator')
const { normalizeRows } = require('./parsers/shared')
const aiParser          = require('./parsers/aiParser')

// ─── Currency detection ────────────────────────────────────────────────────
function detectCurrency(text) {
  const matches = (text || '').match(/\b(USD|CNY|EUR|GBP|ZWG)\b/gi)
  if (matches && matches.length > 0) {
    const freq = {}
    for (const m of matches) { const u = m.toUpperCase(); freq[u] = (freq[u] || 0) + 1 }
    return Object.entries(freq).sort((a, b) => b[1] - a[1])[0][0]
  }
  if (/¥/.test(text)) return 'CNY'
  if (/€/.test(text)) return 'EUR'
  if (/£/.test(text)) return 'GBP'
  return 'USD'
}

// ─── Invoice total detection ───────────────────────────────────────────────
function detectInvoiceTotal(text) {
  const patterns = [
    /(?:grand\s+total|total\s+amount|invoice\s+total|total\s+value|amount\s+due)[:\s]*(?:[A-Z]{3}\s*)?\$?([\d,]+\.?\d*)/i,
    /total[:\s]+(?:[A-Z]{3}\s*)?\$?([\d,]+\.?\d*)/i,
  ]
  for (const re of patterns) {
    const m = (text || '').match(re)
    if (m) {
      const val = parseFloat(m[1].replace(/,/g, ''))
      if (!isNaN(val) && val > 0) return val
    }
  }
  return null
}

// ─── Public API ────────────────────────────────────────────────────────────

/**
 * Parse an invoice into structured product rows.
 *
 * @param {string} text       Extracted invoice text
 * @param {Array}  tables     Structured table objects from extractor
 * @param {Object} layoutInfo From layoutDetector
 * @returns {{ rows, currency, invoiceTotal, parsedBy, parseConfidence, stats }}
 */
function parseInvoice(text, tables, layoutInfo, extractionMethod = '') {
  const safeText     = text || ''
  const currency     = detectCurrency(safeText)
  const result = orchestrate(safeText, tables || [], layoutInfo, extractionMethod)
  // Spreadsheet: the value column of the sheet's TOTAL row. Text: the first "total" figure.
  const sheetTotal   = result.declaredTotal != null ? result.declaredTotal : null
  const invoiceTotal = sheetTotal != null ? sheetTotal : detectInvoiceTotal(safeText)

  return {
    rows:            result.rows            || [],
    currency,
    invoiceTotal,
    parsedBy:        result.parsedBy        || 'none',
    parserName:      result.parserName      || result.parsedBy || 'none',
    confidence:      result.confidence      || result.parseConfidence || 0,
    parseConfidence: result.parseConfidence || 0,
    coverage:        result.coverage        || 0,
    stats:           result.stats           || {},
    rejectedRows:    result.rejectedRows    || [],
    invoiceTotalSource: sheetTotal != null ? 'sheet' : (invoiceTotal != null ? 'text' : null),
    sheets:          result.sheets          || null,
    sheetChoice:     result.sheetChoice     || null,
  }
}

async function parseInvoiceWithAI(text, tables, layoutInfo, extractionMethod = '') {
  const deterministic = parseInvoice(text, tables, layoutInfo, extractionMethod)
  // AI is deliberately gated behind the complete deterministic cascade.
  if (deterministic.rows.length > 0 && deterministic.parseConfidence >= 55) return deterministic

  const ai = await aiParser.parse(text)
  if (!ai.rows.length || ai.confidence <= deterministic.parseConfidence) {
    deterministic.stats.aiFallback = ai.stats
    return deterministic
  }

  return {
    ...deterministic,
    rows: ai.rows,
    parsedBy: ai.parsedBy,
    parserName: ai.parserName,
    confidence: ai.confidence,
    parseConfidence: ai.parseConfidence,
    coverage: ai.coverage,
    rejectedRows: [...deterministic.rejectedRows, ...ai.rejectedRows],
    stats: {
      ...deterministic.stats,
      aiFallback: ai.stats,
      allResults: [...(deterministic.stats.allResults || []), {
        parser: 'ai_assisted', parserName: 'ai_assisted', rows: ai.rows.length,
        rejected: ai.rejectedRows.length, coverage: ai.coverage, confidence: ai.confidence,
      }],
      rowsDetected: ai.rows.length,
      rowsRejected: deterministic.rejectedRows.length + ai.rejectedRows.length,
    },
  }
}

module.exports = { parseInvoice, parseInvoiceWithAI, normalizeRows }
