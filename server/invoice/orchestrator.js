'use strict'

const tableParser = require('./parsers/tableParser')
const numberedParser = require('./parsers/numberedParser')
const pipeParser = require('./parsers/pipeParser')
const tabParser = require('./parsers/tabParser')
const excelParser = require('./parsers/excelParser')
const spaceParser = require('./parsers/fallbackParser')
const {
  TOTAL_BOUNDARY_RE,
  META_RE,
  countHeaderKeywords,
  canonicalizeRow,
  rejectionReason,
  calcCoverage,
} = require('./parsers/shared')

const PRIORITY = {
  native_excel: 1,
  csv: 2,
  structured_pdf_table: 3,
  ocr_table: 4,
  column_aligned: 5,
  numbered_row: 6,
  space_separated: 7,
  pipe_separated: 8,
  ai_assisted: 9,
}

function emptyResult(parserName) {
  return {
    rows: [], rejectedRows: [], confidence: 0, parserName,
    parsedBy: parserName, parseConfidence: 0, coverage: 0, stats: {},
  }
}

function prepareAttempt(raw, parserName) {
  if (!raw) return emptyResult(parserName)
  const accepted = []
  const rejectedRows = []
  for (const [index, candidate] of (raw.rows || []).entries()) {
    const row = canonicalizeRow(candidate, index)
    const reason = rejectionReason(row)
    if (reason) {
      rejectedRows.push({ rawLine: row.rawLine || row.description, description: row.description, reason })
    } else {
      accepted.push({ ...row, no: accepted.length + 1 })
    }
  }

  const confidence = accepted.length
    ? Math.round(accepted.reduce((sum, row) => sum + row.confidence, 0) / accepted.length)
    : 0
  return {
    ...raw,
    rows: accepted,
    rejectedRows,
    parserName,
    confidence,
    parsedBy: parserName,
    parseConfidence: confidence,
    coverage: calcCoverage(accepted),
  }
}

function bestOf(results, parserName) {
  const valid = results.filter(result => result?.rows?.length)
  if (!valid.length) return emptyResult(parserName)
  valid.sort((a, b) => (b.parseConfidence || 0) - (a.parseConfidence || 0) ||
    (b.coverage || 0) - (a.coverage || 0) || b.rows.length - a.rows.length)
  return prepareAttempt(valid[0], parserName)
}

function collectStructuralRejections(text) {
  const rejected = []
  const seen = new Set()
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || seen.has(line)) continue
    let reason = null
    if (TOTAL_BOUNDARY_RE.test(line)) reason = 'Invoice total or summary row'
    else if (META_RE.test(line)) reason = 'Invoice header or party metadata'
    else if (countHeaderKeywords(line) >= 2) reason = 'Column header row'
    if (reason) {
      seen.add(line)
      rejected.push({ rawLine: line.slice(0, 240), description: line.slice(0, 120), reason })
    }
  }
  return rejected
}

/** Run compatible deterministic parsers and select the highest-confidence result. */
function orchestrate(text, tables, layoutInfo, extractionMethod = '') {
  const safeText = text || ''
  const safeTables = tables || []
  const layout = layoutInfo?.layout || 'headerless'
  const method = String(extractionMethod || '').toLowerCase()
  const startTime = Date.now()
  const attempts = []

  if (layout === 'excel' || method === 'xlsx') {
    attempts.push(prepareAttempt(excelParser.parse(safeText, safeTables, layoutInfo), 'native_excel'))
  } else if (layout === 'csv' || method === 'csv') {
    attempts.push(prepareAttempt(excelParser.parse(safeText, safeTables, layoutInfo), 'csv'))
  } else {
    if (method.startsWith('pdf_') && !method.includes('ocr')) {
      attempts.push(bestOf([
        tabParser.parse(safeText),
        tableParser.parse(safeText, safeTables, layoutInfo),
      ], 'structured_pdf_table'))
    }
    if (method.includes('ocr') || layout === 'ocr') {
      attempts.push(bestOf([
        tabParser.parse(safeText),
        tableParser.parse(safeText, safeTables, layoutInfo),
        numberedParser.parse(safeText),
        spaceParser.parse(safeText),
      ], 'ocr_table'))
    }
    attempts.push(prepareAttempt(tableParser.parse(safeText, safeTables, layoutInfo), 'column_aligned'))
    attempts.push(prepareAttempt(numberedParser.parse(safeText), 'numbered_row'))
    attempts.push(prepareAttempt(spaceParser.parse(safeText), 'space_separated'))
    attempts.push(prepareAttempt(pipeParser.parse(safeText), 'pipe_separated'))
  }

  const valid = attempts.filter(attempt => attempt.rows.length > 0)
  if (!valid.length) {
    return {
      ...emptyResult('none'),
      rejectedRows: collectStructuralRejections(safeText),
      stats: { layout, parsersRun: attempts.map(a => a.parserName), allResults: [], elapsed: Date.now() - startTime },
    }
  }

  valid.sort((a, b) => b.confidence - a.confidence ||
    PRIORITY[a.parserName] - PRIORITY[b.parserName] ||
    b.coverage - a.coverage || b.rows.length - a.rows.length)

  const best = valid[0]
  const rejectedRows = [...best.rejectedRows, ...collectStructuralRejections(safeText)]
    .filter((row, index, all) => all.findIndex(other => other.rawLine === row.rawLine && other.reason === row.reason) === index)

  return {
    ...best,
    rejectedRows,
    stats: {
      ...best.stats,
      layout,
      parsersRun: attempts.map(a => a.parserName),
      allResults: attempts.map(a => ({
        parser: a.parserName,
        parserName: a.parserName,
        rows: a.rows.length,
        rejected: a.rejectedRows.length,
        coverage: a.coverage,
        confidence: a.confidence,
      })),
      rowsDetected: best.rows.length,
      rowsRejected: rejectedRows.length,
      elapsed: Date.now() - startTime,
    },
  }
}

module.exports = { orchestrate, prepareAttempt, PRIORITY }
