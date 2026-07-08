'use strict'

const {
  TOTAL_BOUNDARY_RE, META_RE,
  parseNum, parseInt2, extractHS, isUnit, isHsToken,
  scoreRow, calcCoverage, resolveMergedNumericTail,
} = require('./shared')

// Anchors on numbered rows:  "1  FACE CREAM  28  11.14  311.92"
const ITEM_ROW_RE = /^(\d{1,4})\s+([A-Za-z一-鿿].+)/

/**
 * Numbered-row parser.
 *
 * Handles invoices where each product line starts with an item number.
 * Groups continuation lines (descriptions that wrap), strips HS codes
 * and units from the token stream, then maps the numeric tail to
 * qty / unitPrice / value.
 *
 * Rows with no numeric value are kept as reviewRequired.
 */
function parse(text) {
  const rawLines = (text || '').split(/\r?\n/)

  // Phase A — count candidate rows to decide whether to activate
  const candidates = rawLines.filter(l => ITEM_ROW_RE.test(l.replace(/\t/g, ' ').trim()))
  if (candidates.length < 2) {
    return { rows: [], parserName: 'numbered_row', confidence: 0, parsedBy: 'numbered', coverage: 0, parseConfidence: 0, stats: { attempted: 0, extracted: 0 } }
  }

  // Phase B — group lines into item blocks
  const groups = []
  let cur = null
  for (const raw of rawLines) {
    const line = raw.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim()
    if (!line) continue
    if (META_RE.test(line)) { cur = null; continue }
    if (TOTAL_BOUNDARY_RE.test(line)) { cur = null; continue }

    const m = line.match(ITEM_ROW_RE)
    if (m) {
      // A line starting with a unit word after the number is a continuation
      const firstWord = m[2].split(/\s+/)[0]
      if (isUnit(firstWord) && cur) { cur.lines.push(line); continue }
      cur = { no: parseInt(m[1], 10), lines: [line] }
      groups.push(cur)
    } else if (cur) {
      // Section separators and all-caps headings close the current item
      if (/^[-=─*#]{3,}/.test(line) || /^[A-Z][A-Z\s]{18,}$/.test(line)) {
        cur = null
      } else {
        cur.lines.push(line)
      }
    }
  }

  // Phase C — extract fields from each group
  const result = []
  for (const { no, lines } of groups) {
    const combined = lines.join(' ').replace(/\s+/g, ' ').trim()
    if (META_RE.test(combined)) continue

    // Strip currency codes / symbols for cleaner parsing
    const norm = combined
      .replace(/\b(USD|ZWG|ZWL|CNY|RMB|EUR|GBP|HKD|AUD|CAD)\b/gi, '')
      .replace(/[$€£¥]/g, '')
      .replace(/\s+/g, ' ').trim()

    const all = norm.split(' ').filter(Boolean)
    if (all.length < 2) continue

    // Remove leading item number
    const rest = all.slice(1)

    // Separate HS codes from tokens
    let hs = null
    const tokens = []
    for (const t of rest) {
      if (isHsToken(t)) { if (!hs) hs = t.replace(/[.\s-]/g, '').slice(0, 10) }
      else              { tokens.push(t) }
    }
    if (tokens.length === 0) continue

    // Collect numeric tail from the right
    const tail   = []
    let descEnd  = tokens.length
    for (let i = tokens.length - 1; i >= 0; i--) {
      if (isUnit(tokens[i])) { descEnd = i; continue }
      const n = parseNum(tokens[i])
      if (n !== null) { tail.unshift(tokens[i]); descEnd = i }
      else            { break }
    }

    // Map tail to value / qty / unitPrice
    let value = null, qty = 1, unitPrice = null
    if (tail.length === 1) {
      value = parseNum(tail[0])
    } else if (tail.length === 2) {
      value = parseNum(tail[1])
      qty   = parseInt2(tail[0]) || 1
    } else if (tail.length >= 3) {
      value     = parseNum(tail[tail.length - 1])
      unitPrice = parseNum(tail[tail.length - 2])
      qty       = parseInt2(tail[tail.length - 3]) || parseInt2(tail[0]) || 1
    }

    const descWords = tokens.slice(0, descEnd).filter(t => !isUnit(t))
    let desc = descWords.join(' ').replace(/\s{2,}/g, ' ').trim()
    const merged = resolveMergedNumericTail(desc, value)
    if (merged) {
      desc = merged.description
      qty = merged.quantity
      unitPrice = merged.unitPrice
    }

    if (desc.length < 2 || desc.length > 400) continue
    if (/^\d+$/.test(desc)) continue

    const r = {
      no, desc, hs, qty, packages: null, unit: null,
      unitPrice: unitPrice ?? null,
      value:     value ?? 0,
      parseConfidence: 0,
      reviewRequired:  !value || value <= 0,
      rawLine: combined.slice(0, 120),
    }
    r.parseConfidence = scoreRow(r)
    result.push(r)
  }

  const coverage = calcCoverage(result)
  const avg = result.length
    ? Math.round(result.reduce((s, r) => s + r.parseConfidence, 0) / result.length)
    : 0

  return {
    rows: result,
    parserName: 'numbered_row',
    confidence: avg,
    parsedBy: 'numbered',
    coverage,
    parseConfidence: avg,
    stats: { attempted: candidates.length, extracted: result.length, reviewRequired: result.filter(r => r.reviewRequired).length },
  }
}

module.exports = { parse }
