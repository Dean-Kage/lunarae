'use strict'

/**
 * server/invoice/test.js
 * Run: node server/invoice/test.js
 *
 * Regression test for the Invoice Ingestion Engine.
 * Must produce 4 rows for POLYVINYL ALCOHOL, WATER REDUCER,
 * STABILIZER, NORMAL MODIFIED STARCH with correct quantities and values.
 */

const { detectLayout }  = require('./layoutDetector')
const { parseInvoice, normalizeRows } = require('./parsers')
const { checkTotals }   = require('./totalChecker')

// ─── Sample invoice representative of the real-world test case ───────────
const SAMPLE_INVOICE = `
PROFORMA INVOICE

Invoice No: PI-2024-1234
Date: January 15, 2024

Exporter: CHEMICAL PRODUCTS INTERNATIONAL LTD
Address: 88 Industrial Zone, Shanghai 200000

Consignee: LUNARAE TEST COMPANY
Address: 10 Harare Drive, Harare, Zimbabwe

DESCRIPTION                QUANTITY    PACKAGES    TOTAL (USD)
POLYVINYL ALCOHOL          2           1           5200.00
WATER REDUCER              14          7           4580.31
STABILIZER                 1           1           648.95
NORMAL MODIFIED STARCH     728         364         3638.00

GRAND TOTAL USD                                    14067.26

Bank Details: ABC Bank, Account 123456
Signature: ___________________
`

// ─── Run tests ─────────────────────────────────────────────────────────────

let passed = 0
let failed = 0

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ ${message}`)
    passed++
  } else {
    console.error(`  ✗ FAIL: ${message}`)
    failed++
  }
}

function assertEqual(actual, expected, message) {
  const ok = actual === expected
  if (ok) {
    console.log(`  ✓ ${message} (got: ${actual})`)
    passed++
  } else {
    console.error(`  ✗ FAIL: ${message} — expected ${expected}, got ${actual}`)
    failed++
  }
}

function assertClose(actual, expected, tol, message) {
  const ok = Math.abs(actual - expected) <= tol
  if (ok) {
    console.log(`  ✓ ${message} (got: ${actual})`)
    passed++
  } else {
    console.error(`  ✗ FAIL: ${message} — expected ~${expected}, got ${actual}`)
    failed++
  }
}

console.log('\n════════════════════════════════════════')
console.log('  Lunarae Invoice Parser — Regression Test')
console.log('════════════════════════════════════════\n')

// ─── Test 1: Layout detection ──────────────────────────────────────────────
console.log('TEST 1: Layout Detection')
const layout = detectLayout(SAMPLE_INVOICE, [], 'pdf_embedded')
console.log(`  Detected: ${layout.layout} (confidence ${layout.confidence})`)
assert(
  ['table_aligned', 'headerless', 'numbered'].includes(layout.layout),
  `Layout is a recognised type (got: ${layout.layout})`
)

// ─── Test 2: Parsing ───────────────────────────────────────────────────────
console.log('\nTEST 2: Row Extraction')
const parsed = parseInvoice(SAMPLE_INVOICE, [], layout)
console.log(`  parsedBy: ${parsed.parsedBy}, rows: ${parsed.rows.length}, avgConf: ${parsed.parseConfidence}`)

assertEqual(parsed.rows.length, 4, 'Exactly 4 product rows extracted')

// ─── Test 3: Product descriptions ─────────────────────────────────────────
console.log('\nTEST 3: Product Descriptions')
const descriptions = parsed.rows.map(r => r.desc.toUpperCase())
assert(descriptions.some(d => d.includes('POLYVINYL')),     'Row 1: POLYVINYL ALCOHOL')
assert(descriptions.some(d => d.includes('WATER REDUCER')), 'Row 2: WATER REDUCER')
assert(descriptions.some(d => d.includes('STABILIZER')),    'Row 3: STABILIZER')
assert(descriptions.some(d => d.includes('STARCH')),        'Row 4: NORMAL MODIFIED STARCH')

// ─── Test 4: Quantities ────────────────────────────────────────────────────
console.log('\nTEST 4: Quantities')
const rows = parsed.rows
const polyRow   = rows.find(r => r.desc.toUpperCase().includes('POLYVINYL'))
const waterRow  = rows.find(r => r.desc.toUpperCase().includes('WATER REDUCER'))
const stabRow   = rows.find(r => r.desc.toUpperCase().includes('STABILIZER'))
const starchRow = rows.find(r => r.desc.toUpperCase().includes('STARCH'))

if (polyRow)   assertEqual(polyRow.qty,   2,   'POLYVINYL ALCOHOL qty = 2')
if (waterRow)  assertEqual(waterRow.qty,  14,  'WATER REDUCER qty = 14')
if (stabRow)   assertEqual(stabRow.qty,   1,   'STABILIZER qty = 1')
if (starchRow) assertEqual(starchRow.qty, 728, 'NORMAL MODIFIED STARCH qty = 728')

// ─── Test 5: Values ────────────────────────────────────────────────────────
console.log('\nTEST 5: Values')
if (polyRow)   assertClose(polyRow.value,   5200.00, 0.01, 'POLYVINYL ALCOHOL value = 5200.00')
if (waterRow)  assertClose(waterRow.value,  4580.31, 0.01, 'WATER REDUCER value = 4580.31')
if (stabRow)   assertClose(stabRow.value,   648.95,  0.01, 'STABILIZER value = 648.95')
if (starchRow) assertClose(starchRow.value, 3638.00, 0.01, 'NORMAL MODIFIED STARCH value = 3638.00')

// ─── Test 6: Computed total ────────────────────────────────────────────────
console.log('\nTEST 6: Total Check')
assertClose(parsed.invoiceTotal, 14067.26, 0.01, 'Invoice total detected = 14067.26')

const check = checkTotals(parsed.rows, parsed.invoiceTotal)
const computed = parsed.rows.reduce((s, r) => s + (r.value || 0), 0)
assertClose(computed, 14067.26, 0.02, `Computed total = 14067.26 (actual: ${computed.toFixed(2)})`)
assert(check.match !== false, `Totals check passes (match: ${check.match})`)

// ─── Test 7: normalizeRows (Bug 3 guard) ──────────────────────────────────
console.log('\nTEST 7: normalizeRows')
const normalized = normalizeRows(parsed.rows)
assert(Array.isArray(normalized), 'normalizeRows returns an array')
assert(normalized.every(r => typeof r.value === 'number'), 'All values are numbers')
assert(normalized.every(r => typeof r.qty === 'number' && r.qty > 0), 'All qty are positive numbers')
assert(normalized.every(r => typeof r.desc === 'string'), 'All desc are strings')

// Test with malformed input
const safeNull    = normalizeRows(null)
const safeObj     = normalizeRows({ rows: parsed.rows })
const safeStrVals = normalizeRows([{ desc: 'Test', qty: '5', value: '100.00' }])
assert(Array.isArray(safeNull),             'normalizeRows(null) returns []')
assert(safeObj.length === 4,                'normalizeRows({rows}) extracts rows array')
assert(safeStrVals[0].value === 100,        'normalizeRows coerces string value to number')
assert(safeStrVals[0].qty   === 5,          'normalizeRows coerces string qty to number')

// ─── Test 8: No metadata in rows ──────────────────────────────────────────
console.log('\nTEST 8: Metadata Exclusion')
const descUpper = parsed.rows.map(r => r.desc.toUpperCase())
assert(!descUpper.some(d => d.includes('DATE')),       'DATE not in product rows')
assert(!descUpper.some(d => d.includes('CONSIGNEE')),  'CONSIGNEE not in product rows')
assert(!descUpper.some(d => d.includes('INVOICE NO')), 'INVOICE NO not in product rows')
assert(!descUpper.some(d => d.includes('EXPORTER')),   'EXPORTER not in product rows')

// ─── Summary ───────────────────────────────────────────────────────────────
console.log('\n════════════════════════════════════════')
console.log(`  Results: ${passed} passed, ${failed} failed`)
console.log('════════════════════════════════════════\n')

if (failed > 0) process.exit(1)
