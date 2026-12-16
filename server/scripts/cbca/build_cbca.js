'use strict'
/**
 * Builds data/controls/zw_cbca.json from SI 35 of 2024 — Control of Goods (Open General Import
 * Licence) (Standards Assessment) (Consignment Based Conformity Assessment (CBCA)) Notice, 2024.
 *
 *   s5   Fourth Schedule goods with FOB value MORE than US$1 000 → CBCA
 *   s5A  First Schedule goods → CBCA irrespective of FOB value
 *   s6(2)(3) First/Second-Schedule goods arriving without a Certificate of Conformity → compulsory
 *        destination assessment + penalty of 12% of CIF value (plus inspection fees)
 *   Exempt: United Nations organisations and Diplomatic Missions (Vienna Convention)
 *   Tariff headings are the conclusive basis (descriptions are not exhaustive).
 *   8418.99.10 and 8418.99.90 are expressly excluded.
 *
 * Source list: data/controls/si35_2024_fourth_schedule.txt (Tariff Code column as printed).
 * Run: node server/scripts/cbca/build_cbca.js
 */
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..', '..', '..')
const TARIFF = require(path.join(ROOT, 'data', 'tariff', 'zw_tariff.json')).lines

const FIRST = ['87.01', '87.02', '87.03', '87.04', '87.05', '87.06', '87.07', '87.16']
const EXCLUDED = ['8418.99.10', '8418.99.90']
const fourth = fs.readFileSync(path.join(ROOT, 'data', 'controls', 'si35_2024_fourth_schedule.txt'), 'utf8')
  .split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'))

const digits = s => s.replace(/\D/g, '')
const issues = []
for (const c of fourth) {
  const p = digits(c)
  if (!Object.keys(TARIFF).some(k => k.startsWith(p))) issues.push({ code: c, problem: 'no tariff-book line under this code' })
}
const out = {
  meta: {
    instrument: 'SI 35 of 2024',
    title: 'Control of Goods (Open General Import Licence) (Standards Assessment) (Consignment Based Conformity Assessment (CBCA)) Notice, 2024',
    generated: new Date().toISOString().slice(0, 10),
    threshold: { amount: 1000, currency: 'USD', basis: 'FOB', rule: 'more than' },
    penalty: 'Goods without a Certificate of Conformity: compulsory destination assessment before clearance, inspection fees, and a penalty of 12% of the CIF value (s6(2)-(3))',
    certificate: 'Certificate of Conformity from the appointed Conformity Assessment Body, assessed in the country of origin (s6(1))',
    exemptions: ['United Nations organisations', 'Diplomatic Missions'],
    issues,
  },
  first_schedule: FIRST.map(digits),
  fourth_schedule: fourth.map(digits),
  excluded: EXCLUDED.map(digits),
}
fs.writeFileSync(path.join(ROOT, 'data', 'controls', 'zw_cbca.json'), JSON.stringify(out, null, 1))
console.log(`zw_cbca.json: First ${out.first_schedule.length}, Fourth ${out.fourth_schedule.length}, excluded ${out.excluded.length}, ${issues.length} issue(s)`, issues)
