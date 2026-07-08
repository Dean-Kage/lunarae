'use strict'

const {
  TOTAL_BOUNDARY_RE, META_RE,
  parseNum, parseInt2, extractHS, isUnit, isHsToken,
  scoreRow, calcCoverage,
} = require('./shared')

/**
 * Pipe-separated table parser.
 *
 * Handles invoices formatted with | as column delimiters:
 *   | Face cream | 28 | 11.14 | 311.92 |
 */
function parse(text) {
  const lines    = (text || '').split(/\r?\n/)
  const pipeLines = lines.filter(l => (l.match(/\|/g) || []).length >= 2)

  if (pipeLines.length < 2) {
    return { rows: [], parserName: 'pipe_separated', confidence: 0, parsedBy: 'pipe', coverage: 0, parseConfidence: 0, stats: { attempted: 0, extracted: 0 } }
  }

  const result = []
  let no = 1

  for (const raw of pipeLines) {
    const line = raw.trim()
    if (!line || META_RE.test(line) || TOTAL_BOUNDARY_RE.test(line)) continue

    const parts = line.split('|').map(p => p.trim()).filter(Boolean)
    if (parts.length < 2) continue

    // Skip header rows
    const lcJoined = parts.join(' ').toLowerCase()
    if (['description','product','item','goods'].some(kw => lcJoined.includes(kw)) &&
        ['qty','quantity','amount','total','value'].some(kw => lcJoined.includes(kw))) continue

    // Find value: last part that looks like a price
    let valIdx = -1, value = 0
    for (let i = parts.length - 1; i >= 0; i--) {
      const v = parseNum(parts[i].replace(/[$€£¥]/g, ''))
      if (v !== null && v > 0) { valIdx = i; value = v; break }
    }
    if (valIdx < 0) { result.push(buildReview(no, parts, line)); no++; continue }

    // Find qty: last integer before valIdx
    let qtyIdx = -1, qty = 1
    for (let i = valIdx - 1; i >= 0; i--) {
      if (isUnit(parts[i])) continue
      const q = parseInt2(parts[i].replace(/,/g, ''))
      if (q !== null && q > 0) { qtyIdx = i; qty = q; break }
    }

    // HS code
    let hs = null
    for (const p of parts) { if (isHsToken(p)) { hs = p.replace(/[.\s-]/g, '').slice(0, 10); break } }

    // unitPrice: second-to-last numeric before valIdx
    let unitPrice = null
    if (qtyIdx >= 0 && valIdx - qtyIdx >= 2) {
      const mid = parseNum(parts[valIdx - 1].replace(/[$€£¥]/g, ''))
      if (mid !== null) unitPrice = mid
    }

    // Description: parts before qtyIdx (or valIdx if no qty found), excluding HS
    const descEnd   = qtyIdx >= 0 ? qtyIdx : valIdx
    const descStart = /^\d{1,5}$/.test(parts[0]) ? 1 : 0
    const descParts = parts.slice(descStart, descEnd).filter(p => !isHsToken(p) && !isUnit(p))
    const desc      = descParts.join(' ').replace(/\s{2,}/g, ' ').trim()

    if (desc.length < 2 || /^\d+$/.test(desc)) { result.push(buildReview(no, parts, line)); no++; continue }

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
    parserName: 'pipe_separated',
    confidence: avg,
    parsedBy: 'pipe',
    coverage,
    parseConfidence: avg,
    stats: { attempted: pipeLines.length, extracted: result.length, reviewRequired: result.filter(r => r.reviewRequired).length },
  }
}

function buildReview(no, parts, line) {
  return {
    no,
    desc: parts.find(p => /[A-Za-z]{2,}/.test(p)) || parts[0] || '',
    hs: null, qty: 1, packages: null, unit: null, unitPrice: null, value: 0,
    parseConfidence: 20,
    reviewRequired: true,
    rawLine: line.slice(0, 120),
  }
}

module.exports = { parse }
