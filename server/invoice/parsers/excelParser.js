'use strict'

const {
  TOTAL_BOUNDARY_RE, META_RE, classifyColumn, mapCellsToRow,
  scoreRow, calcCoverage, parseNum,
} = require('./shared')

const COL_KW = ['description', 'product', 'item', 'goods', 'qty', 'quantity',
  'unit', 'price', 'amount', 'total', 'value', 'hs', 'tariff', 'packages', 'cartons']

// A cell that labels a totals row ("TOTAL", "Grand total", "合计"), with or without a colon
const TOTAL_LABEL_RE = /^\s*(grand\s+total|total(\s+(amount|value|usd|cif|fob|price))?|sub[\s-]?total|合计|总计)\s*:?\s*$/i
const round2 = n => Math.round(n * 100) / 100

function parseSheet(table, sheetIndex) {
  let headerRowIdx = -1
  let colTypes = []
  for (let index = 0; index < Math.min(table.rows.length, 25); index++) {
    const cells = table.rows[index].map(cell => String(cell).toLowerCase())
    const hits = cells.filter(cell => COL_KW.some(keyword => cell.includes(keyword))).length
    if (hits >= 2) {
      headerRowIdx = index
      colTypes = table.rows[index].map(cell => classifyColumn(String(cell)))
      break
    }
  }
  const valueCol = colTypes.indexOf('value')

  const rows = []
  let declaredTotal = null
  let pendingTotal = null // an unlabelled numbers-only row; counts as the total only if no item follows it
  const dataRows = headerRowIdx >= 0 ? table.rows.slice(headerRowIdx + 1) : table.rows
  for (const sourceRow of dataRows) {
    if (!sourceRow || sourceRow.every(cell => !String(cell).trim())) continue
    const cells = sourceRow.map(cell => String(cell == null ? '' : cell))
    const joined = cells.join(' ').trim()
    const valueCell = valueCol >= 0 ? parseNum(String(cells[valueCol] || '').replace(/[$€£¥,]/g, '')) : null

    // Totals row: labelled ("TOTAL") or a trailing row of numbers only. Its VALUE column is the declared total.
    if (cells.some(c => TOTAL_LABEL_RE.test(c)) || TOTAL_BOUNDARY_RE.test(joined)) {
      if (valueCell != null && valueCell > 0 && declaredTotal == null) declaredTotal = valueCell
      continue
    }
    if (META_RE.test(joined)) continue
    const descCols = colTypes.map((t, i) => (t === 'desc' ? i : -1)).filter(i => i >= 0)
    const descEmpty = descCols.length ? descCols.every(i => !String(cells[i] || '').trim()) : !cells.some(c => /\p{L}{2,}/u.test(c))
    if (descEmpty && !cells.some(c => /\p{L}{2,}/u.test(c))) {
      if (valueCell != null && valueCell > 0) pendingTotal = valueCell
      continue
    }

    const mapped = mapCellsToRow(cells, colTypes)
    if (!mapped.desc || !mapped.desc.trim()) continue
    pendingTotal = null
    const row = {
      no: rows.length + 1,
      desc: mapped.desc,
      hs: mapped.hs || null,
      qty: mapped.qty > 0 ? mapped.qty : 1,
      packages: mapped.packages ?? null,
      unit: mapped.unit || null,
      unitPrice: mapped.unitPrice ?? null,
      value: mapped.value ?? 0,
      parseConfidence: 0,
      reviewRequired: !mapped.value || mapped.value <= 0 || !/\p{L}{2,}/u.test(mapped.desc),
      rawLine: cells.join('\t').slice(0, 240),
      sheet: table.name || `Sheet${sheetIndex + 1}`,
    }
    row.parseConfidence = scoreRow(row)
    rows.push(row)
  }
  if (declaredTotal == null && pendingTotal != null) declaredTotal = pendingTotal

  return {
    name: table.name || `Sheet${sheetIndex + 1}`,
    headerRowIdx,
    colTypes: colTypes.join(', '),
    attempted: dataRows.length,
    rows,
    lines: rows.length,
    lineSum: round2(rows.reduce((s, r) => s + (Number(r.value) || 0), 0)),
    qtySum: rows.reduce((s, r) => s + (Number(r.qty) || 0), 0),
    hsCount: rows.filter(r => r.hs).length,
    declaredTotal,
  }
}

const near = (a, b, tol) => a > 0 && b > 0 && Math.abs(a - b) / Math.max(a, b) <= tol
const words = rows => new Set(rows.flatMap(r => String(r.desc || '').toLowerCase().match(/[a-z]{3,}/g) || []))

/**
 * Several item sheets in one workbook are either the SAME goods listed twice (supplier list + agent's
 * worksheet) or DIFFERENT goods (one sheet per container). Same goods → use one sheet (the one with the
 * most HS codes) and let the user switch; different goods → use all. Never silently double-count.
 */
function chooseSheets(sheets) {
  const items = sheets.filter(s => s.lines > 0)
  if (items.length <= 1) return { mode: 'single', selected: items.map(s => s.name), reason: null }
  const [a, b] = items
  const reasons = []
  if (a.declaredTotal && b.declaredTotal && near(a.declaredTotal, b.declaredTotal, 0.005)) reasons.push('the same total is printed on both')
  if (near(a.lines, b.lines, 0.15) && near(a.qtySum, b.qtySum, 0.05)) reasons.push('similar line counts and quantities')
  const wa = words(a.rows), wb = words(b.rows)
  const shared = [...wa].filter(w => wb.has(w)).length
  if (shared / Math.max(1, Math.min(wa.size, wb.size)) >= 0.6) reasons.push('mostly the same item descriptions')
  if (reasons.length) {
    const pick = [...items].sort((x, y) => (y.hsCount / y.lines) - (x.hsCount / x.lines) || 0)[0]
    return { mode: 'duplicate', selected: [pick.name], reason: `These sheets look like the same goods (${reasons.join('; ')}). Using "${pick.name}" (most lines with HS codes) — switch sheets if another is the one to declare.` }
  }
  return { mode: 'separate', selected: items.map(s => s.name), reason: 'These sheets list different goods — all are included.' }
}

function parse(_text, tables) {
  const sourceTables = (tables || []).filter(table => Array.isArray(table?.rows) && table.rows.length)
  if (!sourceTables.length) {
    return { rows: [], parserName: 'excel', confidence: 0, parsedBy: 'excel', coverage: 0, parseConfidence: 0, stats: { attempted: 0, extracted: 0 } }
  }

  const sheets = sourceTables.map(parseSheet)
  const choice = chooseSheets(sheets)
  const chosen = sheets.filter(s => choice.selected.includes(s.name))
  const result = chosen.flatMap(s => s.rows).map((r, i) => ({ ...r, no: i + 1 }))
  const totals = chosen.map(s => s.declaredTotal)
  const declaredTotal = totals.length && totals.every(t => t != null) ? round2(totals.reduce((a, b) => a + b, 0)) : null

  const confidence = result.length
    ? Math.round(result.reduce((sum, row) => sum + row.parseConfidence, 0) / result.length)
    : 0
  return {
    rows: result,
    parserName: 'excel',
    confidence,
    parsedBy: 'excel',
    coverage: calcCoverage(result),
    parseConfidence: confidence,
    declaredTotal,
    sheets: sheets.length > 1 ? sheets.map(({ rows, ...s }) => ({ ...s, rows })) : null,
    sheetChoice: sheets.length > 1 ? choice : null,
    stats: {
      sheets: sheets.map(s => ({ sheetName: s.name, headerRowIdx: s.headerRowIdx, colTypes: s.colTypes, attempted: s.attempted, extracted: s.lines, lineSum: s.lineSum, declaredTotal: s.declaredTotal })),
      attempted: sheets.reduce((sum, sheet) => sum + sheet.attempted, 0),
      extracted: result.length,
      reviewRequired: result.filter(row => row.reviewRequired).length,
    },
  }
}

module.exports = { parse, chooseSheets }
