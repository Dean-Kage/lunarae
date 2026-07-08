'use strict'

const {
  TOTAL_BOUNDARY_RE, META_RE, classifyColumn, mapCellsToRow,
  scoreRow, calcCoverage,
} = require('./shared')

const COL_KW = ['description', 'product', 'item', 'goods', 'qty', 'quantity',
  'unit', 'price', 'amount', 'total', 'value', 'hs', 'tariff', 'packages', 'cartons']

function parse(_text, tables) {
  const sourceTables = (tables || []).filter(table => Array.isArray(table?.rows) && table.rows.length)
  if (!sourceTables.length) {
    return { rows: [], parserName: 'excel', confidence: 0, parsedBy: 'excel', coverage: 0, parseConfidence: 0, stats: { attempted: 0, extracted: 0 } }
  }

  const result = []
  const sheetStats = []

  for (const table of sourceTables) {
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

    const dataRows = headerRowIdx >= 0 ? table.rows.slice(headerRowIdx + 1) : table.rows
    const beforeCount = result.length
    for (const sourceRow of dataRows) {
      if (!sourceRow || sourceRow.every(cell => !String(cell).trim())) continue
      const cells = sourceRow.map(cell => String(cell == null ? '' : cell))
      const joined = cells.join(' ').trim()
      if (TOTAL_BOUNDARY_RE.test(joined) || META_RE.test(joined)) continue

      const mapped = mapCellsToRow(cells, colTypes)
      if (!mapped.desc || !mapped.desc.trim()) continue
      const row = {
        no: result.length + 1,
        desc: mapped.desc,
        hs: mapped.hs || null,
        qty: mapped.qty > 0 ? mapped.qty : 1,
        packages: mapped.packages ?? null,
        unit: mapped.unit || null,
        unitPrice: mapped.unitPrice ?? null,
        value: mapped.value ?? 0,
        parseConfidence: 0,
        reviewRequired: !mapped.value || mapped.value <= 0,
        rawLine: cells.join('\t').slice(0, 240),
      }
      row.parseConfidence = scoreRow(row)
      result.push(row)
    }

    sheetStats.push({
      sheetName: table.name || `Sheet${sheetStats.length + 1}`,
      headerRowIdx,
      colTypes: colTypes.join(', '),
      attempted: dataRows.length,
      extracted: result.length - beforeCount,
    })
  }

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
    stats: {
      sheets: sheetStats,
      attempted: sheetStats.reduce((sum, sheet) => sum + sheet.attempted, 0),
      extracted: result.length,
      reviewRequired: result.filter(row => row.reviewRequired).length,
    },
  }
}

module.exports = { parse }
