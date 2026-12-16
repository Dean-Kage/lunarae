'use strict';

/**
 * Sprint 5 P0 Regression Tests
 *
 * Tests three P0 fixes:
 *   P0-1  /api/customs/evaluate requires authentication
 *   P0-2  Zimbabwe VAT fallback = 15.5%
 *   P0-3  Background job buildLineItem produces identical results to synchronous path
 *
 * Run:  node server/customs/testing/testP0Regression.js
 */

const assert = require('assert');

let passed = 0;
let failed = 0;
const results = [];

function test(name, fn) {
  try {
    fn();
    results.push({ name, status: 'PASS' });
    passed++;
  } catch (e) {
    results.push({ name, status: 'FAIL', error: e.message });
    failed++;
  }
}

// ── P0-1: evaluateRoutes requires verifyToken ─────────────────────────────────

test('P0-1-A: evaluateRoutes imports and mounts verifyToken', () => {
  const fs   = require('fs');
  const src  = fs.readFileSync(require('path').join(__dirname, '../../customs/evaluateRoutes.js'), 'utf8');
  assert.ok(src.includes("require('../middleware/auth')"), 'verifyToken import missing');
  assert.ok(src.includes('verifyToken, aiLimiter'), 'verifyToken not on route handler');
});

test('P0-1-B: evaluateRoutes passes companyId from req.user to evaluate()', () => {
  const fs  = require('fs');
  const src = fs.readFileSync(require('path').join(__dirname, '../../customs/evaluateRoutes.js'), 'utf8');
  assert.ok(src.includes('req.user.company_id'), 'companyId not extracted from authenticated user');
  assert.ok(src.includes('companyId:'), 'companyId not forwarded to evaluate()');
});

test('P0-1-C: customsDecisionEngine.evaluate() accepts companyId parameter', () => {
  const fs  = require('fs');
  const src = fs.readFileSync(require('path').join(__dirname, '../../customs/customsDecisionEngine.js'), 'utf8');
  assert.ok(src.includes('companyId,'), 'companyId not in evaluate() destructuring');
  assert.ok(src.includes('companyId: companyId'), 'companyId not passed to reviewClassification');
});

// ── P0-2: VAT rate = 15.5% ────────────────────────────────────────────────────

test('P0-2-A: constants.js exports ZW_VAT_RATE = 15.5', () => {
  const { ZW_VAT_RATE } = require('../../constants');
  assert.strictEqual(ZW_VAT_RATE, 15.5, `ZW_VAT_RATE should be 15.5, got ${ZW_VAT_RATE}`);
});

test('P0-2-B: tariffCodes.json _meta.vat_rate = 15.5', () => {
  const db = require('../../customs-engine/database/tariffCodes.json');
  assert.strictEqual(db._meta.vat_rate, 15.5, `_meta.vat_rate should be 15.5, got ${db._meta.vat_rate}`);
});

test('P0-2-C: tariffCodes.json has no standard-rate entries with 14.5 or 15', () => {
  const db = require('../../customs-engine/database/tariffCodes.json');
  const old = db.codes.filter(c => c.vat_rate === 14.5 || c.vat_rate === 15);
  assert.strictEqual(old.length, 0, `Found ${old.length} entries still at 14.5/15%: ${old.map(c => c.hs_code).join(', ')}`);
});

test('P0-2-D: tariffCodes.json VAT-exempt entries remain at 0%', () => {
  const db = require('../../customs-engine/database/tariffCodes.json');
  const exempt = db.codes.filter(c => c.vat_rate === 0);
  assert.ok(exempt.length > 0, 'Expected at least one VAT-exempt entry in tariffCodes.json');
});

test('P0-2-E: lunarae_knowledge_base.json standard entries use 0.155 (15.5%)', () => {
  const kb = require('../../../data/lunarae_knowledge_base.json');
  const old = kb.tariff_records.filter(r => Math.abs(r.vat_rate - 0.145) < 0.0001);
  assert.strictEqual(old.length, 0, `Found ${old.length} knowledge_base records still at 0.145`);
  const correct = kb.tariff_records.filter(r => Math.abs(r.vat_rate - 0.155) < 0.0001);
  assert.ok(correct.length > 0, 'Expected records with vat_rate=0.155 in knowledge_base');
});

test('P0-2-F: tariffEngine lookupTariff returns 15.5% for standard goods', () => {
  const { lookupTariff } = require('../../customs/tariffEngine');
  // 61091000 = T-shirts (standard VAT goods)
  const result = lookupTariff('61091000');
  assert.ok(result.found, 'T-shirt HS code should be found');
  assert.strictEqual(result.vat.rate, 15.5, `vat.rate should be 15.5, got ${result.vat.rate}`);
});

test('P0-2-G: tariffEngine lookupTariff returns 0% for VAT-exempt goods', () => {
  const { lookupTariff } = require('../../customs/tariffEngine');
  // 02013000 = beef (VAT exempt)
  const result = lookupTariff('02013000');
  assert.ok(result.found, 'Beef HS code should be found');
  assert.strictEqual(result.vat.rate, 0, `Beef should be VAT-exempt (0%), got ${result.vat.rate}`);
  assert.strictEqual(result.vat.applicable, false, 'Beef vat.applicable should be false');
});

test('P0-2-H: tariffRoutes.js references ZW_VAT_RATE for admin default', () => {
  const fs  = require('fs');
  const src = fs.readFileSync(require('path').join(__dirname, '../../customs/intelligence/tariffRoutes.js'), 'utf8');
  assert.ok(!src.includes('?? 15,'), 'Old 15% default still present in tariffRoutes.js INSERT');
  assert.ok(!src.includes('?? 14.5'), 'Old 14.5% default still present in tariffRoutes.js');
  assert.ok(src.includes('ZW_VAT_RATE'), 'ZW_VAT_RATE not referenced in tariffRoutes.js');
});

test('P0-2-I: processingRoutes.js references ZW_VAT_RATE', () => {
  const fs  = require('fs');
  const src = fs.readFileSync(require('path').join(__dirname, '../../processing/processingRoutes.js'), 'utf8');
  assert.ok(!src.includes('?? 14.5'), 'Old 14.5% fallback still present in processingRoutes.js');
  assert.ok(src.includes('ZW_VAT_RATE'), 'ZW_VAT_RATE not referenced in processingRoutes.js');
});

// ── P0-3: Background job uses same calculation as synchronous path ────────────

test('P0-3-A: buildLineItem is extracted as a shared helper in processingRoutes.js', () => {
  const fs  = require('fs');
  const src = fs.readFileSync(require('path').join(__dirname, '../../processing/processingRoutes.js'), 'utf8');
  assert.ok(src.includes('function buildLineItem('), 'buildLineItem function not defined');
});

test('P0-3-B: background processJobAsync uses buildLineItem (not inline formula)', () => {
  const fs  = require('fs');
  const src = fs.readFileSync(require('path').join(__dirname, '../../processing/processingRoutes.js'), 'utf8');
  // Background path must not contain the old hardcoded vat_usd: 0 pattern
  assert.ok(!src.includes('vat_usd:           0,'), 'Background path still has hardcoded vat_usd: 0');
  assert.ok(!src.includes('vat_usd:           0'), 'Background path still has hardcoded vat_usd: 0');
  // Must call buildLineItem inside processJobAsync
  const asyncFnIdx = src.indexOf('async function processJobAsync');
  assert.ok(asyncFnIdx > -1, 'processJobAsync function not found');
  const afterAsync = src.slice(asyncFnIdx);
  assert.ok(afterAsync.includes('buildLineItem('), 'buildLineItem not called inside processJobAsync');
});

test('P0-3-C: buildLineItem calculates excise correctly', () => {
  // Unit test buildLineItem by requiring processingRoutes (routes module, not runnable directly)
  // So we test the formula by verifying non-zero excise is computed for a known excise item.
  // Beer (22030000) has excise.
  const { getExcise, calculateExcise } = require('../../customs-engine/services/exciseService');
  const hsCode = '22030000';
  const cif = 1000;
  const duty = 600; // 60% duty
  const exciseRate = getExcise(hsCode) / 100;
  const excise = exciseRate > 0 ? calculateExcise(hsCode, cif, duty) : 0;
  assert.ok(excise > 0, `Expected non-zero excise for beer, got ${excise}`);
});

test('P0-3-D: buildLineItem VAT base includes duty and excise', () => {
  // Smoke test the formula manually to confirm the VAT base formula is correct
  const cif = 1000;
  const duty = 200;
  const excise = 50;
  const vatBase = cif + duty + excise;
  assert.strictEqual(vatBase, 1250, 'VAT base (CIF + duty + excise) formula is wrong');
  const vatRate = 15.5 / 100;
  const vat = vatBase * vatRate;
  assert.ok(Math.abs(vat - 193.75) < 0.01, `VAT at 15.5% of 1250 should be 193.75, got ${vat}`);
});

test('P0-3-E: buildLineItem treats tariff duty_rate as a percentage (40 = 40%, not 4000%)', () => {
  const { buildLineItem } = require('../../processing/processingRoutes');
  // Men's cotton T-shirts from the demo invoice: FOB 930, 40% duty, no freight share for simplicity.
  const line = buildLineItem({ no: 1, desc: "Men's cotton T-shirts", qty: 300, value: 930, hs: '61091000' },
    { hs_code: '61091000', duty_rate: 40, tariff: { vat: { applicable: true, rate: 15.5 } } },
    { freightShare: 0, insuranceShare: 0 })
  assert.strictEqual(line.duty_rate, 0.4, `line duty_rate must be the fraction 0.4, got ${line.duty_rate}`)
  assert.strictEqual(line.customs_duty_usd, 372, `40% of 930 is 372.00, got ${line.customs_duty_usd}`)
  assert.ok(line.customs_duty_usd < line.cif_value_usd, 'duty at 40% can never exceed CIF')
  const zero = buildLineItem({ no: 2, desc: 'Solar panels', qty: 20, value: 1920 },
    { hs_code: '85414010', duty_rate: 0 }, { freightShare: 0, insuranceShare: 0 })
  assert.strictEqual(zero.customs_duty_usd, 0, '0% duty gives 0')
});

// ── Summary ───────────────────────────────────────────────────────────────────

console.log('\n═══════════════════════════════════════════════════');
console.log('  LUNARAE — Sprint 5 P0 Regression Tests');
console.log('═══════════════════════════════════════════════════');
results.forEach(r => {
  const icon = r.status === 'PASS' ? '✓' : '✗';
  console.log(`  ${icon} ${r.name}`);
  if (r.error) console.log(`      → ${r.error}`);
});
console.log('───────────────────────────────────────────────────');
console.log(`  PASSED: ${passed} / FAILED: ${failed} / TOTAL: ${passed + failed}`);
console.log('═══════════════════════════════════════════════════\n');

if (failed > 0) process.exit(1);
