'use strict';
/** Line-level duty from the authoritative tariff. Run: node server/tests/tariff/lineDuty.test.js */
const { lookupTariff } = require('../../customs/tariffEngine');
const { buildLineItem } = require('../../processing/processingRoutes');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const ctx = { freightShare: 0, insuranceShare: 0 };
const cl = (hs, extra = {}) => {
  const t = lookupTariff(hs);
  return { hs_code: hs, duty_rate: t.duty.general, tariff: t, cbca_required: false, licence_required: false, confidence: 95, ...extra };
};

console.log('\nTariff engine uses the book');
const ph = lookupTariff('85171300');
check(ph.duty.general === 25 && ph.duty.source.instrument === 'SI 203 of 2022' && ph.duty.source.page, 'smartphones 25%, cited to SI 203/2022 with page');
const dress = lookupTariff('30051000');
check(dress.duty.general === 10, 'adhesive dressings 10% from the book');
// Engine A's tariffCodes.json used to override the duty for its 68 codes; the book now wins.
const ea = require('../../customs-engine/database/tariffCodes.json').codes;
const overridden = ea.filter(c => { const t = lookupTariff(c.hs_code); return t.duty.source.rateSource === 'book' && Number(c.duty_rates.general) !== t.duty.general; });
check(overridden.length > 0 && overridden.every(c => lookupTariff(c.hs_code).duty.source.instrument), `${overridden.length} Engine A codes now take the book rate`);
const yogT = lookupTariff('04032000');
check(yogT.duty.specific && yogT.duty.specific.amount_usd === 0.5 && yogT.duty.specific.per === 'l', 'yogurt exposes its specific component (US$0.50/L)');
const tob = lookupTariff('24031110');
check(tob.duty.general === 80 && tob.excise.applicable === true, 'cigarette tobacco 80% and excise applicable');
const fabricExcise = lookupTariff('52081100');
check(fabricExcise.excise.applicable === false, 'compound "+ US$/kg" is not mistaken for excise (cotton fabric)');

console.log('\nbuildLineItem');
// 1000 L of yogurt at USD 2,000 CIF: 40% = 800, + 1000 L x 0.50 = 500 -> duty 1,300
let l = buildLineItem({ no: 1, desc: 'Yogurt', qty: 1000, unit: 'L', value: 2000 }, cl('04032000'), ctx);
check(l.ad_valorem_duty_usd === 800 && l.specific_duty_usd === 500 && l.customs_duty_usd === 1300 && !l.specific_duty_pending,
  'compound duty charged when quantity is in litres (800 + 500 = 1,300)');
check(Math.abs(l.vat_base_usd - (2000 + 1300)) < 0.01, 'VAT base includes the specific duty');
l = buildLineItem({ no: 1, desc: 'Yogurt', qty: 400, unit: 'cartons', value: 2000 }, cl('04032000'), ctx);
check(l.customs_duty_usd === 800 && l.specific_duty_pending && l.review_required && l.duty_warnings.some(w => /US\$0.5\/l/.test(w)),
  'piece counts are never treated as litres: specific part flagged, line sent to review');
l = buildLineItem({ no: 1, desc: 'Cotton fabric', qty: 0, value: 1000, net_weight_kg: 120 }, cl('52081100'), ctx);
check(l.customs_duty_usd === 400 + 300, 'net weight supplied: 40% + 120 kg x US$2.50 = 700 (SI 195/2026)');
const alt = Object.values(require('../../../data/tariff/zw_tariff.json').lines).find(x => x.duty.kind === 'alternative');
// Alternative "40% or US$0.50/L": the higher duty applies (ZITA 2026 Lesson 2)
l = buildLineItem({ no: 1, desc: 'Cooking oil', qty: 1000, unit: 'L', value: 1000 }, cl('15079010'), ctx);
check(l.customs_duty_usd === 500 && l.alternative_applied === 'specific' && !l.specific_duty_pending,
  'cooking oil 1,000 L at $1,000: US$0.50/L = $500 beats 40% = $400 → $500');
l = buildLineItem({ no: 1, desc: 'Cooking oil', qty: 100, unit: 'L', value: 1000 }, cl('15079010'), ctx);
check(l.customs_duty_usd === 400 && l.alternative_applied === 'ad_valorem' && l.specific_duty_usd === 0,
  'cooking oil 100 L at $1,000: 40% = $400 beats $50 → $400');
l = buildLineItem({ no: 1, desc: 'x', qty: 10, unit: 'cartons', value: 1000 }, cl(alt.hs_code), ctx);
check(l.review_required && l.specific_duty_pending && l.duty_warnings.some(w => /the higher applies/.test(w)),
  `alternative rate (${alt.hs_display}) without a quantity in its unit: flagged for review`);
l = buildLineItem({ no: 1, desc: 'Phones', qty: 10, value: 8000 }, cl('85171300'), ctx);
check(l.customs_duty_usd === 2000 && l.specific_duty_usd === 0 && l.duty_warnings.length === 0 && l.duty_source.page,
  'plain ad valorem line unchanged (8,000 x 25% = 2,000) and cites its page');

console.log(`\nLine duty: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
