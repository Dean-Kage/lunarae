'use strict';
/**
 * Tariff source tests: values are checked against the printed SI 203 of 2022
 * (page cited per case) and SI 195 of 2026.  Run: node server/tests/tariff/tariffSource.test.js
 */
const ts = require('../../customs/tariffSource');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };

console.log('\nTariff source — SI 203/2022 consolidated');
const m = ts.meta();
check(m && m.jurisdiction === 'ZW', 'dataset loads with jurisdiction ZW');
check(ts.size() >= 6600, `holds the First Schedule (${ts.size()} lines)`);
check(m.instruments.every(i => /^[0-9a-f]{64}$/.test(i.sha256)), 'every source instrument is pinned by SHA-256');
check(/NOT reflected/.test(m.completeness_notice), 'completeness notice warns about unsupplied amendments');

const cases = [
  ['8517.13.00', 'ad_valorem', 25, 'smartphones 25% (p.966)'],
  ['3005.10.00', 'ad_valorem', 10, 'adhesive dressings 10% (BOE page table wrongly had 25%)'],
  ['8471.30.00', 'ad_valorem', 0, 'portable computers free'],
];
for (const [code, kind, pct, label] of cases) {
  const l = ts.getLine(code);
  check(l && l.duty.kind === kind && l.duty.pct === pct && l.rateSource === 'book', label);
}
const yog = ts.getLine('0403.20.00');
check(yog && yog.duty.kind === 'compound' && yog.duty.pct === 40 && yog.duty.amount_usd === 0.5 && yog.duty.per === 'l',
  'yogurt is compound 40% + US$0.50/L (knowledge base dropped the US$ part)');
const tob = ts.getLine('2403.11.10');
check(tob && tob.duty.pct === 80 && tob.duty.excise === true, 'cigarette tobacco 80% + Excise (knowledge base had 60%)');
const cig = ts.getLine('2402.20.10');
check(cig && cig.duty.excise === true && cig.duty.pct === 40, 'cigarettes carry the excise flag');

console.log('\nAmendments');
const fab = ts.getLine('5208.11.00');
check(fab && fab.duty.kind === 'compound' && fab.duty.pct === 40 && fab.duty.amount_usd === 2.5 && fab.duty.per === 'kg',
  'SI 195/2026: cotton fabric 5208.11.00 now 40% + US$2.50/kg');
check(fab.amendments.some(a => a.instrument === 'SI 195 of 2026' && a.effectiveFrom === '2026-11-27'), 'amendment recorded with effective date');
const before = ts.getLine('5208.11.00', { asOf: '2026-11-26' });
check(before.duty.pct === 30 && before.duty.amount_usd === 2.5, 'as of 26 Nov 2026 the previous rate (30% + US$2.50/kg) applies');
const canvas = ts.getLine('5512.19.10');
check(canvas && canvas.duty.pct === 40, 'line recovered from the hidden text layer also amended (5512.19.10)');

console.log('\nProvenance');
const all = ['01012100', '85171300', '22030010', '87032300', '96190000'].map(c => ts.getLine(c)).filter(Boolean);
check(all.every(l => l.source && l.source.instrument), 'lines cite their instrument');
check(all.every(l => l.rateSource === 'book' ? (l.source.page || l.source.pairing === 'amendment') : l.needsReview),
  'book rates cite a page; non-book rates are flagged for review');
check(ts.getLine('9999.99.99') === null, 'unknown code returns null (never invented)');
check(ts.adValoremPct({ kind: 'specific', amount_usd: 1, per: 'kg' }) === 0 && ts.adValoremPct({ kind: 'missing' }) === null,
  'adValoremPct: specific -> 0, missing -> null');

console.log(`\nTariff source: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
