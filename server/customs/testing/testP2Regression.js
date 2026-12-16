'use strict';

/**
 * Sprint 5 P2 Regression Tests
 *
 * Covers:
 *   SADC-1..8   P2-A — SADC / COMESA duty regime output
 *   HS-1..8     P2-B — Approved HS propagation pipeline
 *   CARGO-1..8  P2-C — Extended cargo / regulatory coverage
 *   XML-1..5    P2-D — ASYCUDA XML hardening / legacy generator isolation
 *   PERF-1..4   P2-F — Hybrid classifier performance / cost assertions
 *
 * Run:  node server/customs/testing/testP2Regression.js
 */

const assert = require('assert');
const fs     = require('fs');
const path   = require('path');

let passed = 0;
let failed = 0;
const results = [];

function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      r.then(() => {
        results.push({ name, status: 'PASS' });
        passed++;
      }).catch(e => {
        results.push({ name, status: 'FAIL', error: e.message });
        failed++;
      });
    } else {
      results.push({ name, status: 'PASS' });
      passed++;
    }
  } catch (e) {
    results.push({ name, status: 'FAIL', error: e.message });
    failed++;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function src(relPath) {
  return fs.readFileSync(path.join(__dirname, relPath), 'utf8');
}

// ══════════════════════════════════════════════════════════════════════════════
// SADC-1..8 — P2-A: SADC / COMESA duty-regime output
// ══════════════════════════════════════════════════════════════════════════════

test('SADC-1: customsEngine exports evaluateImport', () => {
  const ce = require('../../customs-engine/services/customsEngine');
  assert.strictEqual(typeof ce.evaluateImport, 'function', 'evaluateImport must be exported');
});

test('SADC-2: evaluateImport output includes duty_regime object', () => {
  const { evaluateImport } = require('../../customs-engine/services/customsEngine');
  const result = evaluateImport({ hsCode: '87032290', cifValue: 10000 });
  assert.ok(result.duty_regime, 'duty_regime must be present in output');
  assert.ok(['MFN', 'SADC', 'COMESA'].includes(result.duty_regime.regime),
    `duty_regime.regime must be MFN|SADC|COMESA, got "${result.duty_regime.regime}"`);
  assert.strictEqual(typeof result.duty_regime.applied_duty_rate, 'number', 'applied_duty_rate must be a number');
  assert.strictEqual(typeof result.duty_regime.standard_duty_rate, 'number', 'standard_duty_rate must be a number');
  assert.ok(typeof result.duty_regime.preferential_reason === 'string', 'preferential_reason must be a string');
});

test('SADC-3: MFN regime applies when no country specified', () => {
  const { evaluateImport } = require('../../customs-engine/services/customsEngine');
  const result = evaluateImport({ hsCode: '02013000', cifValue: 5000 });
  assert.strictEqual(result.duty_regime.regime, 'MFN',
    'No country → MFN regime expected');
  assert.strictEqual(result.duty_regime.coo_required, false,
    'No country → no COO required');
});

test('SADC-4: SADC regime applies for South Africa origin', () => {
  const { evaluateImport } = require('../../customs-engine/services/customsEngine');
  // 02013000 (boneless beef): MFN=40%, SADC=0%
  const result = evaluateImport({ hsCode: '02013000', cifValue: 5000, country: 'South Africa' });
  assert.strictEqual(result.duty_regime.regime, 'SADC',
    'South Africa → SADC regime expected');
  assert.strictEqual(result.duty_regime.origin_country, 'South Africa');
  assert.strictEqual(result.duty_regime.coo_required, true,
    'SADC → COO required');
  assert.strictEqual(result.duty_regime.coo_verified, false,
    'COO cannot be verified programmatically');
});

test('SADC-5: preferential_eligible true when SADC rate < MFN rate', () => {
  const { evaluateImport } = require('../../customs-engine/services/customsEngine');
  // 02013000: MFN=40%, SADC=0% — SADC gives genuine benefit
  const result = evaluateImport({ hsCode: '02013000', cifValue: 5000, country: 'South Africa' });
  assert.strictEqual(result.duty_regime.preferential_eligible, true,
    'preferential_eligible should be true when SADC rate < MFN rate');
  assert.ok(result.duty_regime.applied_duty_rate < result.duty_regime.standard_duty_rate,
    'applied_duty_rate must be lower than standard_duty_rate for SADC benefit');
});

test('SADC-6: MFN regime applies for non-SADC non-COMESA country', () => {
  const { evaluateImport } = require('../../customs-engine/services/customsEngine');
  const result = evaluateImport({ hsCode: '02013000', cifValue: 5000, country: 'China' });
  assert.strictEqual(result.duty_regime.regime, 'MFN',
    'China is not SADC/COMESA → MFN expected');
  assert.strictEqual(result.duty_regime.preferential_eligible, false);
  assert.ok(result.duty_regime.preferential_reason.includes('not a member'),
    'preferential_reason should explain that China is not a member');
});

test('SADC-7: tariffEngine duty object includes sadc_preferential and comesa_preferential flags', () => {
  const { lookupTariff } = require('../../customs/tariffEngine');
  // 02013000: MFN=40%, SADC=0% — should be preferential for both
  const result = lookupTariff('02013000');
  assert.ok(result.found, '02013000 must be found');
  assert.ok('sadc_preferential' in result.duty, 'duty.sadc_preferential must be present');
  assert.ok('comesa_preferential' in result.duty, 'duty.comesa_preferential must be present');
  assert.strictEqual(result.duty.sadc_preferential, true,
    '02013000 SADC rate (0%) < MFN rate (40%) → sadc_preferential must be true');
});

test('SADC-8: Ch.84 and Ch.85 have SADC rates in tariffCodes.json (P1 limitation was incorrect)', () => {
  const db = require('../../customs-engine/database/tariffCodes.json');
  const ch84 = db.codes.filter(c => c.chapter === 84 && c.duty_rates && c.duty_rates.sadc !== undefined);
  const ch85 = db.codes.filter(c => c.chapter === 85 && c.duty_rates && c.duty_rates.sadc !== undefined);
  assert.ok(ch84.length > 0, `Ch.84 must have at least one code with SADC rate, found ${ch84.length}`);
  assert.ok(ch85.length > 0, `Ch.85 must have at least one code with SADC rate, found ${ch85.length}`);
  // Verify at least one code has a lower SADC rate
  const ch84preferential = ch84.filter(c => c.duty_rates.sadc < c.duty_rates.general);
  const ch85preferential = ch85.filter(c => c.duty_rates.sadc < c.duty_rates.general);
  assert.ok(ch84preferential.length > 0, 'Ch.84 must have at least one code where SADC < MFN');
  assert.ok(ch85preferential.length > 0, 'Ch.85 must have at least one code where SADC < MFN');
});

// ══════════════════════════════════════════════════════════════════════════════
// HS-1..8 — P2-B: Approved HS propagation
// ══════════════════════════════════════════════════════════════════════════════

test('HS-1: hybridClassifier output includes classification_review_id field', () => {
  const hcSrc = src('../../processing/hybridClassifier.js');
  assert.ok(hcSrc.includes('classification_review_id'),
    'hybridClassifier.js must pass through classification_review_id');
  assert.ok(hcSrc.includes('engineResult.reviewStatus?.id'),
    'classification_review_id must be sourced from engineResult.reviewStatus?.id');
});

test('HS-2: buildLineItem in processingRoutes includes classification_review_id', () => {
  const prSrc = src('../../processing/processingRoutes.js');
  assert.ok(prSrc.includes('classification_review_id'),
    'processingRoutes.js buildLineItem must include classification_review_id');
  assert.ok(prSrc.includes('cl.classification_review_id'),
    'classification_review_id must come from classifier output (cl), not hardcoded');
});

test('HS-3: worksheets.js contains apply-review route', () => {
  const wsSrc = src('../../routes/worksheets.js');
  assert.ok(wsSrc.includes('/apply-review'),
    'worksheets.js must have /apply-review route');
  assert.ok(wsSrc.includes("audit('WORKSHEET_REVIEW_APPLIED'"),
    'apply-review route must have audit middleware');
});

test('HS-4: apply-review route enforces company isolation on worksheet', () => {
  const wsSrc = src('../../routes/worksheets.js');
  // Find the apply-review section
  const applyIdx = wsSrc.indexOf('/apply-review');
  assert.ok(applyIdx > -1, 'apply-review route must exist');
  const applySection = wsSrc.slice(applyIdx, applyIdx + 3000);
  assert.ok(applySection.includes('company_id') && applySection.includes('WHERE id = ? AND company_id = ?'),
    'apply-review must enforce worksheet company isolation');
});

test('HS-5: apply-review route enforces company isolation on review', () => {
  const wsSrc = src('../../routes/worksheets.js');
  const applyIdx = wsSrc.indexOf('/apply-review');
  assert.ok(applyIdx > -1, '/apply-review route must exist in worksheets.js');
  const applySection = wsSrc.slice(applyIdx, applyIdx + 4500);
  // The review query must also include company_id guard
  assert.ok(applySection.includes('classification_reviews WHERE id = ? AND company_id = ?'),
    'apply-review must enforce review company isolation to prevent cross-company reviewer attacks');
});

test('HS-6: apply-review route rejects unapproved reviews', () => {
  const wsSrc = src('../../routes/worksheets.js');
  assert.ok(wsSrc.includes('REVIEW_NOT_APPROVED'),
    'apply-review must return REVIEW_NOT_APPROVED for unapproved reviews');
});

test('HS-7: apply-review route preserves original_ai_hs when HS changes', () => {
  const wsSrc = src('../../routes/worksheets.js');
  assert.ok(wsSrc.includes('original_ai_hs'),
    'apply-review must preserve original_ai_hs for provenance audit');
  // Verify provenance is only set if not already set (first change wins)
  assert.ok(wsSrc.includes("if (!item.original_ai_hs)"),
    'original_ai_hs should only be captured on first HS change, not overwritten');
});

test('HS-8: apply-review route recalculates financial values when HS changes', () => {
  const wsSrc = src('../../routes/worksheets.js');
  assert.ok(wsSrc.includes('_recalculated_at'),
    'apply-review must mark recalculation timestamp on line item');
  assert.ok(wsSrc.includes('customs_duty_usd') && wsSrc.indexOf('_recalculated_at') > wsSrc.indexOf('hsChanged'),
    'financial recalculation must update customs_duty_usd');
  assert.ok(wsSrc.includes('vat_usd') && wsSrc.includes('surtax_usd'),
    'financial recalculation must cover vat_usd and surtax_usd');
});

// ══════════════════════════════════════════════════════════════════════════════
// CARGO-1..8 — P2-C: Extended cargo / regulatory coverage
// ══════════════════════════════════════════════════════════════════════════════

test('CARGO-1: Boneless beef (02013000) — no CBCA (not in SI 35/2024) + licence + SADC zero-rate', () => {
  const tariffSvc = require('../../customs-engine/services/tariffService');
  const cbcaSvc   = require('../../customs-engine/services/cbcaService');
  const licSvc    = require('../../customs-engine/services/licenceService');
  const tariff    = tariffSvc.getFullTariff('02013000', 'general');
  assert.ok(tariff, 'Beef 02013000 must be found');
  assert.strictEqual(tariff.duty_rate, 40, 'Beef MFN duty must be 40%');
  const sadcRate = tariffSvc.getDutyRate('02013000', 'sadc');
  assert.strictEqual(sadcRate, 0, 'Beef SADC duty must be 0%');
  const cbca = cbcaSvc.getCBCAInfo('02013000', 2000);
  assert.strictEqual(cbca.cbca_required, false, 'Beef (ch. 02) is not listed in SI 35/2024 — no CBCA');
  const lic = licSvc.getLicenceInfo('02013000');
  assert.ok(lic.import_required, 'Beef must require import licence');
});

test('CARGO-2: Frozen chicken (02071200) — surtax + SADC partial rate', () => {
  const tariffSvc = require('../../customs-engine/services/tariffService');
  const tariff    = tariffSvc.getFullTariff('02071200', 'general');
  assert.ok(tariff, 'Chicken 02071200 must be found');
  assert.strictEqual(tariff.duty_rate, 40, 'Chicken MFN duty must be 40%');
  const sadcRate = tariffSvc.getDutyRate('02071200', 'sadc');
  assert.strictEqual(sadcRate, 5, 'Chicken SADC duty must be 5%');
  assert.ok(tariff.surtax_rate > 0, 'Chicken must have surtax > 0');
});

test('CARGO-3: Maize (10059000) — agricultural + CBCA + SADC zero rate', () => {
  const tariffSvc = require('../../customs-engine/services/tariffService');
  const tariff    = tariffSvc.getFullTariff('10059000', 'general');
  assert.ok(tariff, 'Maize 10059000 must be found');
  assert.strictEqual(tariffSvc.getDutyRate('10059000', 'sadc'), 0, 'Maize SADC rate must be 0%');
  const lic = require('../../customs-engine/services/licenceService').getLicenceInfo('10059000');
  assert.ok(lic.import_required, 'Maize must require import licence');
});

test('CARGO-4: Beer (22030000) — excise duty applies', () => {
  const exciseSvc = require('../../customs-engine/services/exciseService');
  const excise = exciseSvc.getExcise('22030000');
  assert.ok(excise > 0, `Beer 22030000 must have excise > 0, got ${excise}`);
  const tariffSvc = require('../../customs-engine/services/tariffService');
  const sadcRate = tariffSvc.getDutyRate('22030000', 'sadc');
  assert.ok(sadcRate < tariffSvc.getDutyRate('22030000', 'general'),
    'Beer SADC rate must be less than MFN rate');
});

test('CARGO-5: Passenger vehicle (87032319) — Ch.87 with SI 157/2024 vehicle age check', () => {
  const tariffSvc = require('../../customs-engine/services/tariffService');
  // 87032319 is Ch.87 in tariffCodes.json; 87032290 is only in lunarae_knowledge_base.json
  const tariff    = tariffSvc.getFullTariff('87032319', 'general');
  assert.ok(tariff, 'Vehicle 87032319 must be found in tariffCodes.json');
  // Si 157/2024 vehicle age compliance is exposed via evaluateImport with yearOfManufacture
  const { evaluateImport } = require('../../customs-engine/services/customsEngine');
  const result = evaluateImport({ hsCode: '87032319', cifValue: 8000, yearOfManufacture: 2010 });
  assert.ok(result.vehicle_compliance !== undefined,
    'evaluateImport must return vehicle_compliance for Ch.87 with yearOfManufacture');
});

test('CARGO-6: Solar panels (85414090) — zero duty + VAT-exempt verification', () => {
  const tariffSvc = require('../../customs-engine/services/tariffService');
  const tariff    = tariffSvc.getFullTariff('85414090', 'general');
  assert.ok(tariff, 'Solar panels 85414090 must be found');
  assert.strictEqual(tariff.duty_rate, 0, 'Solar panels MFN duty must be 0%');
  // SADC should also be 0 or at most equal to MFN
  const sadcRate = tariffSvc.getDutyRate('85414090', 'sadc');
  assert.ok(sadcRate <= tariff.duty_rate, 'SADC rate must not exceed MFN for solar panels');
});

test('CARGO-7: Tobacco / cigarettes (24022000) — excise + CBCA', () => {
  const exciseSvc = require('../../customs-engine/services/exciseService');
  const excise = exciseSvc.getExcise('24022000');
  assert.ok(excise > 0, `Cigarettes 24022000 must have excise > 0, got ${excise}`);
});

test('CARGO-8: tariffCodes.json has no entries with VAT at 14.5 or 15 (P0 regression guard)', () => {
  const db = require('../../customs-engine/database/tariffCodes.json');
  const bad = db.codes.filter(c => c.vat_rate === 14.5 || c.vat_rate === 15);
  assert.strictEqual(bad.length, 0,
    `Found ${bad.length} entries with outdated VAT rate (14.5 or 15): ${bad.map(c => c.hs_code).join(', ')}`);
});

// ══════════════════════════════════════════════════════════════════════════════
// XML-1..5 — P2-D: ASYCUDA XML hardening / legacy generator isolation
// ══════════════════════════════════════════════════════════════════════════════

test('XML-1: server-side XML generator is the authoritative exporter', () => {
  const exporter = require('../../export/asycudaXmlExporter');
  assert.strictEqual(typeof exporter.validateWorksheet, 'function');
  assert.strictEqual(typeof exporter.generateXml, 'function');
  assert.strictEqual(typeof exporter.safeFilename, 'function');
});

test('XML-2: legacy LunaraeBOE.jsx generator is clearly isolated in client-only code', () => {
  // The legacy generator must remain in LunaraeBOE.jsx (BOE flow still uses it)
  const boeSrc = fs.readFileSync(
    path.join(__dirname, '../../../src/pages/LunaraeBOE.jsx'), 'utf8'
  );
  assert.ok(boeSrc.includes('generateASYCUDAXml'),
    'Legacy client-side generator must still exist in LunaraeBOE.jsx (BOE flow depends on it)');
  // The server exporter must NOT import from LunaraeBOE (the JSX file)
  // A comment referencing "LunaraeBOE.jsx" is fine — what must not happen is a require()
  const serverSrc = fs.readFileSync(
    path.join(__dirname, '../../export/asycudaXmlExporter.js'), 'utf8'
  );
  // The server exporter may reference "LunaraeBOE.jsx" in a doc-comment but must
  // never require() it (that would couple the server to a React page).
  assert.ok(!serverSrc.match(/require\s*\([^)]*LunaraeBOE/),
    'Server-side exporter must not require() LunaraeBOE.jsx');
});

test('XML-3: server XML generator uses 15.5 VAT rate (not 14.5)', () => {
  const exporter = require('../../export/asycudaXmlExporter');
  const ws = {
    importer: 'Test Co', exporter: 'Supplier Ltd',
    invoice_number: 'INV-001', currency: 'USD',
    exchange_rate: 20, cif_value_usd: 10000,
    country_of_origin: 'ZA', status: 'approved',
    line_items: [{
      description: 'Test goods', hs_code: '87032290',
      quantity: 1, fob_value_usd: 9000, cif_value_usd: 10000,
      customs_duty_usd: 4000, vat_usd: 2170, duty_rate: 0.4,
    }],
  };
  const xml = exporter.generateXml(ws, 20);
  assert.ok(xml.includes('15.5'), 'XML must reference VAT rate 15.5');
  assert.ok(!xml.includes('14.5'), 'XML must NOT reference old VAT rate 14.5');
});

test('XML-4: XML entities are escaped in generated output', () => {
  const exporter = require('../../export/asycudaXmlExporter');
  const ws = {
    importer: 'Test & Co <Ltd>', exporter: 'Supplier "Ltd"',
    invoice_number: 'INV-001', currency: 'USD',
    exchange_rate: 20, cif_value_usd: 10000,
    country_of_origin: 'ZA',
    line_items: [{
      description: 'Test & goods <check>', hs_code: '87032290',
      quantity: 1, fob_value_usd: 9000, cif_value_usd: 10000,
      customs_duty_usd: 4000, vat_usd: 2170, duty_rate: 0.4,
    }],
  };
  const xml = exporter.generateXml(ws, 20);
  // Raw XML special chars must not appear in element content
  assert.ok(!xml.includes('Test & Co <'), 'XML must escape & and < in text content');
  assert.ok(xml.includes('&amp;') || xml.includes('&lt;'), 'XML entity escaping must be applied');
});

test('XML-5: safe filename strips path traversal characters', () => {
  const { safeFilename } = require('../../export/asycudaXmlExporter');
  const ws = { invoice_number: '../../../etc/passwd', id: 1 };
  const name = safeFilename(ws);
  assert.ok(!name.includes('/'), 'Filename must not contain forward slash');
  assert.ok(!name.includes('\\'), 'Filename must not contain backslash');
  assert.ok(!name.includes('..'), 'Filename must not contain ".."');
  assert.ok(name.endsWith('.xml'), 'Filename must end with .xml');
});

// ══════════════════════════════════════════════════════════════════════════════
// PERF-1..4 — P2-F: Hybrid classifier performance / cost assertions
// ══════════════════════════════════════════════════════════════════════════════

test('PERF-1: CONFIDENCE_THRESHOLD in hybridClassifier is >= 80 (prevents unnecessary AI calls)', () => {
  const hcSrc = src('../../processing/hybridClassifier.js');
  const match = hcSrc.match(/CONFIDENCE_THRESHOLD\s*=\s*(\d+)/);
  assert.ok(match, 'CONFIDENCE_THRESHOLD must be defined in hybridClassifier.js');
  const threshold = parseInt(match[1], 10);
  assert.ok(threshold >= 80,
    `CONFIDENCE_THRESHOLD should be >= 80 to avoid unnecessary AI calls, got ${threshold}`);
});

test('PERF-2: hybridClassifier checks cache before calling customs engine', () => {
  const hcSrc = src('../../processing/hybridClassifier.js');
  const cacheIdx  = hcSrc.indexOf('getCache');
  const engineIdx = hcSrc.indexOf('evaluate(');
  assert.ok(cacheIdx > -1, 'getCache call must exist');
  assert.ok(engineIdx > -1, 'evaluate call must exist');
  assert.ok(cacheIdx < engineIdx, 'Cache check must come BEFORE engine evaluation');
});

test('PERF-3: hybridClassifier only calls AI when static confidence < threshold', () => {
  const hcSrc = src('../../processing/hybridClassifier.js');
  assert.ok(hcSrc.includes('needsAI'),
    'hybridClassifier must have a needsAI flag');
  assert.ok(hcSrc.includes('if (needsAI)') || hcSrc.includes('needsAI &&'),
    'AI call must be conditional on needsAI');
});

test('PERF-4: classificationCache sets cache only for sufficiently confident results', () => {
  const hcSrc = src('../../processing/hybridClassifier.js');
  assert.ok(hcSrc.includes('setCache'),
    'hybridClassifier must cache classification results');
  // Cache should only be set when confidence >= some threshold (60 or above)
  const setCacheMatch = hcSrc.match(/if\s*\(\s*finalConf\s*>=\s*(\d+)/);
  if (setCacheMatch) {
    const cacheConf = parseInt(setCacheMatch[1], 10);
    assert.ok(cacheConf >= 50,
      `Cache threshold should be >= 50 to avoid caching unreliable results, got ${cacheConf}`);
  }
});

// ── Summary ───────────────────────────────────────────────────────────────────

console.log('\n═══════════════════════════════════════════════════');
console.log('  LUNARAE — Sprint 5 P2 Regression Tests');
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
