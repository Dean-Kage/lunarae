'use strict'

/**
 * server/invoice/layoutDetector.js
 * Detects the layout/format of extracted invoice text.
 * Returns: { layout, confidence, reason, headers, headerPositions }
 */

// ---------------------------------------------------------------------------
// Column name → colType mapping
// ---------------------------------------------------------------------------

const COL_TYPE_MAP = {
  desc: ['description', 'product', 'item', 'goods', 'article', 'commodity', 'name'],
  qty: ['qty', 'quantity', 'pcs', 'pieces', 'nos', 'ctns', 'cartons', 'pkgs'],
  unit: ['unit', 'uom', 'uom.'],
  unitPrice: ['unit price', 'unitprice', 'unit_price', 'price/unit', 'rate'],
  value: ['amount', 'total', 'value', 'usd', 'cny', 'eur'],
  hs: ['hs code', 'hscode', 'hs_code', 'tariff', 'commodity code'],
  packages: ['packages', 'pkgs', 'cartons', 'ctns', 'ctn', 'box'],
}

// Pre-build a flat lookup: lowercase token → colType
const TOKEN_TO_TYPE = {}
for (const [colType, tokens] of Object.entries(COL_TYPE_MAP)) {
  for (const token of tokens) {
    TOKEN_TO_TYPE[token.toLowerCase()] = colType
  }
}

// Words that indicate a header line
const HEADER_KEYWORDS = new Set([
  'description', 'product', 'item', 'goods',
  'qty', 'quantity', 'unit', 'price', 'amount',
  'total', 'value', 'hs', 'tariff',
])

/**
 * Classify a column name to a colType.
 * @param {string} name
 * @returns {'desc'|'qty'|'hs'|'unit'|'unitPrice'|'value'|'packages'|'unknown'}
 */
function classifyColumnName(name) {
  const lc = name.trim().toLowerCase()
  // Try exact match
  if (TOKEN_TO_TYPE[lc]) return TOKEN_TO_TYPE[lc]
  // Try substring match
  for (const [token, colType] of Object.entries(TOKEN_TO_TYPE)) {
    if (lc.includes(token) || token.includes(lc)) return colType
  }
  return 'unknown'
}

// ---------------------------------------------------------------------------
// Header line detection
// ---------------------------------------------------------------------------

/**
 * Check if a line looks like a header row.
 * A header has ≥2 recognised column keywords.
 * @param {string} line
 * @returns {boolean}
 */
function isHeaderLine(line) {
  const lower = line.toLowerCase()
  let hits = 0
  for (const kw of HEADER_KEYWORDS) {
    if (lower.includes(kw)) hits++
    if (hits >= 2) return true
  }
  return false
}

/**
 * Parse a header line into column metadata using character positions.
 * @param {string} line
 * @returns {{ name: string, colType: string, charStart: number, charEnd: number }[]}
 */
function parseHeaderLine(line) {
  // Split on 2+ spaces or tab characters to find columns
  const parts = []
  const re = /\S+(?:\s(?!\s)\S+)*/g
  let match
  while ((match = re.exec(line)) !== null) {
    parts.push({ name: match[0], charStart: match.index, charEnd: match.index + match[0].length })
  }

  return parts.map(p => ({
    name: p.name,
    colType: classifyColumnName(p.name),
    charStart: p.charStart,
    charEnd: p.charEnd,
  }))
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Detect the layout of an invoice document.
 *
 * @param {string} text              Extracted text
 * @param {Array}  tables            Tables array from extractor
 * @param {string} extractionMethod  Method string from extractor
 * @returns {{ layout, confidence, reason, headers, headerPositions }}
 */
function detectLayout(text, tables, extractionMethod) {
  const method = (extractionMethod || '').toLowerCase()

  // Excel / CSV from method
  if (method === 'xlsx') {
    return {
      layout: 'excel',
      confidence: 99,
      reason: 'Extraction method was xlsx',
      headers: [],
      headerPositions: [],
    }
  }
  if (method === 'csv') {
    return {
      layout: 'csv',
      confidence: 99,
      reason: 'Extraction method was csv',
      headers: [],
      headerPositions: [],
    }
  }

  const safeText = text || ''
  const lines = safeText.split(/\r?\n/)

  // Count pipe-separated lines (2+ pipes)
  const pipeLines = lines.filter(l => (l.match(/\|/g) || []).length >= 2).length
  if (pipeLines >= 3) {
    return {
      layout: 'pipe_separated',
      confidence: 95,
      reason: `Found ${pipeLines} pipe-separated lines`,
      headers: [],
      headerPositions: [],
    }
  }

  // Count tab-separated lines (3+ tabs)
  const tabLines = lines.filter(l => (l.match(/\t/g) || []).length >= 3).length
  if (tabLines >= 3) {
    return {
      layout: 'tab_separated',
      confidence: 95,
      reason: `Found ${tabLines} tab-separated lines`,
      headers: [],
      headerPositions: [],
    }
  }

  // Count numbered lines: /^\s*\d{1,4}\s+[A-Za-z]/
  const numberedLines = lines.filter(l => /^\s*\d{1,4}\s+[A-Za-z]/.test(l)).length
  if (numberedLines >= 5) {
    return {
      layout: 'numbered',
      confidence: 90,
      reason: `Found ${numberedLines} numbered item lines`,
      headers: [],
      headerPositions: [],
    }
  }

  // Chinese characters (Unicode CJK block)
  const chineseChars = (safeText.match(/[一-鿿]/g) || []).length
  if (chineseChars >= 20) {
    return {
      layout: 'chinese_export',
      confidence: 85,
      reason: `Found ${chineseChars} Chinese characters`,
      headers: [],
      headerPositions: [],
    }
  }

  // Packing list keyword
  if (/packing\s+list/i.test(safeText)) {
    return {
      layout: 'packing_list',
      confidence: 80,
      reason: 'Found "packing list" keyword',
      headers: [],
      headerPositions: [],
    }
  }

  // Look for a header line in the first 60 lines
  const searchLines = lines.slice(0, 60)
  for (let i = 0; i < searchLines.length; i++) {
    if (isHeaderLine(searchLines[i])) {
      const parsedHeaders = parseHeaderLine(searchLines[i])
      return {
        layout: 'table_aligned',
        confidence: 75,
        reason: `Header line found at line ${i + 1}`,
        headers: parsedHeaders,
        headerPositions: parsedHeaders,
      }
    }
  }

  // OCR method
  if (method.includes('ocr')) {
    return {
      layout: 'ocr',
      confidence: 70,
      reason: 'Extraction method included OCR',
      headers: [],
      headerPositions: [],
    }
  }

  // Default: headerless
  return {
    layout: 'headerless',
    confidence: 55,
    reason: 'No structural pattern detected',
    headers: [],
    headerPositions: [],
  }
}

module.exports = { detectLayout, classifyColumnName, parseHeaderLine, isHeaderLine }
