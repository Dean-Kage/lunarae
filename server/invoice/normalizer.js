'use strict'

/**
 * server/invoice/normalizer.js
 *
 * Converts the internal parse result into the Universal Invoice JSON Schema.
 *
 * Output schema:
 * {
 *   supplier:       string,
 *   currency:       string,
 *   invoice_number: string | null,
 *   invoice_date:   string | null,
 *   invoice_total:  number,
 *   computed_total: number,
 *   totals_match:   boolean | null,
 *   document_type:  string,
 *   rows: [{
 *     no:          number,
 *     description: string,
 *     hs_code:     string | null,
 *     quantity:    number,
 *     unit:        string | null,
 *     unit_price:  number | null,
 *     value:       number,
 *     confidence:  number,
 *     validation:  'PASS' | 'WARN' | 'FAIL',
 *     repair:      boolean,
 *   }],
 *   meta: {
 *     parser_used:        string,
 *     extraction_method:  string,
 *     layout:             string,
 *     parse_confidence:   number,
 *     coverage:           number,
 *     rows_detected:      number,
 *     rows_rejected:      number,
 *     diagnostics:        object,
 *   }
 * }
 *
 * Legacy field names are kept on each row so existing BOE/classification code
 * continues to work without modification.
 */

// ── Metadata extraction from raw text ────────────────────────────────────────

function extractSupplier(text) {
  const safeText = String(text || '')
  const patterns = [
    /(?:exporter|seller|supplier|from)\s*[:\-–]\s*(.+)/i,
    /(?:issued by|issued to)\s*[:\-–]\s*(.+)/i,
  ]
  for (const re of patterns) {
    const m = safeText.match(re)
    if (m) return m[1].trim().slice(0, 120)
  }
  return ''
}

function extractInvoiceNumber(text) {
  const m = String(text || '').match(
    /(?:invoice\s*(?:no|number|#|ref)|inv\.?\s*(?:no|#))[:\s#]*([A-Z0-9\-\/]{3,30})/i
  )
  return m ? m[1].trim() : null
}

function extractInvoiceDate(text) {
  const m = String(text || '').match(
    /(?:invoice\s*date|date\s*of\s*issue|date)[:\s]*(\d{1,2}[\s\/\-\.]\w+[\s\/\-\.]\d{2,4}|\d{4}[\-\/]\d{2}[\-\/]\d{2})/i
  )
  return m ? m[1].trim() : null
}

// ── Row normalizer ────────────────────────────────────────────────────────────

function normalizeRow(row, index) {
  const desc      = String(row.desc ?? row.description ?? '').trim()
  const qty       = Number(row.qty ?? row.quantity) > 0 ? Number(row.qty ?? row.quantity) : 1
  const unitPrice = (row.unitPrice ?? row.unit_price) != null
    ? Number(row.unitPrice ?? row.unit_price)
    : null
  const value     = Math.max(0, Number(row.value ?? row.total_value) || 0)
  const hs        = String(row.hs ?? row.hs_code ?? '').trim() || null
  const confidence = Number(row.confidence ?? row.parseConfidence) || 0

  const normalized = {
    no:          row.no ?? (index + 1),
    description: desc,
    hs_code:     hs,
    quantity:    qty,
    unit:        row.unit || null,
    unit_price:  unitPrice,
    value,
    confidence,
    validation:  row.validation  || 'PASS',
    repair:      row.repair      || false,

    // Legacy aliases — kept for BOE / classification pipeline compatibility
    desc,
    hs,
    qty,
    unitPrice,
    total_value: value,
    parseConfidence: confidence,
    reviewRequired: row.reviewRequired || (value <= 0),
    rawLine:     row.rawLine || '',
  }

  if (row.validationErrors) normalized.validationErrors = row.validationErrors
  return normalized
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Build the universal invoice JSON from pipeline outputs.
 *
 * @param {object} params
 * @param {string}   params.text            - Raw extracted text
 * @param {object[]} params.rows            - Validated rows (from rowValidator)
 * @param {string}   params.currency        - Detected currency
 * @param {number}   params.invoiceTotal    - Declared invoice total
 * @param {object}   params.totalsResult    - From totalChecker
 * @param {string}   params.documentType    - From documentDetector
 * @param {object}   params.layoutInfo      - From layoutDetector
 * @param {object}   params.parseResult     - Full orchestrator result
 * @param {string}   params.extractionMethod
 * @param {object}   params.extractionDiagnostics
 * @returns {object} Universal invoice JSON
 */
function buildUniversalResponse(params) {
  const {
    text              = '',
    rows              = [],
    currency          = 'USD',
    invoiceTotal      = null,
    totalsResult      = {},
    documentType      = 'unknown',
    layoutInfo        = {},
    parseResult       = {},
    extractionMethod  = '',
    extractionDiagnostics = {},
    validationSummary = {},
  } = params

  const normalizedRows = rows.map(normalizeRow)
  const computedTotal  = normalizedRows.reduce((s, r) => s + r.value, 0)

  return {
    supplier:       extractSupplier(text),
    currency,
    invoice_number: extractInvoiceNumber(text),
    invoice_date:   extractInvoiceDate(text),
    invoice_total:  invoiceTotal != null ? invoiceTotal : Math.round(computedTotal * 100) / 100,
    computed_total: Math.round(computedTotal * 100) / 100,
    totals_match:   totalsResult.match ?? null,
    document_type:  documentType,
    rows:           normalizedRows,
    validation_summary: validationSummary,
    meta: {
      parser_used:       parseResult.parsedBy    || parseResult.parserName || 'unknown',
      extraction_method: extractionMethod,
      layout:            layoutInfo.layout        || 'unknown',
      parse_confidence:  parseResult.parseConfidence || parseResult.confidence || 0,
      coverage:          parseResult.coverage     || 0,
      rows_detected:     normalizedRows.length,
      rows_rejected:     (parseResult.rejectedRows || []).length,
      diagnostics:       extractionDiagnostics    || {},
      stats:             parseResult.stats        || {},
    },
  }
}

module.exports = { buildUniversalResponse, normalizeRow }
