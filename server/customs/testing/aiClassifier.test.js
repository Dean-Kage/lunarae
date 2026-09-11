'use strict';

/**
 * aiClassifier.test.js — Sprint 3 AI Classification Test Harness
 *
 * Runs two test suites:
 *
 * Suite A: 7 canonical test cases (known / ambiguous goods).
 *   - Logs hs_code, hs_description, confidence, ai_confidence,
 *     composite_confidence, source, reasoning (first 100 chars), alternatives count.
 *
 * Suite B: Accuracy benchmark against the 17-item BOE dataset.
 *   - Compares hybrid classifier top-1 accuracy vs. the 41.2% static baseline.
 *   - Reports top-1, top-3, chapter accuracy, and confidence distribution.
 *
 * Usage:
 *   node server/customs/testing/aiClassifier.test.js
 *
 * Requires OPENROUTER_API_KEY to be set in the environment.
 * If the key is absent, AI calls fall back to static_fallback — tests still run.
 *
 * Security: OPENROUTER_API_KEY is never logged by this file or by aiClassifier.js.
 */

const path = require('path');

// ── Resolve module paths relative to repo root ───────────────────────────────
const REPO_ROOT = path.resolve(__dirname, '../../..');

// Patch require to resolve from repo root context when needed
const { classify_ai, computeCompositeConfidence } = require(path.join(REPO_ROOT, 'server/customs/aiClassifier'));
const { classifyItem } = require(path.join(REPO_ROOT, 'server/processing/hybridClassifier'));

// ── Suite A: 7 canonical test cases ─────────────────────────────────────────

const SUITE_A = [
  {
    id:          'plastic-comb',
    description: 'Plastic hair comb, injection moulded, for personal grooming',
    expected_hs: '96032100',
    note:        'Clear unambiguous item — should hit static with high confidence',
  },
  {
    id:          'hair-straightener',
    description: 'Electric hair straightener, ceramic plates, 230V, professional salon use',
    expected_hs: '85166000',
    note:        'Electrical appliance — should classify to personal care appliances',
  },
  {
    id:          'toyota-brake-pad',
    description: 'Toyota Hilux front brake pad set, ceramic compound, OEM part number 04465-0K260',
    expected_hs: '87083000',
    note:        'Auto part with OEM number — AI should handle the specificity',
  },
  {
    id:          'industrial-motor',
    description: 'Three-phase induction motor, 22kW, 380V, 50Hz, IP55, foot-mounted',
    expected_hs: '85012000',
    note:        'Electrical motor — confidence should be high with technical spec',
  },
  {
    id:          'maize-seed',
    description: 'Hybrid maize seed, certified, SC403 variety, for planting purposes',
    expected_hs: '10059000',
    note:        'Agricultural input — licence required (GMB). Excise chapter.',
  },
  {
    id:          'machine-part-ambiguous',
    description: 'Machine part, stainless steel',
    expected_hs: null,
    note:        'Deliberately ambiguous — expect low confidence and missing_information populated',
  },
  {
    id:          'widget-very-ambiguous',
    description: 'Widget',
    expected_hs: null,
    note:        'Very ambiguous — AI should signal low confidence and request more information',
  },
];

// ── Suite B: 17-item BOE dataset (ground-truth from accuracy-report.json) ───

const SUITE_B = [
  // BOE-2024-001
  { description: 'Portable automatic data processing machines, laptops, weight not exceeding 10 kg', actual_hs: '84713000' },
  { description: 'Monitors, LCD flat panel display units for use with ADP machines',                  actual_hs: '85285200' },
  { description: 'Photovoltaic cells and solar modules, for electricity generation',                  actual_hs: '85414090' },
  { description: 'T-shirts, singlets and other vests of cotton, knitted or crocheted',               actual_hs: '61091000' },
  { description: 'Plain woven fabrics of cotton, 85% or more cotton by weight, not mercerised',      actual_hs: '52081200' },

  // BOE-2024-002
  { description: 'Footwear with outer soles of rubber or plastics, uppers of leather, for men',      actual_hs: '64039110' },
  { description: 'Used or second-hand clothing of other textile materials, sorted',                   actual_hs: '63092000' },
  { description: 'Frozen whole chickens, not cut up, of domestic fowl',                               actual_hs: '20712000' },
  { description: 'Passenger motor vehicles, spark-ignition internal combustion engines, 1600-2000cc', actual_hs: '87032319' },
  { description: 'Medicaments, mixed or unmixed, for therapeutic use, packaged for retail',           actual_hs: '30049000' },

  // BOE-2024-003
  { description: 'Diesel fuel (gas oil), automotive, sulphur content not exceeding 50 ppm',          actual_hs: '27101941' },
  { description: 'Beer made from malt, in bottles or cans, alcoholic content 4-6%',                  actual_hs: '22030000' },
  { description: 'Maize grain, non-hybrid, for human consumption',                                   actual_hs: '10059000' },
  { description: 'Fertilisers, urea, solid form, nitrogen content over 45%',                         actual_hs: '31021000' },
  { description: 'Woven suits of man-made fibres, for men, containing over 50% polyester',           actual_hs: '62031200' },
  { description: 'Cameras, digital, video camera recorders, image sensors, not broadcast quality',   actual_hs: '85252010' },
  { description: 'Footwear for outdoor sports, basketball, field athletics',                         actual_hs: '64041900' },
];

// ── Formatting helpers ────────────────────────────────────────────────────────

function bar(char, len) {
  return char.repeat(len);
}

function pct(n) {
  return (Number(n || 0) * 100).toFixed(1) + '%';
}

function pad(str, len) {
  return String(str || '').padEnd(len).slice(0, len);
}

function printHeader(title) {
  const line = bar('─', 70);
  console.log('\n' + line);
  console.log('  ' + title);
  console.log(line);
}

// ── Suite A runner ────────────────────────────────────────────────────────────

async function runSuiteA() {
  printHeader('SUITE A — 7 Canonical Classification Cases');
  console.log('');

  let passed = 0;

  for (const tc of SUITE_A) {
    console.log(`[${tc.id}]  ${tc.note}`);
    console.log(`  Input: "${tc.description}"`);

    let result;
    try {
      result = await classifyItem({
        desc:    tc.description,
        hs:      null,
        qty:     1,
        value:   100,
        country: 'CN',
      });
    } catch (e) {
      console.log(`  ERROR: ${e.message}\n`);
      continue;
    }

    const aiConf       = result.ai_confidence       != null ? (result.ai_confidence * 100).toFixed(1)       : 'N/A';
    const compConf     = result.composite_confidence != null ? (result.composite_confidence * 100).toFixed(1) : 'N/A';
    const confDisp     = Number(result.confidence    || 0).toFixed(1);
    const reasoning    = (result.ai_reasoning || '(no AI reasoning)').slice(0, 100);
    const altCount     = Array.isArray(result.alternatives) ? result.alternatives.length : 0;

    console.log(`  HS code:             ${result.hs_code}`);
    console.log(`  HS description:      ${(result.hs_description || '—').slice(0, 80)}`);
    console.log(`  Confidence:          ${confDisp}%`);
    console.log(`  AI confidence:       ${aiConf}%`);
    console.log(`  Composite conf:      ${compConf}%`);
    console.log(`  Source:              ${result.source || '—'}`);
    console.log(`  Reasoning (100):     ${reasoning}`);
    console.log(`  Alternatives:        ${altCount}`);

    if (tc.expected_hs) {
      const match = (result.hs_code || '').replace(/\D/g,'') === tc.expected_hs.replace(/\D/g,'');
      console.log(`  Expected HS:         ${tc.expected_hs}  ${match ? '✓ PASS' : '✗ MISMATCH'}`);
      if (match) passed++;
    } else {
      // Ambiguous case — check that AI signals uncertainty appropriately
      const confNum = Number(result.confidence || 0);
      const signalsUncertainty = confNum < 50 || altCount >= 2;
      console.log(`  Ambiguous case:      confidence=${confDisp}% alt=${altCount}  ${signalsUncertainty ? '✓ signals uncertainty' : '⚠ unexpectedly confident'}`);
    }

    console.log('');
  }

  const definiteItems = SUITE_A.filter(t => t.expected_hs).length;
  console.log(`Suite A result: ${passed}/${definiteItems} expected HS codes matched.`);
}

// ── Suite B runner ────────────────────────────────────────────────────────────

async function runSuiteB() {
  printHeader('SUITE B — 17-Item BOE Accuracy Benchmark vs. 41.2% Static Baseline');
  console.log('');
  console.log('  Running hybrid classifier on all 17 items (may take up to 5 min due to AI calls)...\n');

  const BASELINE_TOP1 = 41.2;

  const results = [];

  for (let i = 0; i < SUITE_B.length; i++) {
    const item    = SUITE_B[i];
    const display = item.description.slice(0, 60).padEnd(60);
    process.stdout.write(`  [${String(i+1).padStart(2,'0')}] ${display} … `);

    let r;
    try {
      r = await classifyItem({
        desc:    item.description,
        hs:      null,
        qty:     1,
        value:   500,
        country: 'CN',
      });
    } catch (e) {
      console.log(`ERROR: ${e.message}`);
      results.push({ ...item, error: e.message });
      continue;
    }

    const predictedHs = (r.hs_code || '').replace(/\D/g, '');
    const actualHs    = (item.actual_hs || '').replace(/\D/g, '');
    const top1Match   = predictedHs === actualHs;
    const chapMatch   = predictedHs.slice(0,2) === actualHs.slice(0,2);
    const conf        = Number(r.confidence || 0);

    console.log(`${top1Match ? '✓' : '✗'} predicted=${predictedHs} actual=${actualHs} conf=${conf.toFixed(1)}% src=${r.source||'?'}`);

    results.push({
      description: item.description,
      actual_hs:   actualHs,
      predicted_hs: predictedHs,
      confidence:  conf,
      top1:        top1Match,
      chapter:     chapMatch,
      source:      r.source || '?',
      ai_confidence: r.ai_confidence,
      composite_confidence: r.composite_confidence,
    });
  }

  // ── Metrics ──────────────────────────────────────────────────────────────────
  const valid    = results.filter(r => !r.error);
  const top1Ct   = valid.filter(r => r.top1).length;
  const chapCt   = valid.filter(r => r.chapter).length;
  const top1Pct  = valid.length ? (top1Ct / valid.length * 100).toFixed(1) : '0.0';
  const chapPct  = valid.length ? (chapCt / valid.length * 100).toFixed(1) : '0.0';

  const confs    = valid.map(r => r.confidence);
  const meanConf = confs.length ? (confs.reduce((a,b) => a+b, 0) / confs.length).toFixed(1) : '—';
  const minConf  = confs.length ? Math.min(...confs).toFixed(1) : '—';
  const maxConf  = confs.length ? Math.max(...confs).toFixed(1) : '—';

  const aiSourceCt     = valid.filter(r => r.source === 'ai').length;
  const staticSourceCt = valid.filter(r => r.source !== 'ai').length;

  printHeader('SUITE B — Results');
  console.log('');
  console.log(`  Items evaluated:     ${valid.length} / ${SUITE_B.length}`);
  console.log('');
  console.log(`  Top-1 accuracy:      ${top1Pct}%  (${top1Ct}/${valid.length})`);
  console.log(`  Static baseline:     ${BASELINE_TOP1}%  (7/17)`);
  const delta = (parseFloat(top1Pct) - BASELINE_TOP1).toFixed(1);
  const deltaSign = delta >= 0 ? '+' : '';
  console.log(`  Delta vs baseline:   ${deltaSign}${delta}%  ${parseFloat(delta) > 0 ? '✓ improvement' : parseFloat(delta) < 0 ? '✗ regression' : '= no change'}`);
  console.log('');
  console.log(`  Chapter accuracy:    ${chapPct}%  (${chapCt}/${valid.length})`);
  console.log('');
  console.log(`  Confidence:          mean=${meanConf}%  min=${minConf}%  max=${maxConf}%`);
  console.log('');
  console.log(`  Source breakdown:`);
  console.log(`    AI-classified:     ${aiSourceCt}`);
  console.log(`    Static/engine:     ${staticSourceCt}`);

  // Mistakes
  const mistakes = valid.filter(r => !r.top1);
  if (mistakes.length) {
    console.log('\n  Misclassified items:');
    for (const m of mistakes) {
      console.log(`    actual=${m.actual_hs} predicted=${m.predicted_hs} conf=${m.confidence.toFixed(1)}%  "${m.description.slice(0,55)}"`);
    }
  }

  return { top1Pct, chapPct, delta };
}

// ── Entry point ───────────────────────────────────────────────────────────────

async function main() {
  console.log('\n╔══════════════════════════════════════════════════════════════════════╗');
  console.log('║  Lunarae AI Classifier Test Harness — Sprint 3                      ║');
  console.log('║  model: anthropic/claude-haiku-4-5  |  Zimbabwe ZIMTAFF tariff      ║');
  console.log('╚══════════════════════════════════════════════════════════════════════╝');

  const hasKey = !!(process.env.OPENROUTER_API_KEY);
  if (!hasKey) {
    console.log('\n  ⚠  OPENROUTER_API_KEY not set — AI calls will fall back to static_fallback.');
    console.log('     Set the key to enable full AI classification.\n');
  }

  const start = Date.now();

  try {
    await runSuiteA();
    await runSuiteB();
  } catch (e) {
    console.error('\nFatal error in test harness:', e.message);
    console.error(e.stack);
    process.exit(1);
  }

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log('\n' + bar('─', 70));
  console.log(`  Test harness complete in ${elapsed}s`);
  console.log(bar('─', 70) + '\n');
}

main();
