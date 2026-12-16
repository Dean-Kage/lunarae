'use strict';
/**
 * Component 5 server pieces + static checks on the BOE page.
 *   D5: an approved HS code is priced for that code (reprice path).
 *   D6: failed batches become flagged placeholder lines, never dropped.
 *   D2/D4: the BOE page holds no HS table, no fixed confidence, no hard-coded origin/shares.
 * Run: node server/tests/controls/boePage.test.js
 */
const fs = require('fs');
const path = require('path');
const { priceLineForCode, unclassifiedLine, buildLineItem } = require('../../processing/processingRoutes');
const { lookupTariff } = require('../../customs/tariffEngine');

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };

(async () => {
  console.log('\nD5 — approving a new code re-prices the line');
  const item = { no: 1, desc: 'Cotton t-shirts', qty: 100, value: 1000, unit: 'pcs' };
  const asPhone = await priceLineForCode(item, '85171300', { freightShare: 0.1, insuranceShare: 0 });
  const asTee   = await priceLineForCode(item, '61091000', { freightShare: 0.1, insuranceShare: 0 });
  const teeRate = lookupTariff('61091000').duty.general / 100;
  check(asPhone.duty_rate === 0.25, 'priced as phones: 25%');
  check(asTee.hs_code === '61091000' && Math.abs(asTee.duty_rate - teeRate) < 1e-9, `priced as t-shirts: ${teeRate * 100}% from the tariff`);
  check(asTee.cif_value_usd === 1100 && asTee.customs_duty_usd !== asPhone.customs_duty_usd, 'CIF uses the entered freight share; duty differs by code');
  check(asTee.confidence === null && asTee._source === 'reviewer_approved', 'no invented confidence on an approved line');

  console.log('\nD6 — failed batch items are kept and flagged');
  const u = unclassifiedLine({ no: 7, desc: 'Widgets', qty: 2, value: 50 }, 'batch 3 failed');
  check(u.unclassified && u.review_required && u.compliance_status === 'FLAGGED' && u.total_duty_usd === 0, 'placeholder line is flagged with no duty');
  check(/NOT CLASSIFIED/.test(u.duty_warnings[0]) && u.fob_value_usd === 50, 'warning says duty not included; FOB kept');

  console.log('\nbuildLineItem keeps unit and does not invent confidence');
  const t = lookupTariff('85171300');
  const li = buildLineItem({ no: 1, desc: 'phone', qty: 1, value: 100, unit: 'pcs' }, { hs_code: '85171300', duty_rate: 25, tariff: t }, { freightShare: 0, insuranceShare: 0 });
  check(li.unit === 'pcs' && li.confidence === null, 'unit carried; confidence null when no score');

  console.log('\nBOE page (static checks)');
  const page = fs.readFileSync(path.join(__dirname, '../../../src/pages/LunaraeBOE.jsx'), 'utf8');
  check(!/HS_KNOWLEDGE|lookupHS\(|enrichWithKnowledgeBase/.test(page), 'no local HS table or override (D2)');
  check(!/confidence:\s*(97|70)\b/.test(page) && !/confidence \?\? 70/.test(page), 'no fixed 97/70 confidence (D2)');
  check(!/country_of_origin:\s*"South Africa"/.test(page) && !/\|\|\s*"ZW"/.test(page), 'origin not hard-coded (D4)');
  check(!/freightShare\s*=\s*0\.005|freightShare:\s*0\.005|totalFob \* 0\.005/.test(page), 'freight/insurance shares come from entered values (D4)');
  check(/\/api\/process\/reprice-items/.test(page), 'approval calls the reprice endpoint (D5)');
  check(/unclassifiedLine\(it/.test(page), 'failed batches become placeholder lines (D6)');

  console.log(`\nBOE page: ${pass} passed, ${fail} failed`);
  setTimeout(() => process.exit(fail ? 1 : 0), 10);
})().catch(e => { console.error(e); process.exit(1); });
