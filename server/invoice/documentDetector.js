'use strict'

/**
 * server/invoice/documentDetector.js
 *
 * Automatically classify an uploaded document as:
 *   commercial_invoice | packing_list | bill_of_lading | air_waybill |
 *   certificate_of_origin | insurance_certificate | boe_xml | unknown
 *
 * Operates purely on extracted text — no AI required.
 * Called before parsing so downstream code can tailor its approach.
 */

// ── Detector rules ────────────────────────────────────────────────────────────
// Each rule: { type, patterns[], minHits }
// type is returned if ≥ minHits pattern matches are found in the text.

const RULES = [
  {
    type:    'boe_xml',
    minHits: 1,
    patterns: [
      /<SAD_Declaration/i,
      /<asycuda/i,
      /<BOE>/i,
      /<GoodsDeclaration/i,
    ],
  },
  {
    type:    'bill_of_lading',
    minHits: 2,
    patterns: [
      /\bbill\s+of\s+lading\b/i,
      /\bB\/L\s*(NO|NO\.|NUMBER|#)/i,
      /\bB\/L\b/i,
      /\bcarrier\b/i,
      /\bvessel\s+(name|voyage)/i,
      /\bcontainer\s+(no|number|seal)/i,
      /\bseal\s+(no|number)\b/i,
      /\bfreight\s+(prepaid|collect)\b/i,
      /\bplace\s+of\s+receipt\b/i,
      /\bport\s+of\s+discharge\b/i,
    ],
  },
  {
    type:    'air_waybill',
    minHits: 2,
    patterns: [
      /\bair\s+waybill\b/i,
      /\bAWB\s*(NO|NO\.|NUMBER|#)/i,
      /\bAWB\b/i,
      /\bflight\s+(no|number)\b/i,
      /\bairport\s+of\s+(departure|destination)/i,
      /\bchargeable\s+weight\b/i,
      /\brate\s+charge\b/i,
    ],
  },
  {
    type:    'certificate_of_origin',
    minHits: 2,
    patterns: [
      /\bcertificate\s+of\s+origin\b/i,
      /\bcountry\s+of\s+origin\b/i,
      /\bform\s+[A-Z]\b/i,
      /\bsadc\s+certificate\b/i,
      /\bafta\b/i,
      /\bpreferential\s+(tariff|treatment)\b/i,
      /\boriginating\s+(goods|products|materials)\b/i,
    ],
  },
  {
    type:    'insurance_certificate',
    minHits: 2,
    patterns: [
      /\binsurance\s+(certificate|policy|cover(age)?)\b/i,
      /\bpolicy\s+(no|number)\b/i,
      /\binsurer\b/i,
      /\bunderwriter\b/i,
      /\bpremium\b/i,
      /\bsum\s+insured\b/i,
      /\ball\s+risks\b/i,
    ],
  },
  {
    type:    'packing_list',
    minHits: 2,
    patterns: [
      /\bpacking\s+list\b/i,
      /\bpacking\s+details\b/i,
      /\bnet\s+weight\b/i,
      /\bgross\s+weight\b/i,
      /\bcartons?\b/i,
      /\bpallets?\b/i,
      /\bcbm\b/i,
      /\bmeasurements?\b/i,
      /\bdimensions?\b/i,
    ],
  },
  {
    type:    'commercial_invoice',
    minHits: 2,
    patterns: [
      /\bcommercial\s+invoice\b/i,
      /\bproforma\s+invoice\b/i,
      /\binvoice\s*(no|number|#|date)\b/i,
      /\binvoice\b/i,
      /\bexporter\b|\bseller\b|\bsupplier\b/i,
      /\bimporter\b|\bbuyer\b|\bconsignee\b/i,
      /\btotal\s+(amount|value|usd|cny|eur|fob|cif)\b/i,
      /\bunit\s+price\b/i,
      /\bdescription\s+of\s+goods\b/i,
    ],
  },
]

/**
 * Detect the document type from extracted text.
 *
 * @param {string} text - Extracted document text
 * @param {string[]} [tables] - Table rows as strings (for XML/structured detection)
 * @returns {{ type, confidence, reason }}
 */
function detectDocumentType(text, tables) {
  const safeText = String(text || '')

  // First: check structured tables for BOE XML markers
  if (tables && tables.length > 0) {
    const tableStr = JSON.stringify(tables)
    if (/<SAD_Declaration|<asycuda|<GoodsDeclaration/i.test(tableStr)) {
      return { type: 'boe_xml', confidence: 99, reason: 'XML declaration tags found in table data' }
    }
  }

  const results = []
  for (const rule of RULES) {
    let hits = 0
    const matchedPatterns = []
    for (const pattern of rule.patterns) {
      if (pattern.test(safeText)) { hits++; matchedPatterns.push(pattern.toString()) }
    }
    if (hits >= rule.minHits) {
      const confidence = Math.min(99, 60 + hits * 10)
      results.push({ type: rule.type, hits, confidence, matchedPatterns })
    }
  }

  if (results.length === 0) {
    return { type: 'unknown', confidence: 40, reason: 'No document type signals found' }
  }

  // Prefer by hits then confidence
  results.sort((a, b) => b.hits - a.hits || b.confidence - a.confidence)
  const best = results[0]
  return {
    type:       best.type,
    confidence: best.confidence,
    reason:     `Matched ${best.hits} pattern(s): ${best.matchedPatterns.slice(0, 3).join(', ')}`,
  }
}

module.exports = { detectDocumentType }
