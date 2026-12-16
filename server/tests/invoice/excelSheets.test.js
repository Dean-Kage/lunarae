'use strict'
// Multi-sheet Excel invoices (invoice/parsers/excelParser.js): no silent double counting, the TOTAL row's
// VALUE column is the declared total, blank/notes columns never become the description.
const { parseInvoice } = require('../../invoice/parsers')
const { classifyColumn } = require('../../invoice/parsers/shared')
const { checkTotals } = require('../../invoice/totalChecker')
let pass = 0, fail = 0
const check = (ok, msg) => { ok ? pass++ : fail++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`) }
const parse = tables => parseInvoice('', tables, { layout: 'spreadsheet' }, 'xlsx')

// Same goods twice: supplier list (Sheet1, few HS codes, unlabelled total row) + agent worksheet (Sheet2,
// numbered, HS on every line, a "CBCA" notes column with no header, labelled TOTAL row)
const items = [['Chocolate bars', '18069010', 5, 100], ['Hair clipper', '85102090', 10, 250.5], ['Glass storage box', '70109000', 12, 60], ['Bluetooth headset', '85183000', 20, 400], ['Jump rope', '95069100', 30, 90]]
const sheet1 = { name: 'Sheet1', rows: [
  ['EDA HOME (PTY) LTD\nGABORONE', '', '', '', '', ''], ['', '', '', '', '', ''],
  ['DESCRIPTION品名', 'DESCRIPTION ', 'HS CODE', '', 'QTY(PCS)', 'VALUE USD'],
  ...items.map(([d, hs, q, v], i) => [`SKU-${i}/${d}(10)`, d, i === 0 ? hs : '', '', q, v]),
  ['', '', '', '', '', ''], ['', '', '', '', 77, 9999],
] }
const sheet2 = { name: 'Sheet2', rows: [
  ['', 'EDA HOME', '', '', '', ''], ['', '', '', '', '', ''],
  ['', 'DESCRIPTION ', 'HS CODE', 'QTY(PCS)', 'VALUE USD', ''],
  ...items.map(([d, hs, q, v], i) => [String(i + 1), d, hs, q, v, i % 2 ? 'CBCA' : '']),
  ['6', '68142-47A', '33049990', 72, 159.12, 'CBCA'],
  ['', '', '', '', '', ''], ['', 'TOTAL', '', 149, 9999, ''],
] }

console.log('\nColumn headers')
check(classifyColumn('') === 'unknown', 'blank header → unknown (was "desc")')
check(classifyColumn('No') === 'unknown', '"No" is not a quantity column')
check(classifyColumn('VALUE USD') === 'value' && classifyColumn('QTY(PCS)') === 'qty', 'value / qty headers')

console.log('\nTwo sheets with the same goods')
const p = parse([sheet1, sheet2])
check(p.sheetChoice && p.sheetChoice.mode === 'duplicate', `detected as the same goods (${p.sheetChoice && p.sheetChoice.reason})`)
check(p.sheetChoice.selected.join() === 'Sheet2', 'uses the sheet with HS codes on every line')
check(p.rows.length === 6, `6 lines declared, not ${5 + 6} (no double counting) — got ${p.rows.length}`)
check(!p.rows.some(r => /^cbca$/i.test(r.description || r.desc)), '"CBCA" note never becomes the description')
check(p.rows[0].description === 'Chocolate bars' || p.rows[0].desc === 'Chocolate bars', 'description from the DESCRIPTION column')
const coded = p.rows.find(r => /68142-47A/.test(r.description || r.desc))
check(coded && (coded.value === 159.12 || coded.total_value === 159.12), 'model-code-only line with value + HS kept (not dropped)')
check(p.invoiceTotal === 9999 && p.invoiceTotalSource === 'sheet', 'declared total from the TOTAL row\'s VALUE column, not the quantity (149)')
const s1 = p.sheets.find(s => s.name === 'Sheet1')
check(s1.declaredTotal === 9999 && s1.lines === 5, 'unlabelled numbers-only last row read as Sheet1\'s total')
check(s1.rows[0].desc.startsWith('SKU-0/'), 'with two description columns the first non-empty one wins')

console.log('\nSheets with different goods')
const other = { name: 'Container 2', rows: [['DESCRIPTION', 'HS CODE', 'QTY', 'VALUE USD'], ['Steel pipes', '73063090', 100, 5000], ['Cement mixer', '84743100', 2, 3000], ['TOTAL', '', 102, 8000]] }
const q = parse([sheet2, other])
check(q.sheetChoice.mode === 'separate' && q.rows.length === 8, 'different goods → all sheets included')
check(q.invoiceTotal === 9999 + 8000, 'declared total = sum of the sheet totals')

console.log('\nTotals are compared, never used to rescale a spreadsheet')
const t = checkTotals([{ value: 95 }], 100)
check(t.wasRepaired === true, 'checker would scale within 10% (existing behaviour for text invoices)')
const src = require('fs').readFileSync(require.resolve('../../invoice/invoiceRoutes'), 'utf8')
check(/!sheetTotal && totalsResult\.wasRepaired/.test(src), '/parse does not rescale lines against a sheet TOTAL')

console.log(`\nExcel sheets: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
