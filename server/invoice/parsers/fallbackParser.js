'use strict'

const {
  TOTAL_BOUNDARY_RE, META_RE,
  parseNum, parseInt2, extractHS, isUnit, isHsToken,
  scoreRow, calcCoverage, resolveMergedNumericTail,
} = require('./shared')

// Require a decimal value so we avoid false positives
const DECIMAL_END_RE = /[\d,]+\.\d{1,4}\s*$/

/**
 * Decimal-anchored fallback parser.
 *
 * Handles unnumbered invoices where each product line ends with a
 * decimal total.  Called as a last resort when no structured layout
 * is detected.
 *
 * "face cream 28 11.14 311.92" would match because it ends with a decimal.
 */
function parse(text) {
  const lines    = (text || '').split(/\r?\n/)
  const decLines = lines.filter(l => DECIMAL_END_RE.test(l.trim()))

  if (decLines.length < 1) {
    return { rows: [], parserName: 'space_separated', confidence: 0, parsedBy: 'fallback', coverage: 0, parseConfidence: 0, stats: { attempted: 0, extracted: 0 } }
  }

  const result = []
  let no = 1

  for (const raw of lines) {
    const line    = raw.trim()
    if (!line || !DECIMAL_END_RE.test(line)) continue
    if (META_RE.test(line) || TOTAL_BOUNDARY_RE.test(line)) continue

    // Normalise: strip currencies
    const norm = line
      .replace(/\b(USD|ZWG|ZWL|CNY|RMB|EUR|GBP|HKD|AUD|CAD)\b/gi, '')
      .replace(/[$€£¥]/g, '')
      .replace(/\s+/g, ' ').trim()

    const tokens = norm.split(' ').filter(Boolean)
    if (tokens.length < 2) continue

    // Collect numeric tail from the right
    let valIdx    = -1
    let value     = null
    for (let i = tokens.length - 1; i >= 0; i--) {
      if (!tokens[i].includes('.')) continue
      const v = parseNum(tokens[i])
      if (v !== null && v > 0) { valIdx = i; value = v; break }
    }
    if (valIdx < 0 || value == null) continue

    const before = tokens.slice(0, valIdx)
    while (before.length > 0 && isUnit(before[before.length - 1])) before.pop()

    // "… 40  145.00  5800.00": the decimal just before the line total is the unit
    // price, not the quantity. Only treat it so when qty × price reconciles with
    // the total, so lines with other numeric layouts keep their old behaviour.
    if (before.length >= 2) {
      const last = before[before.length - 1], prev = before[before.length - 2]
      if (/^\d[\d,]*\.\d{1,4}$/.test(last) && /^\d[\d,]*$/.test(prev)) {
        const up = parseNum(last), q = parseInt2(prev)
        if (up > 0 && q > 0 && Math.abs(q * up - value) <= Math.max(value * 0.02, 0.05)) before.pop()
      }
    }

    let qtyIdx = -1, qty = 1
    for (let i = before.length - 1; i >= 0; i--) {
      if (isUnit(before[i])) continue
      const q = parseInt2(before[i])
      if (q !== null && q > 0 && q < 1_000_000) { qtyIdx = i; qty = q; break }
    }

    let unitPrice = null
    if (qtyIdx >= 0 && valIdx - qtyIdx >= 2) {
      const mid = parseNum(tokens[valIdx - 1])
      if (mid !== null) unitPrice = mid
    }

    const descEnd    = qtyIdx >= 0 ? qtyIdx : before.length
    let   descStart  = 0
    if (before.length > 0 && /^\d{1,5}[.):,]?$/.test(before[0])) descStart = 1

    let hs = null
    const descClean = []
    for (let i = descStart; i < descEnd; i++) {
      if (isHsToken(before[i])) { hs = before[i].replace(/[.\s-]/g, '').slice(0, 10) }
      else                      { descClean.push(before[i]) }
    }
    let desc = descClean.join(' ').replace(/\s{2,}/g, ' ').trim()

    const merged = resolveMergedNumericTail(desc, value)
    if (merged) {
      desc = merged.description
      qty = merged.quantity
      unitPrice = merged.unitPrice
    }

    if (desc.length < 2 || /^\d[\d.,]*$/.test(desc)) continue
    if (/^(total|sub|grand|amount|invoice|page|date|no\.|ref|desc|qty|price|value|unit|tax|vat|freight|charge|remark|note)/i.test(desc)) continue

    const r = {
      no, desc, hs, qty, packages: null, unit: null,
      unitPrice: unitPrice ?? null,
      value,
      parseConfidence: 0,
      reviewRequired: false,
      rawLine: line.slice(0, 120),
    }
    r.parseConfidence = scoreRow(r)
    result.push(r)
    no++
  }

  const coverage = calcCoverage(result)
  const avg = result.length
    ? Math.round(result.reduce((s, r) => s + r.parseConfidence, 0) / result.length)
    : 0

  return {
    rows: result,
    parserName: 'space_separated',
    confidence: avg,
    parsedBy: 'fallback',
    coverage,
    parseConfidence: avg,
    stats: { attempted: decLines.length, extracted: result.length, reviewRequired: result.filter(r => r.reviewRequired).length },
  }
}

module.exports = { parse }
