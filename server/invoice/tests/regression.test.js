'use strict'

/**
 * server/invoice/tests/regression.test.js
 *
 * Regression suite for the Lunarae Invoice Ingestion Engine.
 * Run: node server/invoice/tests/regression.test.js
 *
 * Rules:
 *  - Every test must PASS before any parser change is merged.
 *  - Metadata must NEVER appear in product rows.
 *  - No parser may throw — all errors become reviewRequired rows.
 *  - normalizeRows must always return a valid array.
 */

const { detectLayout }   = require('../layoutDetector')
const { parseInvoice, normalizeRows } = require('../parsers')
const { checkTotals }    = require('../totalChecker')
const {
  CHEMICAL_INVOICE,
  COSMETICS_INVOICE,
  PIPE_INVOICE,
  NUMBERED_INVOICE,
  METADATA_EXCLUSION,
  EXCEL_TABLE,
  LUZERN_INVOICE,
  CHINESE_INVOICE,
  SA_INVOICE,
  ZIMBABWE_INVOICE,
  NO_HEADER_INVOICE,
  MULTI_CURRENCY_INVOICE,
} = require('./fixtures')

let passed = 0
let failed = 0
const failures = []

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ ${message}`)
    passed++
  } else {
    console.error(`  ✗ FAIL: ${message}`)
    failures.push(message)
    failed++
  }
}

function assertEqual(actual, expected, message) {
  const ok = actual === expected
  if (ok) {
    console.log(`  ✓ ${message} (${actual})`)
    passed++
  } else {
    console.error(`  ✗ FAIL: ${message} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
    failures.push(`${message} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
    failed++
  }
}

function assertClose(actual, expected, tol, message) {
  const ok = Math.abs(actual - expected) <= tol
  if (ok) {
    console.log(`  ✓ ${message} (${actual})`)
    passed++
  } else {
    console.error(`  ✗ FAIL: ${message} — expected ~${expected}, got ${actual}`)
    failures.push(`${message} — expected ~${expected}, got ${actual}`)
    failed++
  }
}

function runFixture(fixture, layoutOverride) {
  console.log(`\n── ${fixture.description} ──`)
  const layout = layoutOverride || detectLayout(fixture.text || '', fixture.tables || [], '')
  console.log(`   Layout detected: ${layout.layout} (confidence ${layout.confidence})`)

  const parsed = parseInvoice(fixture.text || '', fixture.tables || [], layout)
  console.log(`   Parser used: ${parsed.parsedBy}  Coverage: ${parsed.coverage}%  Rows: ${parsed.rows.length}`)

  assert(typeof parsed.parserName === 'string', 'Parser result exposes parserName')
  assert(typeof parsed.confidence === 'number', 'Parser result exposes confidence')
  assert(Array.isArray(parsed.rejectedRows), 'Parser result exposes rejectedRows')

  // Row count
  if (fixture.expectedRowCount != null) {
    assertEqual(parsed.rows.length, fixture.expectedRowCount, 'Row count')
  }

  // Descriptions present
  if (fixture.expectedDescs) {
    const upperDescs = parsed.rows.map(r => String(r.desc).toUpperCase())
    for (const exp of fixture.expectedDescs) {
      assert(
        upperDescs.some(d => d.includes(exp.toUpperCase())),
        `Product "${exp}" found in rows`
      )
    }
  }

  // Descriptions NOT present (metadata exclusion)
  if (fixture.forbiddenDescs) {
    const upperDescs = parsed.rows.map(r => String(r.desc).toUpperCase())
    for (const forbidden of fixture.forbiddenDescs) {
      assert(
        !upperDescs.some(d => d.includes(forbidden.toUpperCase())),
        `Metadata "${forbidden}" NOT in rows`
      )
    }
  }

  // Quantities
  if (fixture.expectedQtys) {
    for (const [descKey, expectedQty] of Object.entries(fixture.expectedQtys)) {
      const row = parsed.rows.find(r => String(r.desc).toUpperCase().includes(descKey.toUpperCase()))
      if (row) assertEqual(row.qty, expectedQty, `Qty for "${descKey}"`)
      else assert(false, `Row for "${descKey}" not found (cannot check qty)`)
    }
  }

  // Values
  if (fixture.expectedValues) {
    for (const [descKey, expectedVal] of Object.entries(fixture.expectedValues)) {
      const row = parsed.rows.find(r => String(r.desc).toUpperCase().includes(descKey.toUpperCase()))
      if (row) assertClose(row.value, expectedVal, expectedVal * 0.01, `Value for "${descKey}"`)
      else assert(false, `Row for "${descKey}" not found (cannot check value)`)
    }
  }

  // Total check
  if (fixture.expectedTotal != null) {
    const check    = checkTotals(parsed.rows, fixture.expectedTotal)
    const computed = parsed.rows.reduce((s, r) => s + (r.value || 0), 0)
    assertClose(computed, fixture.expectedTotal, fixture.expectedTotal * 0.02, `Computed total ≈ ${fixture.expectedTotal}`)
    assert(check.match !== false, `Totals check (match: ${check.match}, variance: ${check.variance})`)
  }

  // normalizeRows must return valid array
  const norm = normalizeRows(parsed.rows)
  assert(Array.isArray(norm),                             'normalizeRows → array')
  assert(norm.every(r => typeof r.value === 'number'),    'All values are numbers')
  assert(norm.every(r => typeof r.qty   === 'number'),    'All qty are numbers')
  assert(norm.every(r => typeof r.desc  === 'string'),    'All desc are strings')
  assert(norm.every(r => r.qty >= 1),                     'All qty >= 1')
  assert(norm.every(r => typeof r.description === 'string'), 'Canonical descriptions are present')
  assert(norm.every(r => typeof r.quantity === 'number'),    'Canonical quantities are present')
  assert(norm.every(r => typeof r.total_value === 'number'), 'Canonical total values are present')
  assert(norm.every(r => typeof r.confidence === 'number'),  'Canonical confidence values are present')

  // No metadata rows (robust check)
  const META_WORDS = ['EXPORTER','SHIPPER','CONSIGNEE','INVOICE NO','INVOICE DATE',
    'ADDRESS','PHONE','PAYMENT TERMS','BANK NAME','SWIFT','SIGNATURE','PAGE']
  const descUpper = parsed.rows.map(r => String(r.desc).toUpperCase())
  for (const mw of META_WORDS) {
    assert(!descUpper.some(d => d === mw || d.startsWith(mw + ':')), `"${mw}" not a product row`)
  }

  return parsed
}

// ─── Test suite ──────────────────────────────────────────────────────────────

console.log('\n══════════════════════════════════════════════════════')
console.log('  Lunarae Invoice Parser — Regression Suite')
console.log('══════════════════════════════════════════════════════')

// Test 1 — Chemical invoice (original production case)
runFixture(CHEMICAL_INVOICE)

// Test 2 — Cosmetics invoice (single-space columns + $ prefix)
runFixture(COSMETICS_INVOICE)

// Test 3 — Pipe-separated
runFixture(PIPE_INVOICE)

// Test 4 — Numbered rows
runFixture(NUMBERED_INVOICE)

// Test 5 — Metadata exclusion
runFixture(METADATA_EXCLUSION)

// Test 6 — Excel table objects
runFixture(EXCEL_TABLE, { layout: 'excel', confidence: 99, headers: [], headerPositions: [] })

// Test 6B — CSV uses the native structured-table path, not plaintext parsing
console.log('\n── CSV parser selection ──')
{
  const parsed = parseInvoice('', EXCEL_TABLE.tables, { layout: 'csv', confidence: 99, headers: [], headerPositions: [] }, 'csv')
  assertEqual(parsed.parserName, 'csv', 'CSV parser selected')
  assertEqual(parsed.rows.length, 3, 'CSV rows extracted')
}

// Test 6C — metadata rejection reasons are available to the debug panel
console.log('\n── Rejection diagnostics ──')
{
  const layout = detectLayout(METADATA_EXCLUSION.text, [], 'pdf_embedded')
  const parsed = parseInvoice(METADATA_EXCLUSION.text, [], layout, 'pdf_embedded')
  assert(parsed.rejectedRows.length > 0, 'Rejected rows are recorded')
  assert(parsed.rejectedRows.every(row => row.rawLine && row.reason), 'Every rejected row has text and a reason')
  assert(parsed.rejectedRows.some(row => /EXPORTER/i.test(row.rawLine)), 'Exporter metadata appears in rejection diagnostics')
}

// Test 6D — token analysis resolves merged columns without a supplier template
console.log('\n── Layout-independent merged token analysis ──')
{
  const text = 'face cream2811.14 311.92'
  const parsed = parseInvoice(text, [], { layout: 'headerless', confidence: 55, headers: [], headerPositions: [] })
  assertEqual(parsed.rows.length, 1, 'Merged row extracted')
  assertEqual(parsed.rows[0].description, 'face cream', 'Merged description cleaned')
  assertEqual(parsed.rows[0].quantity, 28, 'Merged quantity resolved')
  assertClose(parsed.rows[0].unit_price, 11.14, 0.001, 'Merged unit price resolved')
  assertClose(parsed.rows[0].total_value, 311.92, 0.001, 'Merged total retained')
}

// Test 7 — Luzern invoice (PDF-collapsed QTY+UNIT_PRICE table column mapping fix)
console.log('\n── Luzern invoice — embedded numeric resolution ──')
{
  const layout = detectLayout(LUZERN_INVOICE.text, [], '')
  const parsed = parseInvoice(LUZERN_INVOICE.text, [], layout)
  console.log(`   Parser used: ${parsed.parsedBy}  Coverage: ${parsed.coverage}%  Rows: ${parsed.rows.length}`)

  assertEqual(parsed.rows.length, LUZERN_INVOICE.expectedRowCount, 'Luzern: row count')

  // Descriptions
  const upperDescs = parsed.rows.map(r => String(r.desc).toLowerCase())
  for (const exp of LUZERN_INVOICE.expectedDescs) {
    assert(upperDescs.some(d => d.includes(exp.toLowerCase())), `Luzern: product "${exp}" found`)
  }

  // Quantities — the core column-mapping fix
  for (const [key, expQty] of Object.entries(LUZERN_INVOICE.expectedQtys)) {
    const row = parsed.rows.find(r => r.desc.toLowerCase().includes(key.toLowerCase()))
    if (row) assertEqual(row.qty, expQty, `Luzern: qty for "${key}"`)
    else assert(false, `Luzern: row for "${key}" not found`)
  }

  // Unit prices
  for (const [key, expUp] of Object.entries(LUZERN_INVOICE.expectedUnitPrices)) {
    const row = parsed.rows.find(r => r.desc.toLowerCase().includes(key.toLowerCase()))
    if (row) assertClose(row.unitPrice, expUp, 0.01, `Luzern: unitPrice for "${key}"`)
    else assert(false, `Luzern: row for "${key}" not found`)
  }

  // Values
  for (const [key, expVal] of Object.entries(LUZERN_INVOICE.expectedValues)) {
    const row = parsed.rows.find(r => r.desc.toLowerCase().includes(key.toLowerCase()))
    if (row) assertClose(row.value, expVal, expVal * 0.01, `Luzern: value for "${key}"`)
    else assert(false, `Luzern: row for "${key}" not found`)
  }

  // Grand total
  const computed = parsed.rows.reduce((s, r) => s + (r.value || 0), 0)
  assertClose(computed, LUZERN_INVOICE.expectedTotal, LUZERN_INVOICE.expectedTotal * 0.01, 'Luzern: grand total = 7126.09')

  // No metadata leak
  const META_WORDS = ['EXPORTER', 'CONSIGNEE', 'INVOICE NO', 'INVOICE DATE', 'ADDRESS']
  const descUpper  = parsed.rows.map(r => String(r.desc).toUpperCase())
  for (const mw of META_WORDS) {
    assert(!descUpper.some(d => d === mw || d.startsWith(mw + ':')), `Luzern: "${mw}" not a product row`)
  }
}

// Test 9 — Chinese export invoice
runFixture(CHINESE_INVOICE)

// Test 10 — South African invoice
runFixture(SA_INVOICE)

// Test 11 — Zimbabwe ZWG invoice
runFixture(ZIMBABWE_INVOICE)

// Test 12 — No-header invoice
runFixture(NO_HEADER_INVOICE)

// Test 13 — Multi-currency invoice
runFixture(MULTI_CURRENCY_INVOICE)

// Test 14 — documentDetector
console.log('\n── Document type detection ──')
{
  const { detectDocumentType } = require('../documentDetector')

  const inv = detectDocumentType('COMMERCIAL INVOICE\nInvoice No: INV-001\nExporter: ABC Ltd\nTotal USD: 1234.56')
  assert(inv.type === 'commercial_invoice', `Detected commercial invoice (got: ${inv.type})`)

  const bl = detectDocumentType('BILL OF LADING\nB/L No: BL-2024-001\nVessel Name: MV EXPLORER\nPort of Discharge: BEIRA')
  assert(bl.type === 'bill_of_lading', `Detected bill of lading (got: ${bl.type})`)

  const pl = detectDocumentType('PACKING LIST\nNet Weight: 1234 kg\nGross Weight: 1300 kg\nCartons: 50 CBM: 2.5')
  assert(pl.type === 'packing_list', `Detected packing list (got: ${pl.type})`)

  const unk = detectDocumentType('Hello world this is a random document with no commercial signals whatsoever.')
  assert(unk.type === 'unknown' || unk.confidence < 70, `Unknown document type handled`)
}

// Test 15 — rowValidator math checks
console.log('\n── Row validation math checks ──')
{
  const { validateRow, validateRows } = require('../rowValidator')

  const passRow = validateRow({ desc: 'Face Cream', qty: 28, unitPrice: 11.14, value: 311.92 })
  assert(passRow.validation === 'PASS', `Valid math row → PASS`)

  const failRow = validateRow({ desc: 'Body Lotion', qty: 50, unitPrice: 8.50, value: 9999.00 })
  assert(failRow.validation === 'FAIL', `Math mismatch → FAIL`)
  assert(failRow.validationErrors.some(e => e.startsWith('F3')), `F3 error code present`)

  const warnRow = validateRow({ desc: 'Shampoo', qty: 1, value: 360.00 })
  assert(warnRow.validation === 'WARN', `Missing unit price → WARN`)

  const { summary } = validateRows([
    { desc: 'Face Cream',     qty: 10, unitPrice: 5.00,  value: 50.00   },   // PASS
    { desc: 'Body Lotion',    qty: 5,  unitPrice: 10.00, value: 9999.00 },   // FAIL F3
    { desc: 'Hand Sanitizer', qty: 1,  value: 100.00                    },   // WARN W1+W2
  ])
  assert(summary.total    === 3, `validateRows summary total = 3`)
  assert(summary.pass     === 1, `validateRows summary pass = 1`)
  assert(summary.fail     === 1, `validateRows summary fail = 1`)
  assert(summary.warn     === 1, `validateRows summary warn = 1`)
}

// Test 16 — normalizer builds universal response
console.log('\n── Universal response normalizer ──')
{
  const { buildUniversalResponse } = require('../normalizer')

  const resp = buildUniversalResponse({
    text: 'Exporter: Test Supplier\nInvoice No: INV-001\nTotal USD 1000',
    rows: [{ desc: 'Widget', qty: 10, unitPrice: 100, value: 1000, validation: 'PASS', repair: false, parseConfidence: 90 }],
    currency: 'USD',
    invoiceTotal: 1000,
    documentType: 'commercial_invoice',
    layoutInfo: { layout: 'table_aligned', confidence: 75 },
    parseResult: { parsedBy: 'column_aligned', parseConfidence: 90, coverage: 100, rows: [], rejectedRows: [], stats: {} },
    extractionMethod: 'pdf_coordinate',
  })

  assert(typeof resp.supplier === 'string',         'Universal response has supplier')
  assert(resp.currency === 'USD',                    'Universal response has currency')
  assert(resp.document_type === 'commercial_invoice','Universal response has document_type')
  assert(Array.isArray(resp.rows),                   'Universal response has rows array')
  assert(resp.rows[0].description === 'Widget',      'Row has description alias')
  assert(resp.rows[0].quantity    === 10,             'Row has quantity alias')
  assert(resp.rows[0].unit_price  === 100,            'Row has unit_price alias')
  assert(resp.meta.extraction_method === 'pdf_coordinate', 'Meta has extraction_method')
}

// Test 8 — normalizeRows edge cases
console.log('\n── normalizeRows edge cases ──')
const norm1 = normalizeRows(null)
assert(Array.isArray(norm1) && norm1.length === 0, 'normalizeRows(null) → []')

const norm2 = normalizeRows({ rows: [{ desc: 'Test', qty: '5', value: '100.00' }] })
assert(norm2.length === 1,         'normalizeRows({rows}) extracts array')
assert(norm2[0].value === 100,     'String value coerced to number')
assert(norm2[0].qty   === 5,       'String qty coerced to number')

const norm3 = normalizeRows([{ desc: '', qty: 0, value: -5 }])
assert(norm3[0].qty   === 1,       'Zero qty defaults to 1')
assert(norm3[0].value === 0,       'Negative value coerced to 0')

// Test 8 — No parser throws
console.log('\n── Parser stability (no throws) ──')
const edgeCases = [
  '',
  '   ',
  '\n\n\n',
  'TOTAL 1234.56',
  '1234567890',
  'Lorem ipsum dolor sit amet',
]
for (const tc of edgeCases) {
  try {
    const r = parseInvoice(tc, [], { layout: 'headerless', confidence: 55, headers: [], headerPositions: [] })
    assert(Array.isArray(r.rows), `Edge case "${tc.slice(0, 20)}" → array`)
  } catch (e) {
    assert(false, `Edge case threw: ${e.message}`)
  }
}

// Test 9 — CIF invoice with FOB/Freight/Insurance/CIF summary lines
// (production bug 2026-11-21: summary lines were parsed as products and the
// unit price was read as the quantity).
console.log('\n── CIF summary lines + qty/unit-price split ──')
{
  const cifText = [
    'SHENZHEN BRIGHTWAY TRADING CO., LTD',
    'COMMERCIAL INVOICE',
    'Invoice No: SBT-2026-11871',
    '#  Description of goods  Qty  Unit price USD  Amount USD',
    '1  Samsung Galaxy A15 smartphones, 128GB  40  145.00  5800.00',
    '2  Lithium-ion rechargeable batteries 18650  200  2.40  480.00',
    '3  Men\'s cotton T-shirts, knitted  300  3.10  930.00',
    '4  Monocrystalline solar panels 450W  20  96.00  1920.00',
    '5  LED light bulbs 9W E27  500  0.55  275.00',
    '6  Laptop computers 15.6 inch, Core i5  10  410.00  4100.00',
    '7  Liquid laundry detergent, 5L  60  6.80  408.00',
    '8  Engine oil 15W-40, 4L  80  11.50  920.00',
    'FOB total: 14833.00',
    'Freight: 1450.00',
    'Insurance: 180.00',
    'CIF TOTAL USD: 16463.00',
  ].join('\n')
  const r = parseInvoice(cifText)
  assertEqual(r.rows.length, 8, 'CIF invoice: exactly 8 product rows')
  assert(!r.rows.some(x => /fob|freight|insurance|cif total/i.test(x.desc)), 'CIF invoice: no summary line parsed as a product')
  const phone = r.rows.find(x => /Samsung/.test(x.desc)) || {}
  assertEqual(phone.qty, 40, 'CIF invoice: qty is 40, not the unit price')
  assertClose(phone.unitPrice, 145, 0.001, 'CIF invoice: unit price 145.00')
  assertEqual(phone.desc, 'Samsung Galaxy A15 smartphones, 128GB', 'CIF invoice: description has no trailing qty')
  assertClose(r.rows.reduce((s, x) => s + x.value, 0), 14833, 0.01, 'CIF invoice: row values sum to FOB 14833.00')

  const goods = parseInvoice([
    '#  Description  Qty  Unit price  Amount',
    '1  Freight forwarding ratchet straps  10  2.50  25.00',
    '2  Insurance document folders A4  4  3.00  12.00',
  ].join('\n'))
  assertEqual(goods.rows.length, 2, 'Products containing "freight"/"insurance" words are kept')
}

// ─── Summary ─────────────────────────────────────────────────────────────────

console.log('\n══════════════════════════════════════════════════════')
console.log(`  Results: ${passed} passed, ${failed} failed`)
if (failures.length > 0) {
  console.log('\n  Failed assertions:')
  failures.forEach(f => console.log(`    • ${f}`))
}
console.log('══════════════════════════════════════════════════════\n')

if (failed > 0) process.exit(1)
