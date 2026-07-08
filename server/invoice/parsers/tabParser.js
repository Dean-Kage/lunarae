'use strict'

const {
  TOTAL_BOUNDARY_RE, META_RE,
  findHeaderLine, classifyColumn, mapCellsToRow,
  parseInt2, scoreRow, calcCoverage,
} = require('./shared')

/**
 * Tab-separated parser.
 *
 * Handles TSV exports from Excel or copy-paste from spreadsheets.
 * Uses the header row (if present) to map columns; falls back to
 * positional heuristics (first text cell = desc, last decimal = value).
 */
function parse(text) {
  const lines    = (text || '').split(/\r?\n/)
  const tabLines = lines.filter(l => (l.match(/\t/g) || []).length >= 2)

  if (tabLines.length < 2) {
    return { rows: [], parserName: 'structured_table', confidence: 0, parsedBy: 'tab', coverage: 0, parseConfidence: 0, stats: { attempted: 0, extracted: 0 } }
  }

  // Find header row among tab lines
  const headerIdx = findHeaderLine(lines)
  const headerLine = headerIdx >= 0 ? lines[headerIdx] : null

  let colTypes = []
  if (headerLine && headerLine.includes('\t')) {
    colTypes = headerLine.split('\t').map(c => classifyColumn(c.trim()))
  }

  const start = headerIdx >= 0 ? headerIdx + 1 : 0
  const result = []
  let no = 1

  for (let i = start; i < lines.length; i++) {
    const line    = lines[i]
    const trimmed = line.trim()
    if (!trimmed) continue
    if (!line.includes('\t')) continue
    if (TOTAL_BOUNDARY_RE.test(trimmed)) break
    if (META_RE.test(trimmed)) continue

    const cells = line.split('\t').map(c => c.trim())
    if (cells.length < 2) continue

    const mapped = mapCellsToRow(cells, colTypes)
    if (!mapped.desc || mapped.desc.trim().length === 0) continue

    const r = {
      no,
      desc:         mapped.desc,
      hs:           mapped.hs    || null,
      qty:          mapped.qty   > 0 ? mapped.qty : 1,
      packages:     mapped.packages ?? null,
      unit:         mapped.unit  || null,
      unitPrice:    mapped.unitPrice ?? null,
      value:        mapped.value ?? 0,
      parseConfidence: 0,
      reviewRequired:  !mapped.value || mapped.value <= 0,
      rawLine: trimmed.slice(0, 120),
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
    parserName: 'structured_table',
    confidence: avg,
    parsedBy: 'tab',
    coverage,
    parseConfidence: avg,
    stats: { attempted: tabLines.length, extracted: result.length, reviewRequired: result.filter(r => r.reviewRequired).length },
  }
}

module.exports = { parse }
