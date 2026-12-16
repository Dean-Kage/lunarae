'use strict';

/**
 * Sprint 5 P4 Regression Tests — Tax & XML Calculation Consistency
 *
 * P4 fixed three divergences from the authoritative buildLineItem formula:
 *  Fix 1  customsEngine.evaluateImport() included surtax in VAT base (wrong)
 *  Fix 2  worksheets apply-review computed excise on CIF only (should be CIF+duty)
 *  Fix 3  asycudaXmlExporter used (CIF+duty)*rbz for <Duty_tax_Base> (missed excise)
 *
 * Authoritative rule (per buildLineItem comment and P0 completion doc):
 *   duty    = CIF × dutyRate
 *   excise  = (CIF + duty) × exciseRate
 *   surtax  = CIF × surtaxRate (tariff line's own rate)
 *   vatBase = CIF + duty + excise ← surtax EXCLUDED (owner decision 2026-12-14, per ZITA 2026
 *             Lesson 2 "VTP = VDP + Customs duty + excise duty"; reverses the 2026-11-21 rule;
 *             see server/customs/vatRule.js). Surtax rates: SI 112/2012 + SI 50A/2025
 *             (server/customs/surtaxEngine.js).
 */

const assert        = require('assert');
const customsEngine = require('../../customs-engine/services/customsEngine');
const tariffService = require('../../customs-engine/services/tariffService');
const exciseService = require('../../customs-engine/services/exciseService');
const surtaxService = require('../../customs-engine/services/surtaxService');
const { generateXml } = require('../../export/asycudaXmlExporter');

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

// ── Helper: extract a single XML element value by tag name ────────────────────
function extractXmlValues(xml, tag) {
  const re  = new RegExp(`<${tag}>([^<]+)</${tag}>`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(xml)) !== null) out.push(parseFloat(m[1]));
  return out;
}

function round2(n) { return parseFloat(n.toFixed(2)); }

// ─────────────────────────────────────────────────────────────────────────────
// TEST 1 — Ordinary non-surtax, non-excisable goods (laptops 84713000)
// Expected: vatBase = CIF + duty; surtax = 0; excise = 0
// ─────────────────────────────────────────────────────────────────────────────
test('P4-1A: Plain goods — evaluateImport vatBase = CIF + duty (no surtax, no excise)', () => {
  const HS  = '84713000';     // laptops — no surtax, no excise
  const CIF = 2000;
  const r   = customsEngine.evaluateImport({ hsCode: HS, cifValue: CIF });

  // Verify components
  assert.strictEqual(r.surtax.amount, 0, 'Laptops should have 0 surtax');
  assert.strictEqual(r.excise.amount, 0, 'Laptops should have 0 excise');

  // VAT base must equal CIF + duty (since excise=0, surtax not included)
  const expectedVatBase = round2(CIF + r.duty.amount);
  assert.strictEqual(r.vat.base, expectedVatBase,
    `vatBase: expected ${expectedVatBase}, got ${r.vat.base}`);
});

test('P4-1B: Plain goods — VAT amount = base × rate', () => {
  const r = customsEngine.evaluateImport({ hsCode: '84713000', cifValue: 2000 });
  const expectedVat = round2(r.vat.base * r.vat.rate_pct / 100);
  assert.strictEqual(r.vat.amount, expectedVat,
    `vatAmount: expected ${expectedVat}, got ${r.vat.amount}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 2 — Surtax goods (frozen whole chicken 02071200 — SI 112/2012 First Schedule 25%)
// Expected: vatBase = CIF + duty (+ excise); surtax is NOT in the VAT base (2026-12-14)
// ─────────────────────────────────────────────────────────────────────────────
test('P4-2A: Surtax goods — evaluateImport vatBase excludes surtax', () => {
  const CIF = 1000;
  const r   = customsEngine.evaluateImport({ hsCode: '02071200', cifValue: CIF });

  assert.ok(r.surtax.amount > 0, 'Frozen chicken should have non-zero surtax');
  assert.strictEqual(r.excise.amount, 0, 'Chicken should have 0 excise');

  const expectedVatBase = round2(CIF + r.duty.amount);
  assert.strictEqual(r.vat.base, expectedVatBase,
    `vatBase: expected CIF+duty=${expectedVatBase} (surtax excluded), got ${r.vat.base}`);
});

test('P4-2B: Surtax goods — surtax still counted in totalTaxes', () => {
  const r = customsEngine.evaluateImport({ hsCode: '02071200', cifValue: 1000 });
  const reconstructed = round2(r.duty.amount + r.surtax.amount + r.excise.amount + r.vat.amount);
  assert.strictEqual(r.totalTaxes, reconstructed,
    `totalTaxes: expected ${reconstructed}, got ${r.totalTaxes}`);
  assert.ok(r.surtax.amount > 0, 'Surtax amount must be positive for chicken');
});

test('P4-2C: Surtax goods — specific values (CIF=1000)', () => {
  // SI 112/2012: 25% surtax on VDP → 250; vatBase = CIF + duty (surtax excluded)
  const r = customsEngine.evaluateImport({ hsCode: '02071200', cifValue: 1000 });
  assert.strictEqual(r.surtax.rate_pct, 25,  `surtax rate: expected 25, got ${r.surtax.rate_pct}`);
  assert.strictEqual(r.surtax.amount, 250,   `surtax: expected 250, got ${r.surtax.amount}`);
  assert.strictEqual(r.surtax.si_reference, 'SI 112 of 2012', `surtax SI: got ${r.surtax.si_reference}`);
  assert.strictEqual(r.excise.amount, 0,     `excise: expected 0, got ${r.excise.amount}`);
  assert.strictEqual(r.vat.base, round2(1000 + r.duty.amount), `vatBase: expected ${round2(1000 + r.duty.amount)}, got ${r.vat.base}`);
});

test('P4-2D: Clothing (61091000) carries no surtax — not in SI 112/2012 or SI 50A/2025', () => {
  const r = customsEngine.evaluateImport({ hsCode: '61091000', cifValue: 1000 });
  assert.strictEqual(r.surtax.amount, 0, `surtax: expected 0, got ${r.surtax.amount}`);
  assert.strictEqual(r.vat.base, 1400, `vatBase: expected 1400, got ${r.vat.base}`);
  assert.strictEqual(r.vat.amount, 217, `vat: expected 217, got ${r.vat.amount}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 3 — Excisable goods (beer 22030000 — excise=40% on CIF+duty)
// Expected: vatBase = CIF + duty + excise
// ─────────────────────────────────────────────────────────────────────────────
test('P4-3A: Excise goods — evaluateImport vatBase includes excise', () => {
  const CIF = 500;
  const r   = customsEngine.evaluateImport({ hsCode: '22030000', cifValue: CIF });

  assert.ok(r.excise.applies, 'Beer excise must apply');
  assert.ok(r.excise.amount > 0, 'Beer excise amount must be positive');

  // VAT base must include excise
  const expectedVatBase = round2(CIF + r.duty.amount + r.excise.amount);
  assert.strictEqual(r.vat.base, expectedVatBase,
    `vatBase: expected CIF+duty+excise=${expectedVatBase}, got ${r.vat.base}`);

  // Verify excise was NOT omitted (vatBase > CIF+duty)
  assert.ok(r.vat.base > round2(CIF + r.duty.amount),
    'vatBase must exceed CIF+duty for excise goods');
});

test('P4-3B: Excise goods — excise base is CIF+duty, not CIF alone', () => {
  const CIF = 500;
  const r   = customsEngine.evaluateImport({ hsCode: '22030000', cifValue: CIF });

  // Derive excise rate from tariffService
  const exciseRate = tariffService.getExciseRate('22030000');
  assert.ok(exciseRate > 0, 'Beer must have non-zero excise rate');

  // Correct excise = (CIF + duty) * rate
  const expectedExcise = round2((CIF + r.duty.amount) * exciseRate / 100);
  // Wrong excise (old bug) = CIF * rate
  const wrongExcise    = round2(CIF * exciseRate / 100);

  assert.strictEqual(r.excise.amount, expectedExcise,
    `excise: expected (CIF+duty)×rate=${expectedExcise}, got ${r.excise.amount}`);
  assert.notStrictEqual(r.excise.amount, wrongExcise,
    `excise must NOT equal CIF×rate=${wrongExcise} (old apply-review bug)`);
});

test('P4-3C: Excise goods — VAT amount = vatBase × vatRate', () => {
  const r = customsEngine.evaluateImport({ hsCode: '22030000', cifValue: 500 });
  const expectedVat = round2(r.vat.base * r.vat.rate_pct / 100);
  assert.strictEqual(r.vat.amount, expectedVat,
    `vatAmount: expected ${expectedVat}, got ${r.vat.amount}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 4 — Combined edge case (surtax + excise goods: cigarettes 24022000)
// Expected: vatBase = CIF + duty + excise (surtax never in the base)
// ─────────────────────────────────────────────────────────────────────────────
test('P4-4A: Combined surtax+excise — vatBase = CIF + duty + excise', () => {
  const CIF = 800;
  const r   = customsEngine.evaluateImport({ hsCode: '24022000', cifValue: CIF });

  const expectedVatBase = round2(CIF + r.duty.amount + r.excise.amount);

  assert.strictEqual(r.vat.base, expectedVatBase,
    `vatBase: expected ${expectedVatBase} (CIF+duty+excise), got ${r.vat.base}`);

  // If excise applies, vatBase must be > CIF+duty
  if (r.excise.applies) {
    assert.ok(r.vat.base > round2(CIF + r.duty.amount),
      'vatBase must include excise for cigarettes');
  }
});

test('P4-4B: Combined surtax+excise — surtax and excise both in totalTaxes', () => {
  const r   = customsEngine.evaluateImport({ hsCode: '24022000', cifValue: 800 });
  const sum = round2(r.duty.amount + r.surtax.amount + r.excise.amount + r.vat.amount);
  assert.strictEqual(r.totalTaxes, sum,
    `totalTaxes: expected ${sum}, got ${r.totalTaxes}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 5 — apply-review formula consistency (via tariffService + exciseService)
// Verifies the inline formula in worksheets.js apply-review block matches
// evaluateImport — both must use (CIF+duty) as excise base.
// ─────────────────────────────────────────────────────────────────────────────
test('P4-5A: apply-review formula — excise base is (CIF+duty)', () => {
  // Simulate the apply-review recalculation block for an excisable HS code
  const HS  = '22030000'; // beer
  const CIF = 300;
  const tariff = tariffService.getFullTariff(HS, 'general');
  assert.ok(tariff, 'Beer tariff must exist');

  const dutyRate = (tariff.duty_rate ?? 20) / 100;
  const excRate  = (tariff.excise_rate ?? 0) / 100;
  const vatRate  = (tariff.vat_rate ?? 15.5) / 100;

  const duty    = round2(CIF * dutyRate);
  // apply-review (fixed) uses (CIF+duty) as excise base
  const excise  = round2((CIF + duty) * excRate);
  const vatBase = round2(CIF + duty + excise);
  const vat     = round2(vatBase * vatRate);

  // Compare with evaluateImport — must agree
  const r = customsEngine.evaluateImport({ hsCode: HS, cifValue: CIF });

  assert.strictEqual(duty,    r.duty.amount,   `duty mismatch: ${duty} vs ${r.duty.amount}`);
  assert.strictEqual(excise,  r.excise.amount, `excise mismatch: ${excise} vs ${r.excise.amount}`);
  assert.strictEqual(vatBase, r.vat.base,      `vatBase mismatch: ${vatBase} vs ${r.vat.base}`);
  assert.strictEqual(vat,     r.vat.amount,    `vat mismatch: ${vat} vs ${r.vat.amount}`);
});

test('P4-5B: apply-review formula — surtax goods (chicken 02071200)', () => {
  const HS  = '02071200'; // frozen chicken — surtax 25% (SI 112/2012), typically duty=40%
  const CIF = 600;
  const tariff = tariffService.getFullTariff(HS, 'general');
  assert.ok(tariff, 'Chicken tariff must exist');

  const dutyRate = (tariff.duty_rate ?? 20) / 100;
  const excRate  = (tariff.excise_rate ?? 0) / 100;
  const surRate  = require('../surtaxEngine').lookupSurtax(HS).surtaxRate / 100;
  const vatRate  = (tariff.vat_rate ?? 15.5) / 100;

  const duty    = round2(CIF * dutyRate);
  const excise  = round2((CIF + duty) * excRate);   // (CIF+duty) base — authoritative rule
  const surtax  = round2(CIF * surRate);             // surtax on CIF at the tariff's rate
  const vatBase = round2(CIF + duty + excise);          // surtax excluded (owner decision 2026-12-14)
  const vat     = round2(vatBase * vatRate);

  const r = customsEngine.evaluateImport({ hsCode: HS, cifValue: CIF });

  assert.strictEqual(duty,    r.duty.amount,   `duty: ${duty} vs ${r.duty.amount}`);
  assert.strictEqual(excise,  r.excise.amount, `excise: ${excise} vs ${r.excise.amount}`);
  assert.strictEqual(vatBase, r.vat.base,      `vatBase: ${vatBase} vs ${r.vat.base}`);
  assert.strictEqual(vat,     r.vat.amount,    `vat: ${vat} vs ${r.vat.amount}`);
  assert.strictEqual(surtax,  r.surtax.amount, `surtax: ${surtax} vs ${r.surtax.amount}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 6 — XML Duty_tax_Base for VAT (code 102) uses stored vat_base_usd
// ─────────────────────────────────────────────────────────────────────────────
function buildMinimalWorksheet(overrides) {
  return {
    importer:        'Test Importer Ltd',
    exporter:        'Test Exporter Co',
    invoice_number:  'INV-001',
    currency:        'USD',
    exchange_rate:   36.5,
    cif_value_usd:   1000,
    invoice_value_usd: 850,
    freight_usd:     80,
    insurance_usd:   20,
    country_of_origin: 'ZA',
    port_of_entry:   'Beitbridge',
    transport_mode:  'road',
    line_items: [{
      description:       'Test Goods',
      hs_code:           '61091000',
      quantity:          10,
      fob_value_usd:     850,
      cif_value_usd:     1000,
      duty_rate:         0.40,
      customs_duty_usd:  400,
      excise_usd:        0,
      vat_base_usd:      1400,    // authoritative stored value
      vat_usd:           217,
      surtax_usd:        300,
      total_duty_usd:    917,
    }],
    ...overrides,
  };
}

test('P4-6A: XML Duty_tax_Base for code 102 = vat_base_usd × rbz', () => {
  const RBZ = 36.5;
  const ws  = buildMinimalWorksheet();
  const xml = generateXml(ws, RBZ);

  // Extract all Duty_tax_Base values — first is duty (101), second is VAT (102)
  const bases = extractXmlValues(xml, 'Duty_tax_Base');
  assert.ok(bases.length >= 2, `Expected ≥2 Duty_tax_Base elements, got ${bases.length}`);

  // VAT base is the second Taxation_line (index 1)
  const vatBaseLine = bases[1];
  const expectedBase = round2(1400 * RBZ); // vat_base_usd × rbz
  assert.strictEqual(vatBaseLine, expectedBase,
    `Duty_tax_Base(102): expected ${expectedBase} (vat_base_usd×rbz), got ${vatBaseLine}`);
});

test('P4-6B: XML Duty_tax_Base must NOT equal (CIF+duty)×rbz when excise exists', () => {
  const RBZ = 36.5;
  // Line item with excise: vat_base_usd = CIF+duty+excise = 1000+400+280 = 1680
  const ws = buildMinimalWorksheet({
    line_items: [{
      description:       'Beer',
      hs_code:           '22030000',
      quantity:          5,
      fob_value_usd:     850,
      cif_value_usd:     1000,
      duty_rate:         0.25,
      customs_duty_usd:  250,
      excise_usd:        500,           // 40% on (1000+250)=1250 → 500
      vat_base_usd:      1750,          // CIF+duty+excise = 1000+250+500
      vat_usd:           271.25,
      surtax_usd:        0,
      total_duty_usd:    1021.25,
    }],
    cif_value_usd: 1000,
  });
  const xml = generateXml(ws, RBZ);
  const bases = extractXmlValues(xml, 'Duty_tax_Base');
  assert.ok(bases.length >= 2, 'Expected ≥2 Duty_tax_Base elements');

  const vatBaseLine   = bases[1];
  const expectedBase  = round2(1750 * RBZ); // must use vat_base_usd (includes excise)
  const wrongBase     = round2((1000 + 250) * RBZ); // old bug: CIF+duty only
  assert.strictEqual(vatBaseLine, expectedBase,
    `Duty_tax_Base(102): must be ${expectedBase} (with excise), got ${vatBaseLine}`);
  assert.notStrictEqual(vatBaseLine, wrongBase,
    `Duty_tax_Base must NOT be ${wrongBase} (excise missing — old bug)`);
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 7 — XML VAT: base × rate ≈ amount (within 0.01 rounding tolerance)
// ─────────────────────────────────────────────────────────────────────────────
test('P4-7A: XML VAT base × rate = VAT amount (plain goods)', () => {
  const RBZ   = 36.5;
  const ws    = buildMinimalWorksheet();
  const xml   = generateXml(ws, RBZ);
  const bases  = extractXmlValues(xml, 'Duty_tax_Base');
  const amts   = extractXmlValues(xml, 'Duty_tax_amount');
  assert.ok(bases.length >= 2 && amts.length >= 2, 'Expected ≥2 taxation lines');

  const vatBase = bases[1];
  const vatAmt  = amts[1];
  const expected = round2(vatBase * 15.5 / 100);

  // Allow 1 unit of rounding on the last decimal
  assert.ok(Math.abs(vatAmt - expected) <= 0.01,
    `VAT base × rate (${expected}) ≠ VAT amount (${vatAmt}) — exceeds rounding tolerance`);
});

test('P4-7B: XML VAT base × rate = VAT amount (excise goods)', () => {
  const RBZ = 36.5;
  const ws  = buildMinimalWorksheet({
    line_items: [{
      description:       'Beer',
      hs_code:           '22030000',
      quantity:          5,
      fob_value_usd:     850,
      cif_value_usd:     1000,
      duty_rate:         0.25,
      customs_duty_usd:  250,
      excise_usd:        500,
      vat_base_usd:      1750,
      vat_usd:           271.25,
      surtax_usd:        0,
      total_duty_usd:    1021.25,
    }],
    cif_value_usd: 1000,
  });
  const xml  = generateXml(ws, RBZ);
  const bases = extractXmlValues(xml, 'Duty_tax_Base');
  const amts  = extractXmlValues(xml, 'Duty_tax_amount');

  const vatBase = bases[1];
  const vatAmt  = amts[1];
  const expected = round2(vatBase * 15.5 / 100);

  assert.ok(Math.abs(vatAmt - expected) <= 0.01,
    `Excise goods: VAT base × rate (${expected}) ≠ VAT amount (${vatAmt})`);
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 8 — Backward compatibility: fallback when vat_base_usd is absent
// ─────────────────────────────────────────────────────────────────────────────
test('P4-8A: XML fallback — missing vat_base_usd falls back to CIF+duty', () => {
  const RBZ = 36.5;
  const ws  = buildMinimalWorksheet({
    line_items: [{
      description:      'Legacy Item',
      hs_code:          '61091000',
      quantity:         5,
      fob_value_usd:    850,
      cif_value_usd:    1000,
      duty_rate:        0.40,
      customs_duty_usd: 400,
      excise_usd:       0,
      // vat_base_usd deliberately omitted
      vat_usd:          217,
      surtax_usd:       300,
      total_duty_usd:   917,
    }],
  });
  const xml  = generateXml(ws, RBZ);
  const bases = extractXmlValues(xml, 'Duty_tax_Base');
  assert.ok(bases.length >= 2, 'Expected ≥2 Duty_tax_Base elements');

  // Fallback should be (CIF+duty)*rbz
  const expectedFallback = round2((1000 + 400) * RBZ);
  assert.strictEqual(bases[1], expectedFallback,
    `Fallback vatBase: expected ${expectedFallback}, got ${bases[1]}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n═══════════════════════════════════════════════════════════');
console.log('  LUNARAE — Sprint 5 P4 Regression Tests');
console.log('  Tax & XML Calculation Consistency');
console.log('═══════════════════════════════════════════════════════════');
results.forEach(r => {
  const icon = r.status === 'PASS' ? '✓' : '✗';
  console.log(`  ${icon} ${r.name}`);
  if (r.error) console.log(`      → ${r.error}`);
});
console.log('───────────────────────────────────────────────────────────');
console.log(`  PASSED: ${passed} / FAILED: ${failed} / TOTAL: ${passed + failed}`);
console.log('═══════════════════════════════════════════════════════════\n');

if (failed > 0) process.exit(1);
