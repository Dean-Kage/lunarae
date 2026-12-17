'use strict'
/**
 * Combining invoice lines that share a tariff code into one ASYCUDA item (2026-12-17).
 * Lines are priced with the REAL server calculation (priceLineForCode → buildLineItem), then combined.
 *  - same HS + same treatment → one item; totals of every tax are unchanged
 *  - the combined item, recalculated by the server as ONE line, charges the same tax (what ASYCUDA would assess)
 *  - kept separate: needs review, unclassified, prohibited, vehicles, different origin, different unit,
 *    different licence status, different "higher of" side, and any group whose check fails
 *  - descriptions ≤ 70 characters; more than 99 items is flagged; CSV schedule lists every invoice line
 * Run: node tests/boe/consolidate.test.js   (from server/)
 */
const path = require('path')
const { pathToFileURL } = require('url')
const { priceLineForCode, buildLineItem } = require('../../processing/processingRoutes')
const { lookupTariff } = require('../../customs/tariffEngine')

let passed = 0, failed = 0
const check = (c, m) => { if (c) { passed++; console.log('  ✓ ' + m) } else { failed++; console.log('  ✗ ' + m) } }
const section = t => console.log(`\n── ${t} ──`)
const MONEY = ['fob_value_usd', 'cif_value_usd', 'customs_duty_usd', 'excise_usd', 'vat_base_usd', 'vat_usd', 'surtax_usd', 'presumptive_tax_usd', 'total_duty_usd']
const sum = (arr, k) => Math.round(arr.reduce((s, x) => s + (Number(x[k]) || 0), 0) * 100) / 100

;(async () => {
  const C = await import(pathToFileURL(path.resolve(__dirname, '../../../src/features/boe/consolidate.js')).href)
  const ctx = { freightShare: 0.0837, insuranceShare: 0.0113, taxClearance: false }   // odd shares → real rounding
  const inv = [
    // 5 kinds of LED bulb (8539.52, 10%)
    { no: 1, desc: 'LED bulb 9W E27 warm white', qty: 200, unit: 'pcs', value: 91.37, hs: '85395200' },
    { no: 2, desc: 'Solar panel mono 550W', qty: 20, unit: 'pcs', value: 1360.00, hs: '85414300' },
    { no: 3, desc: 'LED bulb 12W B22', qty: 150, unit: 'pcs', value: 83.33, hs: '85395200' },
    { no: 4, desc: 'Mobile phone 6.5in', qty: 30, unit: 'pcs', value: 2149.99, hs: '85171300' },
    { no: 5, desc: 'LED bulb 5W candle', qty: 300, unit: 'pcs', value: 77.77, hs: '85395200' },
    { no: 6, desc: 'Solar panel mono 450W', qty: 10, unit: 'pcs', value: 579.41, hs: '85414300' },
    { no: 7, desc: 'LED tube 18W', qty: 120, unit: 'pcs', value: 141.13, hs: '85395200' },
    { no: 8, desc: 'LED bulb 15W daylight', qty: 80, unit: 'pcs', value: 63.29, hs: '85395200' },
    { no: 9, desc: 'Inverter charger 3kVA', qty: 4, unit: 'pcs', value: 612.50, hs: '85044000' },
    { no: 10, desc: 'Stainless screws M8', qty: 500, unit: 'pcs', value: 60.00, hs: '73181500' },   // licence required
    { no: 11, desc: 'Stainless screws M6', qty: 800, unit: 'pcs', value: 72.00, hs: '73181500' },   // licence required
    { no: 12, desc: 'Beer lager 330ml', qty: 240, unit: 'pcs', value: 210.00, hs: '22030000' },      // needs review
    { no: 13, desc: 'Cotton T-shirt men', qty: 100, unit: 'pcs', value: 400.00, hs: '61091000', net_weight_kg: 18.5 },  // compound 40% + US$/kg
    { no: 14, desc: 'Cotton T-shirt women', qty: 120, unit: 'pcs', value: 456.00, hs: '61091000', net_weight_kg: 21.2 },
  ]
  const lines = []
  for (const it of inv) lines.push(await priceLineForCode(it, it.hs, ctx))
  lines.forEach((l, i) => { if (inv[i].net_weight_kg) l.net_weight_kg = inv[i].net_weight_kg })

  section('Realistic invoice (14 lines, priced by the server)')
  const r = C.consolidateLines(lines, { origin: 'CN' })
  const item = hs => r.items.filter(i => String(i.hs_code).startsWith(hs))
  check(item('85395200').length === 1 && item('85395200')[0].source_lines.join() === '1,3,5,7,8', '5 LED lines → ONE item (lines 1,3,5,7,8)')
  check(item('85414300').length === 2 && item('85414300').some(i => i.cbca_required) && item('85414300').some(i => !i.cbca_required), 'solar panels: one line needs CBCA, the other not → kept as 2 items (status preserved)')
  check(item('73181500').length === 1 && item('73181500')[0].import_licence_required, 'screws (licence required) combined with each other, licence flag kept')
  const tees = item('61091000')
  check(tees.length === 1 && tees[0].source_lines.join() === '13,14' && Math.abs(tees[0].net_weight_kg - 39.7) < 1e-9, 'compound-duty T-shirts combined; kg summed (39.7 kg)')
  check(item('22030000').length === 1 && !item('22030000')[0].merged && /review/i.test(item('22030000')[0].separate_reason), 'line needing review stays on its own, with the reason')
  check(r.stats.invoice_lines === 14 && r.items.length === 8, `14 invoice lines → ${r.items.length} ASYCUDA items`)
  check(r.items.map(i => i.item_no).join() === '1,2,3,4,5,6,7,8', 'items numbered 1..n in invoice order')

  section('Accuracy: totals unchanged')
  for (const k of MONEY) check(sum(r.items, k) === sum(lines, k), `${k}: ${sum(lines, k)} before = ${sum(r.items, k)} after`)
  check(r.stats.totals_match === true, 'totals_match reported')
  check(sum(r.items, 'quantity') === sum(lines, 'quantity'), 'total quantity unchanged')

  section('Accuracy: the combined item, assessed as ONE line, charges the same')
  for (const m of r.items.filter(i => i.merged)) {
    const src = m.source_lines.map(n => inv.find(x => x.no === n))
    const one = { no: 1, desc: 'combined', qty: src.reduce((s, x) => s + x.qty, 0), unit: 'pcs', value: +src.reduce((s, x) => s + x.value, 0).toFixed(2),
      ...(src.every(x => x.net_weight_kg) ? { net_weight_kg: src.reduce((s, x) => s + x.net_weight_kg, 0) } : {}) }
    const t = await priceLineForCode(one, src[0].hs, ctx)
    const tol = 0.01 * m.source_lines.length + 0.005
    const diffs = ['customs_duty_usd', 'vat_usd', 'excise_usd', 'surtax_usd', 'presumptive_tax_usd'].map(k => Math.abs(t[k] - m[k]))
    check(diffs.every(d => d <= tol), `${m.hs_code} (${m.source_lines.length} lines): one-line assessment within rounding — max diff US$${Math.max(...diffs).toFixed(3)}`)
  }

  section('Kept separate')
  const base = lines[0]
  const mk = over => ({ ...base, ...over })
  const pair = (a, b) => C.consolidateLines([mk({ line_no: 1, ...a }), mk({ line_no: 2, ...b })], { origin: 'CN' })
  check(pair({}, {}).items.length === 1, 'control: two identical-treatment lines combine')
  check(pair({ country_of_origin: 'CN' }, { country_of_origin: 'ZA' }).items.length === 2, 'different country of origin → separate')
  check(pair({ unit: 'pcs' }, { unit: 'kg' }).items.length === 2, 'different unit of quantity → separate')
  check(pair({}, { import_licence_required: true, compliance_status: 'LICENCE_REQUIRED' }).items.length === 2, 'different licence status → separate')
  check(pair({ alternative_applied: 'specific' }, { alternative_applied: 'ad_valorem' }).items.length === 2, '"higher of" rate: different side applied → separate')
  check(pair({}, { unclassified: true }).items.length === 2, 'unclassified → separate')
  check(pair({}, { compliance_status: 'PROHIBITED', prohibited: true }).items.length === 2, 'prohibited → separate')
  check(pair({}, { specific_duty_pending: true }).items.length === 2, 'specific duty waiting for quantity → separate')
  const cars = C.consolidateLines([mk({ line_no: 1, hs_code: '87032390' }), mk({ line_no: 2, hs_code: '87032390' })])
  check(cars.items.length === 2 && cars.separate.every(s => /Vehicle/.test(s.reason)), 'vehicles never combined (each declared on its own)')
  const bad = pair({}, { vat_usd: base.vat_usd + 5 })   // VAT that doesn't match the rate
  check(bad.items.length === 2 && /VAT/.test(bad.separate[0].reason), 'group failing the tax check → separate, reason names the tax')

  section('Descriptions, limits, schedule')
  const led = item('85395200')[0]
  check(led.commercial_description.length <= 70 && /LED bulb 9W/.test(led.commercial_description) && /more$/.test(led.commercial_description), `commercial description ≤ 70: "${led.commercial_description}"`)
  check(led.source_descriptions.length === 5, 'every original description kept on the item')
  check(C.summariseDescriptions(['A', 'B']) === 'A; B', 'short lists kept whole')
  const many = Array.from({ length: 120 }, (_, i) => mk({ line_no: i + 1, hs_code: String(10000000 + i * 1000) }))
  check(C.consolidateLines(many).stats.over_limit === true, 'more than 99 items flagged')
  const csv = C.consolidationScheduleCsv(lines, r)
  const rows = csv.split('\r\n')
  check(rows.length === 15 && rows[0].startsWith('ASYCUDA item,Invoice line'), 'CSV: header + one row per invoice line')
  check(rows.some(x => /^1,1,85395200/.test(x) && /Combined with 4 other/.test(x)), 'CSV shows LED line 1 → item 1, combined with 4 others')

  section('ASYCUDA XML (workspace generator, boeLogic.js)')
  {
    const B = await import(pathToFileURL(path.resolve(__dirname, '../../../src/features/boe/boeLogic.js')).href)
    const boe = { line_items: lines, country_of_origin: 'China', port_of_entry: 'Beitbridge', mode_of_transport: 'Road', importer: 'Moyo & Sons', exporter: 'Ningbo <Sunrise>',
      totals: { total_fob_usd: sum(lines, 'fob_value_usd'), total_cif_usd: sum(lines, 'cif_value_usd') }, freight_usd: 100, insurance_usd: 10 }
    const xml = B.generateASYCUDAXml(boe, 26.5, { consolidate: true })
    const xmlOff = B.generateASYCUDAXml(boe, 26.5, { consolidate: false })
    const count = x => (x.match(/<Item>/g) || []).length
    check(count(xml) === 8 && /<Total_number_of_items>8</.test(xml), 'combined XML: 8 <Item> blocks, Total_number_of_items 8')
    check(count(xmlOff) === 14 && /<Total_number_of_items>14</.test(xmlOff), 'combining off: 14 items as before')
    const taxSum = x => Math.round([...x.matchAll(/<Duty_tax_amount>([\d.]+)</g)].reduce((t, m) => t + Number(m[1]), 0) * 100) / 100
    check(Math.abs(taxSum(xml) - taxSum(xmlOff)) <= 0.05, `taxes in the XML unchanged: ${taxSum(xmlOff)} → ${taxSum(xml)} ZWG`)
    check(/MOYO &amp; SONS/.test(xml) && /NINGBO &lt;SUNRISE&gt;/.test(xml) && !/MOYO & SONS/.test(xml), '"&" and "<" in names are escaped (XML stays valid)')
    check(/<Commercial_Description>LED bulb 9W E27 warm white; /.test(xml), 'combined item carries the commercial description of its lines')
  }

  console.log(`\n══════════════════════════════════════════════════════\n  Consolidation: ${passed} passed, ${failed} failed\n══════════════════════════════════════════════════════`)
  process.exit(failed ? 1 : 0)
})().catch(e => { console.error(e); process.exit(1) })
