'use strict'

// Lines that terminate the product table
const TOTAL_BOUNDARY_RE = /^\s*(grand\s+total|total\s+cif|total\s+fob|total\s+amount|total\s+value|total\s+usd|total\s+price|sub[\s-]?total|subtotal|amount\s+due|net\s+amount|total\s*:)/i

// Summary/charge lines that carry only a label and an amount, e.g.
// "FOB total: 14833.00", "CIF TOTAL USD: 16463", "Freight: 1450", "Insurance 180".
// Anchored to the whole line so real goods ("Freight forwarding straps") survive.
const SUMMARY_LINE_RE = /^\s*(fob|cif|cfr|c\s*&\s*f|cnf|exw|fca|dap|ddp)?\s*(total|sub[\s-]?total|grand\s+total|freight|insurance|ins\.?|shipping|handling|discount|deposit|balance(\s+due)?|tax|vat|gst|duty|duties|(bank|other|packing|handling)\s+charges?|charges?)?\s*(total|value|amount|cost|charges?)?\s*(in\s+)?(usd|us\$|cny|rmb|eur|gbp|zar|zwg)?\s*[:=\-–]?\s*(usd|us\$|\$|cny|rmb|eur|gbp|zar|zwg)?\s*[\d.,\s]*$/i
function isSummaryLine(text) {
  const t = String(text || '').trim()
  if (!t || !/[a-z]/i.test(t)) return false
  return SUMMARY_LINE_RE.test(t)
}

// Lines that are definitively metadata — never a product row.
// Pattern requires the keyword to appear at the START of a trimmed line (with optional colon/dash).
const META_RE = /^\s*(proforma\s+invoice\b|commercial\s+invoice\b|invoice\s*$|bill\s+of\s+lading\b|packing\s+list\b|invoice\s*(no|number|#|date|ref|to|from)\b|exporter\b|shipper\b|consignee\b|notify\s+party\b|importer\b|buyer\b|seller\b|address\b|phone\b|tel\b|telephone\b|fax\b|email\b|date\s*[:\-–]|port\s+of\s+(loading|discharge|destination|entry)|country\s+of\s+(origin|destination)|payment\s+terms\b|delivery\s+terms\b|incoterms?\b|bank\b|swift\b|certificate\s+(no|number)\b|signature\b|page\s+\d+\s*(of\s+\d+)?$|vessel\b|flight\b|ref\s+no\b|po\s+no\b|contract\s+no\b|lc\s+no\b|date\s+of\s+(issue|shipment|departure|arrival)\b|ship\s+date\b|departure\s+date\b)/i

// Column header keywords used to detect the header row
const HEADER_KEYWORDS = [
  'description', 'product', 'item', 'goods', 'commodity', 'article', 'particulars',
  'qty', 'quantity', 'pcs', 'packages', 'cartons',
  'unit price', 'unit_price', 'unitprice', 'price', 'rate',
  'amount', 'total', 'value',
  'hs code', 'hscode', 'tariff', 'hs',
]

function countHeaderKeywords(line) {
  const lc = line.toLowerCase()
  let count = 0
  for (const kw of HEADER_KEYWORDS) {
    if (lc.includes(kw)) count++
  }
  return count
}

function findHeaderLine(lines) {
  for (let i = 0; i < lines.length; i++) {
    if (countHeaderKeywords(lines[i]) >= 2) return i
  }
  return -1
}

// Parse a numeric string — handles commas, currency symbols.
// Rejects mixed strings like "500ML" to prevent product name tokens
// from being misinterpreted as quantities.
function parseNum(str) {
  if (str == null) return null
  const s = String(str).replace(/[$€£¥,\s]/g, '').trim()
  if (s === '' || s === '-') return null
  // Must be a pure number — no letters after stripping currency chars
  if (!/^-?\d+\.?\d*$/.test(s) && !/^-?\d*\.\d+$/.test(s)) return null
  const n = parseFloat(s)
  return isNaN(n) ? null : n
}

// Parse an integer string
function parseInt2(str) {
  if (str == null) return null
  const s = String(str).replace(/,/g, '').trim()
  const n = parseInt(s, 10)
  return isNaN(n) ? null : n
}

// Extract an HS code from arbitrary text
function extractHS(str) {
  const m = String(str || '').match(/\b(\d{6,10})\b/)
  return m ? m[1] : null
}

// Test whether a string looks like an HS code
function isHsToken(t) {
  return /^\d{6,10}$/.test(String(t).replace(/[.\s-]/g, ''))
}

// Unit words that separate description from qty
const UNIT_SET = new Set([
  'pcs','pc','set','sets','kg','kgs','g','gram','grams',
  'ctn','ctns','carton','cartons','box','boxes','ea','nos',
  'pair','pairs','unit','units','mt','ton','tons',
  'bag','bags','roll','rolls','sheet','sheets','pkg',
  'l','ltr','litre','litres','m','mts','meter','meters',
  'ft','inch','pkt','pack','packs','piece','pieces',
  'bale','bales','drum','drums','can','cans','bottle','bottles',
])
function isUnit(w) {
  return UNIT_SET.has(String(w).toLowerCase().replace(/[.,]/g, ''))
}

// Column type classifier
const COL_TYPE_MAP = [
  ['desc',      ['description','product','item','goods','commodity','article','name','particulars','details']],
  ['qty',       ['qty','quantity','pcs','pieces','nos','units']],
  ['packages',  ['packages','pkgs','cartons','ctns','ctn','boxes','carton']],
  ['unit',      ['unit','uom','u/m']],
  ['unitPrice', ['unit price','unit_price','unitprice','price/unit','rate','unit cost','price per unit']],
  ['value',     ['amount','total','value','usd','cny','eur','gbp','fob','cif','price']],
  ['hs',        ['hs code','hscode','hs_code','tariff','commodity code','hs no','tariff code','harmonized']],
]

function classifyColumn(name) {
  const lc = name.trim().toLowerCase()
  // A blank header is not a column we know ("".includes is always true — it used to become "desc")
  if (!lc) return 'unknown'
  for (const [type, tokens] of COL_TYPE_MAP) {
    for (const token of tokens) {
      if (lc === token || lc.includes(token) || (lc.length >= 3 && token.includes(lc))) return type
    }
  }
  return 'unknown'
}

// Confidence scoring for a normalized row
const GOODS_RE = /cloth|garment|fabric|electron|phone|computer|food|fruit|grain|chemical|plastic|metal|steel|wood|furniture|toy|machine|equipment|vehicle|cosmet|medicine|pharma|alcohol|starch|reducer|stabiliz|polymer|resin|adhesive|coating|pigment|cream|lotion|serum|oil|soap|shampoo|perfume|powder|battery|cable|panel|brush|paste|liquid|gel|spray/i

function scoreRow(row) {
  let score = 45
  const desc = String(row.desc || '')
  if (/[A-Za-z]{3,}/.test(desc)) score += 15
  if (desc.length >= 3 && desc.length <= 200) score += 10
  if (row.value != null && row.value > 0 && row.value < 1e8) score += 20
  if (row.qty != null && row.qty > 0 && row.qty < 1e6) score += 5
  if (row.hs && /^\d{6,10}$/.test(String(row.hs))) score += 5
  if (GOODS_RE.test(desc)) score += 5
  if (desc.length < 3) score -= 25
  if (!row.value || row.value <= 0) score -= 20
  if (row.unitPrice && row.qty && row.value) {
    const calc = row.unitPrice * row.qty
    if (Math.abs(calc - row.value) / Math.max(row.value, 1) <= 0.05) score += 5
  }
  return Math.max(0, Math.min(100, score))
}

// Coverage = % of rows with desc AND value > 0
function calcCoverage(rows) {
  if (!rows || rows.length === 0) return 0
  const valid = rows.filter(r => r.desc && r.desc.trim().length > 0 && r.value > 0).length
  return Math.round((valid / rows.length) * 100)
}

// Preserve the long-standing BOE field names while also exposing Phase 8A's
// public row contract. Consumers can migrate without an API flag day.
function canonicalizeRow(row, index = 0) {
  const desc = String(row.desc ?? row.description ?? '').trim()
  const rawQty = Number(row.qty ?? row.quantity)
  const qty = rawQty > 0 ? rawQty : 1
  const rawUnitPrice = row.unitPrice ?? row.unit_price
  const unitPrice = rawUnitPrice != null && Number.isFinite(Number(rawUnitPrice))
    ? Number(rawUnitPrice) : null
  const value = Math.max(0, Number(row.value ?? row.total_value) || 0)
  const hs = row.hs ?? row.hs_code ?? null
  const confidence = Number(row.parseConfidence ?? row.confidence) || 0

  return {
    ...row,
    no: row.no ?? (index + 1),
    desc, hs, qty, unitPrice, value, parseConfidence: confidence,
    description: desc,
    quantity: qty,
    unit_price: unitPrice,
    total_value: value,
    hs_code: hs,
    confidence,
  }
}

function rejectionReason(row) {
  const desc = String(row?.desc ?? row?.description ?? '').trim()
  const raw = String(row?.rawLine || desc).trim()
  if (!desc) return 'Missing product description'
  if (TOTAL_BOUNDARY_RE.test(desc) || TOTAL_BOUNDARY_RE.test(raw)) return 'Invoice total or summary row'
  if (isSummaryLine(desc) || isSummaryLine(raw)) return 'Invoice total or summary row'
  if (META_RE.test(desc) || META_RE.test(raw)) return 'Invoice header or party metadata'
  if (countHeaderKeywords(desc) >= 2) return 'Column header row'
  // A model-code-only description ("68142-47A") is kept when the line has a value AND an HS code —
  // dropping it would make the declaration short; it is flagged for review instead.
  const codedLine = Number(row?.value ?? row?.total_value) > 0 && /^\d{6,10}$/.test(String(row?.hs ?? row?.hs_code ?? '').replace(/\D/g, ''))
  if (!/[A-Za-z\u3400-\u9fff]{2,}/.test(desc) && !codedLine) return 'Description does not contain a product name'
  const hasCommercialSignal = Number(row?.value ?? row?.total_value) > 0 ||
    Number(row?.unitPrice ?? row?.unit_price) > 0 || row?.hs || row?.hs_code || /\d/.test(raw)
  if (!hasCommercialSignal) return 'No quantity, HS code, or monetary value detected'
  return null
}

// Resolve a text token whose numeric columns were collapsed by PDF/OCR. Every
// possible quantity/unit-price boundary is tested against the line total; no
// supplier, product, quantity width, or price width is hard-coded.
function resolveMergedNumericTail(description, amount) {
  const match = String(description || '').trim().match(/^(.*?[A-Za-z\u3400-\u9fff])\s*([0-9][0-9.,]*)$/)
  if (!match || !(Number(amount) > 0)) return null
  const desc = match[1].trim()
  const compact = match[2].replace(/,/g, '')
  const candidates = []

  for (let qtyEnd = 1; qtyEnd < compact.length; qtyEnd++) {
    const qtyText = compact.slice(0, qtyEnd)
    const priceText = compact.slice(qtyEnd)
    if (!/^\d+$/.test(qtyText) || !/^\d*\.?\d+$/.test(priceText)) continue
    const quantity = Number(qtyText)
    const unitPrice = Number(priceText)
    if (!(quantity > 0 && quantity < 1e7 && unitPrice > 0 && unitPrice < 1e9)) continue
    const relativeError = Math.abs(quantity * unitPrice - Number(amount)) / Math.max(Number(amount), 1)
    candidates.push({ description: desc, quantity, unitPrice, relativeError })
  }

  // OCR often drops the decimal point. Try currency-style decimal scales too.
  if (!compact.includes('.') && /^\d+$/.test(compact)) {
    for (let qtyEnd = 1; qtyEnd < compact.length; qtyEnd++) {
      const quantity = Number(compact.slice(0, qtyEnd))
      const priceDigits = compact.slice(qtyEnd)
      for (let scale = 1; scale <= Math.min(4, priceDigits.length - 1); scale++) {
        const unitPrice = Number(priceDigits) / (10 ** scale)
        const relativeError = Math.abs(quantity * unitPrice - Number(amount)) / Math.max(Number(amount), 1)
        candidates.push({ description: desc, quantity, unitPrice, relativeError })
      }
    }
  }

  candidates.sort((a, b) => a.relativeError - b.relativeError)
  return candidates[0]?.relativeError <= 0.015 ? candidates[0] : null
}

// Normalize a row array — guarantees all fields, coerces types
function normalizeRows(input) {
  const arr = Array.isArray(input) ? input
    : (input && Array.isArray(input.rows)) ? input.rows
    : []
  return arr.map((r, i) => canonicalizeRow({
    no:              r.no             ?? (i + 1),
    desc:            String(r.desc ?? r.description ?? '').trim(),
    hs:              r.hs ?? r.hs_code ?? null,
    qty:             Number(r.qty ?? r.quantity) > 0 ? Number(r.qty ?? r.quantity) : 1,
    packages:        r.packages       != null ? Number(r.packages) : null,
    unit:            r.unit           || null,
    unitPrice:       (r.unitPrice ?? r.unit_price) != null ? Number(r.unitPrice ?? r.unit_price) : null,
    value:           Math.max(0, Number(r.value ?? r.total_value) || 0),
    parseConfidence: r.parseConfidence ?? r.confidence ?? 0,
    reviewRequired:  r.reviewRequired  ?? false,
    rawLine:         r.rawLine         || '',
  }, i))
}

// Adaptive cell splitter — handles tabs, pipes, double-space, single-space, concatenated
function extractCells(line) {
  const trimmed = line.trim()

  // 1. Tab-separated
  if (trimmed.includes('\t')) {
    const cells = trimmed.split('\t').map(c => c.trim()).filter(Boolean)
    if (cells.length >= 2) return cells
  }

  // 2. Pipe-separated
  if ((trimmed.match(/\|/g) || []).length >= 2) {
    const cells = trimmed.split('|').map(c => c.trim()).filter(Boolean)
    if (cells.length >= 2) return cells
  }

  // 3. Double-space (standard column alignment)
  const dbl = trimmed.split(/\s{2,}/).map(c => c.trim()).filter(Boolean)
  if (dbl.length >= 3) return dbl
  if (dbl.length === 2) {
    // 2 cells: might be desc + value — still usable
    return dbl
  }

  // 4. Single-space with right-grouped numerics
  // "face cream 28 11.14 311.92" — group trailing numbers separately from text
  const tokens = trimmed.split(/\s+/)
  let rightBoundary = tokens.length
  for (let i = tokens.length - 1; i >= 0; i--) {
    const clean = tokens[i].replace(/[$€£¥,]/g, '')
    if (/^\d+\.?\d*$/.test(clean)) {
      rightBoundary = i
    } else {
      break
    }
  }
  if (rightBoundary < tokens.length && rightBoundary > 0) {
    const descPart = tokens.slice(0, rightBoundary).join(' ')
    const numParts = tokens.slice(rightBoundary).map(t => t.replace(/[$€£¥]/g, ''))
    return [descPart, ...numParts]
  }

  // 5. Concatenated text+digits boundary
  // "face cream28$11.14$311.92" — no space between desc and numbers
  const concatM = trimmed.match(/^([A-Za-z][A-Za-z\s,.()\-&/'%]*?[A-Za-z])\s*([$€£¥]?\d[\d$€£¥.,\s]*)$/)
  if (concatM) {
    const textPart = concatM[1].trim()
    const rawNums  = concatM[2].replace(/[$€£¥]/g, ' ').trim()
    const nums     = rawNums.split(/[\s,]+/).filter(t => /^\d/.test(t) && t.length > 0)
    if (textPart.length >= 2 && nums.length >= 1) return [textPart, ...nums]
  }

  // Fallback
  return dbl.length > 0 ? dbl : [trimmed]
}

// Map an array of cells to a structured row using column type hints
function mapCellsToRow(cells, colTypes) {
  const r = { desc: null, hs: null, qty: null, packages: null, unit: null, unitPrice: null, value: null }

  if (colTypes && colTypes.length > 0) {
    for (let i = 0; i < Math.min(cells.length, colTypes.length); i++) {
      const raw  = cells[i]
      const cell = raw.replace(/[$€£¥]/g, '').trim()
      switch (colTypes[i]) {
        case 'desc':      if (!r.desc || !r.desc.trim()) r.desc = raw.trim(); break // first non-empty description column wins
        case 'qty':       r.qty       = parseInt2(cell) || null; break
        case 'unit':      r.unit      = raw.trim() || null; break
        case 'unitPrice': r.unitPrice = parseNum(cell); break
        case 'value':     r.value     = parseNum(cell); break
        case 'hs':        r.hs        = extractHS(cell); break
        case 'packages':  r.packages  = parseInt2(cell) || null; break
        // unknown columns are ignored
      }
    }
  }

  // Heuristic fill-ins when column mapping is incomplete
  if (r.value == null) {
    // Take the last positive decimal from cells
    for (let i = cells.length - 1; i >= 0; i--) {
      const n = parseNum(cells[i].replace(/[$€£¥]/g, ''))
      if (n !== null && n > 0) { r.value = n; break }
    }
  }
  if (r.desc == null || r.desc.trim() === '') {
    // First cell that contains letters
    r.desc = cells.find(c => /[A-Za-z]{2,}/.test(c)) || cells[0] || null
  }

  return r
}

module.exports = {
  TOTAL_BOUNDARY_RE,
  META_RE,
  HEADER_KEYWORDS,
  countHeaderKeywords,
  findHeaderLine,
  parseNum,
  parseInt2,
  extractHS,
  isHsToken,
  isUnit,
  classifyColumn,
  scoreRow,
  calcCoverage,
  canonicalizeRow,
  rejectionReason,
  resolveMergedNumericTail,
  normalizeRows,
  extractCells,
  mapCellsToRow,
}
