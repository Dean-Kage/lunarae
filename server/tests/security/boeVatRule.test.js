'use strict'
/**
 * BOE page VAT rule (owner approved 2026-11-26: "fix the boe page vat, the vat rate is 15.5").
 *  1. ZimraBOEViewer.jsx stays identical to git HEAD (still protected).
 *  2. LunaraeBOE.jsx carries the approved changes: shipment-file picker (2026-11-25), VAT fix,
 *     and component 5 (2026-12-11): server-priced lines, entered freight/insurance/origin.
 *  3. Line VAT follows the server rule (customs/vatRule.js): base = CIF + duty + excise (surtax excluded, 2026-12-14)
 *     at 15.5%; the page's own totalling code is run in a sandbox.
 * Run: node tests/security/boeVatRule.test.js   (from server/)
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto')
const H = require('./_harness')
const ROOT = path.join(H.R(), '..')
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, f))).digest('hex')
H.section('Protected pages')
{
  let head = null
  try { head = require('child_process').execFileSync('git', ['show', 'HEAD:src/pages/ZimraBOEViewer.jsx'], { cwd: ROOT, maxBuffer: 64 << 20 }) } catch { /* no git */ }
  if (head) H.check(crypto.createHash('sha256').update(head).digest('hex') === sha('src/pages/ZimraBOEViewer.jsx'), 'ZimraBOEViewer.jsx is identical to git HEAD')
  else console.log('  - ZimraBOEViewer.jsx: git unavailable, comparison skipped')
}
const src = fs.readFileSync(path.join(ROOT, 'src', 'pages', 'LunaraeBOE.jsx'), 'utf8')
H.check(/shipmentIdRef/.test(src) && /Shipment file/.test(src), 'LunaraeBOE.jsx has the approved shipment-file picker')

function extract(startRe) {
  const start = src.search(startRe)
  if (start < 0) throw new Error('not found: ' + startRe)
  let depth = 0, i = src.indexOf(') {', start) + 2   // body brace, not a default-param {}
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break }
  return src.slice(start, i + 1)
}
// Since component 5 (owner authorised 2026-12-11) the page no longer prices lines itself:
// every line's duty/excise/surtax/VAT comes from the server (processingRoutes.buildLineItem,
// customs/vatRule.js) and the page only totals them (summariseBoe).
H.check(!/HS_KNOWLEDGE|enrichWithKnowledgeBase/.test(src), 'page holds no local HS table or re-pricing (D2)')
H.check(!/\*\s*0\.155|0\.145|VAT 14\.5%|× 14\.5%/.test(src), 'page applies no VAT rate of its own')

const { buildLineItem } = require(H.R('processing', 'processingRoutes.js'))
const { lookupTariff } = require(H.R('customs', 'tariffEngine.js'))
const { vatBase } = require(H.R('customs', 'vatRule.js'))
const near = (a, b) => Math.abs(a - b) < 0.011
const t = lookupTariff('61091000')       // t-shirts — ad valorem line in SI 203/2022
const rate = t.duty.general
const mk = (extra = {}) => buildLineItem({ no: 1, desc: 'Cotton t-shirts', qty: 1, value: 1000 },
  { hs_code: '61091000', duty_rate: rate, tariff: t, ...extra }, { freightShare: 0, insuranceShare: 0 })

H.section(`Server line calculation (61091000, duty ${rate}%)`)
{
  const li = mk({ surtax: { surtaxApplicable: true, surtaxRate: 25 } })
  const duty = 1000 * rate / 100, surtax = 250, base = 1000 + duty + li.excise_usd
  H.check(near(li.surtax_usd, 250), `surtax 25% of CIF = 250 (got ${li.surtax_usd})`)
  H.check(near(li.vat_base_usd, base) && near(li.vat_base_usd, vatBase({ cif: 1000, duty, excise: li.excise_usd, surtax })), `VAT base = CIF + duty + excise = ${base}, surtax excluded (got ${li.vat_base_usd})`)
  H.check(near(li.vat_usd, base * 0.155), `VAT at 15.5% (got ${li.vat_usd})`)
  H.check(near(li.total_duty_usd, duty + li.excise_usd + surtax + li.vat_usd), 'line total = duty + excise + surtax + VAT')
}

const consts = src.slice(src.indexOf('const DEFAULT_TAX_CODES'), src.indexOf('];', src.indexOf('const TAX_FIELDS')) + 2)
const code = [consts, extract(/function summariseBoe\(/), 'module.exports = { summariseBoe }'].join('\n\n')
const sandbox = { module: { exports: {} }, console }
vm.runInNewContext(code, sandbox)
const { summariseBoe } = sandbox.module.exports

H.section('BOE page totals (summariseBoe, run from the live page source)')
{
  const lines = [
    { line_no: 1, cif_value_usd: 1000, customs_duty_usd: 400, excise_usd: 0, surtax_usd: 250, vat_usd: 217, total_duty_usd: 867 },
    { line_no: 2, cif_value_usd: 1000, customs_duty_usd: 400, excise_usd: 560, surtax_usd: 0, vat_usd: 303.8, total_duty_usd: 1263.8 },
  ]
  const r = summariseBoe({ country_of_origin: 'China', totals: { total_fob_usd: 2000 }, line_items: lines }, 26.5, {})
  H.check(near(r.totals.total_duty_payable_usd, 867 + 1263.8), 'BOE total = sum of duty + excise + surtax + VAT')
  H.check(near(r.totals.total_surtax_usd, 250) && near(r.totals.total_excise_usd, 560), 'BOE totals include surtax and excise')
  H.check(near(r.totals.total_duty_payable_zwg, (867 + 1263.8) * 26.5), 'ZWG total at the RBZ rate')
  H.check(r.line_items[0].customs_duty_usd === 400 && r.line_items[1].vat_usd === 303.8, 'line values are not changed by the page')
  const est = summariseBoe({ country_of_origin: '', totals: {}, line_items: lines }, 26.5, { warnings: [{ level: 'HIGH', field: 'freight', text: 'Freight not given' }], taxClearance: null })
  H.check(!est.ready_to_register && est.compliance_alerts.some(a => a.item === 'Customs value' && a.severity === 'HIGH') && est.compliance_alerts.some(a => /origin/i.test(a.item)) && est.compliance_alerts.some(a => /ITF 263/.test(a.item)), 'valuation alerts, missing origin and unstated tax clearance are flagged; not ready to register')
  const lv = summariseBoe({ country_of_origin: 'Japan', totals: {}, line_items: [{ line_no: 1, cif_value_usd: 350000, customs_duty_usd: 140000, excise_usd: 0, surtax_usd: 0, vat_usd: 75950, vehicle_surcharge_usd: 140000, presumptive_tax_usd: 70000 }] }, 26.5, { warnings: [], taxClearance: false })
  H.check(near(lv.totals.total_duty_payable_usd, 140000 + 75950 + 140000 + 70000) && near(lv.totals.total_vehicle_surcharge_usd, 140000) && near(lv.totals.total_presumptive_tax_usd, 70000), 'BOE total includes vehicle surcharge and presumptive tax')
  const xmlAlert = (lv.compliance_alerts || []).find(x => x.field === 'ASYCUDA XML' || /ASYCUDA XML/.test(JSON.stringify(x)))
  H.check(!!xmlAlert && /Vehicle surcharge, Presumptive tax/.test(JSON.stringify(xmlAlert)), 'no tax code set → BOE warns surcharge and presumptive tax are not in the XML')
  const lv2 = summariseBoe({ country_of_origin: 'Japan', totals: {}, asycuda_tax_codes: { duty: '101', vat: '102', surtax: '103', excise: '', vehicle_surcharge: 'VSC', presumptive_tax: 'PTX' }, line_items: [{ line_no: 1, cif_value_usd: 350000, customs_duty_usd: 140000, vat_usd: 75950, vehicle_surcharge_usd: 140000, presumptive_tax_usd: 70000 }] }, 26.5, { warnings: [], taxClearance: false })
  H.check(!/ASYCUDA XML/.test(JSON.stringify(lv2.compliance_alerts || [])), 'codes set by admin → no ASYCUDA XML warning')
}
process.exitCode = H.summary('BOE page VAT rule') ? 1 : 0
