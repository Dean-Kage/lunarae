'use strict';

// Sprint 4 cargo-category validation. These are exploratory cases, not tariff
// ground truth: do not treat a predicted code as regulatory validation.
const cases = require('./sprint4CargoCases.json');
const { classify } = require('../classifier');

for (const testCase of cases) {
  const top = classify({ description: testCase.description })[0] || {};
  console.log(JSON.stringify({
    category: testCase.category,
    predicted_hs: top.hsCode || null,
    confidence_pct: Math.round(Number(top.confidence || 0) * 100),
    verification: testCase.verification,
    purpose: testCase.purpose,
  }));
}
