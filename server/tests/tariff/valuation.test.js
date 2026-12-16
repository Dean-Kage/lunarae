'use strict';
/**
 * Customs value (Incoterms, freight/insurance rules) and levies over duty/VAT/surtax.
 * Run: node server/tests/tariff/valuation.test.js   (no DB)
 */
const { deriveValuation } = require('../../customs/valuation');
const levies = require('../../customs/levies');
const { vatBase } = require('../../customs/vatRule');
const { lookupTariff } = require('../../customs/tariffEngine');
const { buildLineItem } = require('../../processing/processingRoutes');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const levels = v => v.warnings.map(w => `${w.level}:${w.field}`);
const has = (v, lvl, field) => v.warnings.some(w => w.level === lvl && w.field === field);

console.log('\nAir freight — higher of invoice and air waybill, then lower of that and 15% of FOB');
let v = deriveValuation({ invoiceTotal: 5000, incoterm: 'FOB', mode: 'Air', origin: 'CN', invoiceFreight: 800, transportDocFreight: 900, insurance: 20 });
check(v.freight === 750 && v.vdp === 5770, `invoice 800 / AWB 900 → higher 900, capped at 15% of 5,000 = 750 (VDP ${v.vdp})`);
v = deriveValuation({ invoiceTotal: 5000, incoterm: 'FOB', mode: 'Air', origin: 'CN', invoiceFreight: 300, transportDocFreight: 400, insurance: 20 });
check(v.freight === 400, 'invoice 300 / AWB 400 → 400 (below the 15% limit)');
v = deriveValuation({ invoiceTotal: 5000, incoterm: 'FOB', mode: 'Air', origin: 'CN', transportDocFreight: 600 });
check(v.freight === 600 && has(v, 'MEDIUM', 'insurance'), 'AWB only → 600; insurance not given is flagged');
v = deriveValuation({ invoiceTotal: 5000, incoterm: 'FOB', mode: 'Air', origin: 'CN' });
check(v.freight === 750 && v.insurance === 0 && /covers freight and insurance/.test(v.sources.freight), 'no freight by air → 15% of FOB, covering insurance');

console.log('\nOther modes — documents first, then the statutory defaults');
v = deriveValuation({ invoiceTotal: 10000, incoterm: 'FOB', mode: 'Road', origin: 'ZA' });
check(v.freight === 500 && v.insurance === 100 && v.vdp === 10600, 'road from South Africa, nothing given → 5% freight + 1% insurance');
for (const c of ['BW', 'LS', 'SZ', 'MZ', 'ZM', 'NA', 'MW']) {
  if (deriveValuation({ invoiceTotal: 1000, mode: 'Road', origin: c }).freight !== 50) check(false, `${c} should get 5%`);
}
check(true, 'all eight neighbouring SADC origins get 5%');
v = deriveValuation({ invoiceTotal: 10000, incoterm: 'FOB', mode: 'Rail', origin: 'KE' });
check(v.freight === 750 && v.insurance === 100, 'rail from Kenya → 7.5% freight + 1% insurance');
v = deriveValuation({ invoiceTotal: 10000, incoterm: 'FOB', mode: 'Road', origin: 'ZA', invoiceFreight: 320, insurance: 15 });
check(v.freight === 320 && v.insurance === 15 && v.warnings.length === 0, 'given freight and insurance are used as given');
v = deriveValuation({ invoiceTotal: 10000, incoterm: 'FOB', mode: 'Sea', origin: 'CN' });
check(v.freight === 1500 && v.insurance === 100 && v.vdp === 11600 && !has(v, 'HIGH', 'freight'), 'sea from China, nothing given → freight 15%, insurance 1% of FOB');
v = deriveValuation({ invoiceTotal: 10000, incoterm: 'FOB', mode: 'Road', origin: 'GB' });
check(v.freight === 1500 && v.insurance === 100, 'overseas goods by road (GB) → 15% / 1%');
v = deriveValuation({ invoiceTotal: 10000, incoterm: 'FOB', mode: 'Sea', origin: 'CN', transportDocFreight: 700, insurance: 30 });
check(v.freight === 700 && v.insurance === 30, 'sea with B/L freight and insurance given → given values used');
v = deriveValuation({ invoiceTotal: 10000, incoterm: 'FOB', mode: 'Road', origin: 'ZA' });
check(v.freight === 500 && v.insurance === 100, 'SADC neighbour by road still 5% + 1%');
v = deriveValuation({ invoiceTotal: 10000, incoterm: 'FOB', mode: 'Road' });
check(has(v, 'HIGH', 'freight'), 'no origin, road → freight HIGH (ask for origin)');
v = deriveValuation({ invoiceTotal: 10000, incoterm: 'FOB', mode: 'Road' });
check(has(v, 'HIGH', 'freight'), 'origin missing → freight alert asks for the country');

console.log('\nIncoterms → FOB → VDP');
v = deriveValuation({ invoiceTotal: 5000, incoterm: 'EXW', mode: 'Air', origin: 'NL', chargesToOnBoard: 25 });
check(v.fob === 5025 && v.freight === 753.75 && v.vdp === 5778.75, 'Lesson case B: EXW 5,000 + messenger 10 + export docs 15 = FOB 5,025; air 15% → VDP 5,778.75');
v = deriveValuation({ invoiceTotal: 5000, incoterm: 'EXW', mode: 'Air', origin: 'NL' });
check(has(v, 'HIGH', 'chargesToOnBoard'), 'EXW without charges to on-board → HIGH alert');
v = deriveValuation({ invoiceTotal: 4050, incoterm: 'EXW', mode: 'Road', origin: 'CN', chargesToOnBoard: 350, transportDocFreight: 1150 });
check(v.fob === 4400 && v.freight === 1150 && v.insurance === 44 && v.vdp === 5594, 'Lesson case D: 4,500 − 450 + loading/packing 350 = FOB 4,400; freight 650 + 500; insurance 1% → VDP 5,594');
v = deriveValuation({ invoiceTotal: 11000, incoterm: 'CIF', mode: 'Sea', origin: 'CN', invoiceFreight: 900, insurance: 100 });
check(v.fob === 10000 && v.vdp === 11000 && v.fobKnown, 'CIF 11,000 with freight 900 and insurance 100 → FOB 10,000, VDP = invoice');
v = deriveValuation({ invoiceTotal: 11000, incoterm: 'CIF', mode: 'Sea', origin: 'CN' });
check(v.vdp === 11000 && v.freight === 0 && !v.fobKnown && !has(v, 'HIGH', 'freight'), 'CIF without breakdown → VDP = invoice (no double-counted freight)');
v = deriveValuation({ invoiceTotal: 5900, incoterm: 'CFR', mode: 'Air', origin: 'CN', invoiceFreight: 900, insurance: 10 });
check(v.fob === 5000 && v.freight === 750 && v.vdp === 5760, 'CPT/CFR by air: freight in price 900 deducted, then the 15% limit applies');
v = deriveValuation({ invoiceTotal: 20000, incoterm: 'DDP', mode: 'Road', origin: 'ZA' });
check(has(v, 'HIGH', 'dutiesInPrice') && has(v, 'MEDIUM', 'postImportationCosts'), 'DDP without duty breakdown → HIGH alert');
v = deriveValuation({ invoiceTotal: 20000, incoterm: 'DAP', mode: 'Road', origin: 'ZA', invoiceFreight: 800, insurance: 50, postImportationCosts: 300 });
check(v.fob === 18850 && v.vdp === 19700, 'DAP: transport inside Zimbabwe (300) deducted; VDP stops at the border');
v = deriveValuation({ invoiceTotal: 1000, mode: 'Road', origin: 'ZA' });
check(v.incoterm === 'FOB' && has(v, 'MEDIUM', 'incoterm'), 'no Incoterm → treated as FOB with a warning');

console.log('\nLine pricing uses the consignment valuation');
const cl = hs => { const t = lookupTariff(hs); return { hs_code: hs, duty_rate: t.duty.general, tariff: t, confidence: 95 }; };
v = deriveValuation({ invoiceTotal: 11000, incoterm: 'CIF', mode: 'Sea', origin: 'CN', invoiceFreight: 900, insurance: 100 });
const ctx = { fobFactor: v.fobFactor, freightShare: v.freightShare, insuranceShare: v.insuranceShare };
const a = buildLineItem({ no: 1, desc: 'Phones', qty: 10, value: 6600 }, cl('85171300'), ctx);
const b = buildLineItem({ no: 2, desc: 'Phones', qty: 10, value: 4400 }, cl('85171300'), ctx);
check(a.fob_value_usd === 6000 && b.fob_value_usd === 4000 && a.cif_value_usd + b.cif_value_usd === 11000, 'CIF invoice lines: FOB 6,000 + 4,000, line VDPs add up to 11,000');
check(a.customs_duty_usd === 1650, 'duty on line VDP 6,600 × 25% = 1,650 (freight not added twice)');

console.log('\nVAT base excludes surtax and levies');
check(vatBase({ cif: 1000, duty: 400, excise: 50, surtax: 300 }) === 1450, 'vatBase(1000, 400, 50, surtax 300) = 1,450');

console.log('\nVehicle surcharge (SI 239A/2025 per ZITA — flagged)');
const s0 = levies.vehicleSurcharge({ hsCode: '87032399', unitFob: 120000, vdp: 130000 });
const s1 = levies.vehicleSurcharge({ hsCode: '87032399', unitFob: 120000.01, vdp: 130000 });
const s2 = levies.vehicleSurcharge({ hsCode: '87032399', unitFob: 300001, vdp: 320000 });
const s3 = levies.vehicleSurcharge({ hsCode: '87032399', unitFob: 700001, vdp: 750000 });
check(s0.amount === 0 && s1.rate === 0.3 && s2.rate === 0.4 && s3.rate === 0.5, 'bands: ≤120k none, >120k 30%, >300k 40%, >700k 50%');
check(levies.vehicleSurcharge({ hsCode: '87042190', unitFob: 500000, vdp: 500000 }).amount === 0, 'goods vehicles (87.04) excluded');
const car = buildLineItem({ no: 1, desc: 'New Mercedes S-Class', qty: 1, value: 350000 }, cl('87032399'), { taxClearance: true });
check(car.vehicle_surcharge_usd === 140000 && car.review_required && car.vat_base_usd === 350000 + car.customs_duty_usd,
  'US$350k car: surcharge 40% of VDP = 140,000, not in the VAT base, line flagged');
const twoCars = buildLineItem({ no: 1, desc: 'New Toyota', qty: 2, value: 200000 }, cl('87032399'), {});
check(twoCars.vehicle_surcharge_usd === 0, 'threshold is per vehicle: 2 cars at US$100k each → no surcharge');

console.log('\nPresumptive tax (ITF 263)');
const pt = { no: 1, desc: 'Phones', qty: 10, value: 1000 };
check(buildLineItem(pt, cl('85171300'), { taxClearance: false }).presumptive_tax_usd === 200, 'no tax clearance → 20% of VDP');
check(buildLineItem(pt, cl('85171300'), { taxClearance: true }).presumptive_tax_usd === 0, 'valid ITF 263 → none');
check(buildLineItem(pt, cl('85171300'), {}).presumptive_tax_usd === 0, 'not stated → none (the BOE page asks)');
const ptLine = buildLineItem(pt, cl('85171300'), { taxClearance: false });
check(ptLine.total_duty_usd === +(ptLine.customs_duty_usd + ptLine.vat_usd + 200).toFixed(2) && ptLine.vat_base_usd === 1250, 'presumptive tax is in the total, not the VAT base');

console.log('\nDuty in foreign currency');
const fx = levies.dutyCurrency({ hsCode: '27101213', duty: 80, foreignCurrencyDuty: { basis: 'SI 161 of 2024' } });
check(fx.forex === 80 && fx.local === 0 && !fx.review, 'SI 161/2024 code: all duty in foreign currency');
const vfx = levies.dutyCurrency({ hsCode: '87032190', duty: 1000 });
check(vfx.forex === 500 && vfx.local === 500 && !vfx.review, '8703.21.90: 50/50 split (SI 72A/2022 s3(2A))');
const v2 = levies.dutyCurrency({ hsCode: '87032399', duty: 1000 });
check(v2.forex === 1000 && v2.local === 0, '8703.23.99: all duty in foreign currency (SI 252A/2018)');
const gov = levies.dutyCurrency({ hsCode: '87032399', duty: 1000, governmentImporter: true });
check(gov.forex === 0 && gov.local === 1000, 'Government Ministry vehicle: local currency (SI 72A proviso)');
const ch = levies.dutyCurrency({ hsCode: '04061000', duty: 40 });
check(ch && ch.forex === 40 && /252A/.test(ch.basis), 'cheese 0406.10.00: foreign currency (SI 252A/2018)');
const bag = levies.dutyCurrency({ hsCode: '42021910', duty: 10 });
check(bag && bag.review, '4202.19.10: mapped from 4202.19.00 — flagged for review');
check(levies.dutyCurrency({ hsCode: '04061000', duty: 40, asOf: '2018-01-01' }) === null, 'before 23 Nov 2018: not designated');
check(levies.dutyCurrency({ hsCode: '85171300', duty: 100 }) === null, 'other goods: no split');

console.log('\nIncoterm detection');
const { detectIncoterm } = require('../../customs/valuation');
let d = detectIncoterm('COMMERCIAL INVOICE\nIncoterms 2020: CIF Beira\nItem  FOB value');
check(d.incoterm === 'CIF' && d.confidence === 'high', 'labelled "Incoterms 2020: CIF Beira" → CIF');
check(detectIncoterm('Price terms: C&F Durban').incoterm === 'CFR', 'C&F → CFR');
check(detectIncoterm('Shipping Terms: DDU').incoterm === 'DAP', 'DDU → DAP');
check(detectIncoterm('Delivery terms - DAT Harare').incoterm === 'DPU', 'labelled DAT → DPU');
check(detectIncoterm('Ex Works Johannesburg').incoterm === 'EXW', 'full name "Ex Works" → EXW');
check(detectIncoterm('Date DAT 2026').incoterm === null, 'unlabelled "DAT" is not read as an Incoterm');
d = detectIncoterm('Qty  Desc  FOB value\n1  pump  100');
check(d.incoterm === null && !d.ambiguous, '"FOB value" column heading alone → not detected (user asked)');
d = detectIncoterm('Terms FOB Shanghai\nalso CIF Beira');
check(d.incoterm === null && d.ambiguous && d.candidates.length === 2, 'two different terms → ambiguous, user asked');
check(detectIncoterm('').incoterm === null, 'no text → user asked');
d = detectIncoterm('品名: 水壶\n贸易条款: FOB 宁波');
check(d.incoterm === 'FOB' && d.confidence === 'high', 'Chinese label 贸易条款 → labelled FOB');
console.log(`\nValuation & levies: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
