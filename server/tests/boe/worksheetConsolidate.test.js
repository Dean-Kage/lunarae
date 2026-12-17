'use strict'
/**
 * Worksheet ASYCUDA XML export combines same-tariff lines (2026-12-17), with the SAME rules as the BOE pages.
 *  - server/export/consolidateLines.js is an up-to-date generated copy of src/features/boe/consolidate.js
 *  - lines priced by the real server calculation; 14 lines → 9 items; tax totals in the XML unchanged
 *  - consolidate:false gives the old one-item-per-line XML; worksheet-style fields (approved_hs, desc, qty,
 *    no line_no) work; a line whose recalculation failed stays on its own
 *  - the route passes ?consolidate=0 through and reports the counts in headers
 * Run: node tests/boe/worksheetConsolidate.test.js   (from server/)
 */
const fs = require('fs')
const path = require('path')
const { priceLineForCode } = require('../../processing/processingRoutes')
const { buildCopy, SRC, OUT } = require('../../scripts/syncConsolidate')
const { generateXml, declarationItems } = require('../../export/asycudaXmlExporter')

let passed = 0, failed = 0
const check = (c, m) => { if (c) { passed++; console.log('  ✓ ' + m) } else { failed++; console.log('  ✗ ' + m) } }
const section = t => console.log(`\n── ${t} ──`)
const count = (xml, tag) => (xml.match(new RegExp(`<${tag}>`, 'g')) || []).length
const sumTag = (xml, tag) => Math.round([...xml.matchAll(new RegExp(`<${tag}>([\\d.]+)</${tag}>`, 'g'))].reduce((s, m) => s + Number(m[1]), 0) * 100) / 100

;(async () => {
  section('Generated copy is in step with src/features/boe/consolidate.js')
  const lf = t => t.replace(/\r\n/g, '\n')   // line endings may differ after a Windows checkout
  check(lf(fs.readFileSync(OUT, 'utf8')) === lf(buildCopy(fs.readFileSync(SRC, 'utf8'))), 'server/export/consolidateLines.js is current (else run: node server/scripts/syncConsolidate.js)')

  const ctx = { freightShare: 0.0837, insuranceShare: 0.0113, taxClearance: false }
  const inv = [
    ['LED bulb 9W E27 warm white', 200, 91.37, '85395200'], ['Solar panel mono 550W', 20, 1360.00, '85414300'],
    ['LED bulb 12W B22', 150, 83.33, '85395200'], ['Mobile phone 6.5in', 30, 2149.99, '85171300'],
    ['LED bulb 5W candle', 300, 77.77, '85395200'], ['Solar panel mono 450W', 10, 579.41, '85414300'],
    ['LED tube 18W', 120, 141.13, '85395200'], ['LED bulb 15W daylight', 80, 63.29, '85395200'],
    ['Inverter charger 3kVA', 4, 612.50, '85044000'], ['Stainless screws M8', 500, 60.00, '73181500'],
    ['Stainless screws M6', 800, 72.00, '73181500'], ['Beer lager 330ml', 240, 210.00, '22030000'],
    ['Cotton T-shirt men', 100, 400.00, '61091000'], ['Cotton T-shirt women', 120, 456.00, '61091000'],
  ]
  const lines = []
  for (let i = 0; i < inv.length; i++) {
    const [desc, qty, value, hs] = inv[i]
    lines.push(await priceLineForCode({ no: i + 1, desc, qty, unit: 'pcs', value, hs }, hs, ctx))
  }
  const ws = { importer: 'Acme & Sons', exporter: 'Shenzhen <Lights>', invoice_number: 'INV-1', currency: 'USD', exchange_rate: 26.5,
    invoice_value_usd: 6356.79, cif_value_usd: 6950, country_of_export: 'China', line_items: lines }
  const RBZ = 26.5

  section('Worksheet XML')
  const on = generateXml(ws, RBZ), off = generateXml(ws, RBZ, undefined, { consolidate: false })
  check(count(on, 'Item') === 9 && on.includes('<Total_number_of_items>9</Total_number_of_items>'), '14 lines → 9 ASYCUDA items (combine on by default; T-shirts without a weight stay separate — per-kg duty pending)')
  check(count(off, 'Item') === 14 && off.includes('<Total_number_of_items>14</Total_number_of_items>'), 'consolidate:false → 14 items as before')
  for (const tag of ['Duty_tax_amount', 'Total_CIF_itm', 'Amount_foreign_currency']) {
    const a = sumTag(on, tag), b = sumTag(off, tag)
    check(Math.abs(a - b) <= 0.05, `${tag} total: ${b} separate vs ${a} combined (cent rounding only)`)
  }
  check(on.includes('<Total_number_of_packages>2674</Total_number_of_packages>') && off.includes('<Total_number_of_packages>2674</Total_number_of_packages>'), 'package total unchanged (2674)')
  check(/<Commercial_Description>[^<]*\+\d+ more<\/Commercial_Description>/.test(on), 'combined item lists the invoice descriptions in Commercial_Description')
  check(on.includes('ACME &amp; SONS') && on.includes('SHENZHEN &lt;LIGHTS&gt;'), 'names still XML-escaped')

  section('Worksheet-shaped lines')
  const legacy = [
    { desc: 'Widget A', qty: 5, approved_hs: '8539.52.00', fob_value_usd: 10, cif_value_usd: 11, customs_duty_usd: 1.1, duty_rate: 0.1, vat_base_usd: 12.1, vat_usd: 1.88, vat_rate: 0.155 },
    { desc: 'Widget B', qty: 7, approved_hs: '85395200', fob_value_usd: 20, cif_value_usd: 22, customs_duty_usd: 2.2, duty_rate: 0.1, vat_base_usd: 24.2, vat_usd: 3.75, vat_rate: 0.155 },
    { desc: 'Widget C', qty: 1, hs_code: '85395200', fob_value_usd: 5, cif_value_usd: 5.5, customs_duty_usd: 0.55, duty_rate: 0.1, vat_base_usd: 6.05, vat_usd: 0.94, vat_rate: 0.155, _recalc_error: 'Recalculation failed' },
  ]
  const d = declarationItems({ ...ws, line_items: legacy })
  check(d.items.length === 2 && d.items[0].source_lines.join() === '1,2' && d.items[0].quantity === 12, 'approved_hs / desc / qty / no line_no handled: A+B combined (qty 12)')
  check(!d.items[1].merged && /review/i.test(d.items[1].separate_reason || ''), 'line whose recalculation failed stays on its own')

  section('Route')
  const route = fs.readFileSync(path.join(__dirname, '../../routes/worksheets.js'), 'utf8')
  check(/req\.query\.consolidate === '0'/.test(route) && /\{ consolidate \}\)/.test(route), 'route honours ?consolidate=0 and passes the choice to generateXml')
  check(route.includes("'X-Asycuda-Items'") && route.includes('Access-Control-Expose-Headers'), 'route reports item / line counts in headers')

  console.log(`\nWorksheet consolidation: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})().catch(e => { console.error(e); process.exit(1) })
