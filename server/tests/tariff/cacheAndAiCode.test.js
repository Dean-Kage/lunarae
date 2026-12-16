'use strict';
/**
 * D1/D9: a cache hit must produce the same rates and controls as a cache miss, and
 *        the cache must be scoped per company.
 * D3:    when the AI picks a different code, rates/controls come from the AI's code.
 * Run: node server/tests/tariff/cacheAndAiCode.test.js   (no DB, no network — modules stubbed)
 */
const path = require('path');
const { lookupTariff } = require('../../customs/tariffEngine');

const stub = (rel, exports) => {
  const file = require.resolve(path.join(__dirname, '../..', rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

// In-memory cache with the real module's contract: decision only, company-scoped.
const store = new Map();
const key = (d, c) => `${c ?? 'global'}::${String(d).toLowerCase().trim()}`;
stub('processing/classificationCache.js', {
  getCache: async (d, c) => store.get(key(d, c)) || null,
  setCache: async (d, data, c) => { store.set(key(d, c), { hs_code: data.hs_code, confidence: data.confidence, source: data.source }); },
});

// Rules for a code = the real tariff lookup + per-line CBCA (value >= 1000 triggers, for the test).
const rulesCalls = [];
const lookupRules = async (hs, { fobValue } = {}) => {
  rulesCalls.push(hs);
  return {
    tariff: lookupTariff(hs), licences: { importLicenceRequired: hs.startsWith('2403') },
    cbca: { triggered: (fobValue || 0) >= 1000 }, surtax: { surtaxApplicable: false },
  };
};
let staticCode = '85171300', staticConf = 0.95, aiCode = null;
stub('customs/customsDecisionEngine.js', {
  lookupRules,
  evaluate: async ({ fobValue }) => {
    const r = await lookupRules(staticCode, { fobValue });
    return { classification: { hsCode: staticCode, confidence: staticConf, predictions: [] }, ...r, reviewRequired: false };
  },
});
stub('customs/aiClassifier.js', {
  computeCompositeConfidence: () => 0.92,
  classify_ai: async () => ({ hs_code: aiCode, source: 'ai', ai_confidence: 0.95, composite_confidence: 0.92, reasoning: 'test' }),
});

const { classifyItem } = require('../../processing/hybridClassifier');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const pick = r => JSON.stringify({ hs: r.hs_code, duty: r.duty_rate, vat: r.tariff?.vat, specific: r.tariff?.duty?.specific,
  cbca: r.cbca_required, lic: r.licence_required, src: r.tariff?.duty?.source?.instrument });

(async () => {
  console.log('\nD1 — cache hit equals cache miss');
  const item = { desc: 'Samsung smartphone A15', qty: 10, value: 2000 };
  const miss = await classifyItem(item, { companyId: 7 });
  const hit  = await classifyItem(item, { companyId: 7 });
  check(!miss.fromCache && hit.fromCache, 'second call is served from the cache');
  check(pick(hit) === pick(miss), 'hit has identical duty, VAT, specific duty, controls and source');
  check(hit.tariff && hit.tariff.vat && hit.tariff.vat.rate != null, 'VAT is present on a cache hit');
  check(hit.duty_rate === 25, 'duty 25% on the hit');

  console.log('\nCBCA is evaluated on THIS line, not the line that was cached');
  const small = await classifyItem({ ...item, value: 200 }, { companyId: 7 });
  check(small.fromCache && small.cbca_required === false && miss.cbca_required === true, 'cached code, cheaper line → CBCA not triggered');

  console.log('\nD9 — cache is per company');
  const other = await classifyItem(item, { companyId: 8 });
  check(!other.fromCache, 'company 8 does not get company 7\'s cached decision');

  console.log('\nD3 — AI-chosen code uses its own rates and controls');
  staticCode = '85171300'; staticConf = 0.40; aiCode = '24031110';
  const ai = await classifyItem({ desc: 'pipe tobacco 5kg', qty: 1, value: 500 }, { companyId: 7 });
  const tob = lookupTariff('24031110');
  check(ai.hs_code === '24031110', 'final code is the AI code');
  check(ai.duty_rate === tob.duty.general && ai.duty_rate !== 25, `duty is the AI code's rate (${ai.duty_rate}%), not the static candidate's 25%`);
  check(ai.licence_required === true, 'controls follow the AI code');
  check(ai.tariff.excise.applicable === true, 'excise flag follows the AI code');
  check(/tobacco/i.test(ai.hs_description), 'description follows the AI code');

  console.log('\nAI agrees with static → no extra lookup');
  rulesCalls.length = 0; aiCode = '85171300';
  await classifyItem({ desc: 'another phone model', qty: 1, value: 100 }, { companyId: 9 });
  check(rulesCalls.length === 1, 'one rules lookup when codes match');

  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
