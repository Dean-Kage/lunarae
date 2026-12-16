'use strict';
/**
 * Write data/controls/licence_changes.csv: every tariff line whose import-licence answer
 * changes from the knowledge base to SI 59/2026, with the reason. For owner review.
 * Run: node server/scripts/controls/compare_licences.js
 */
const fs = require('fs');
const path = require('path');
const { lookupLicence } = require('../../customs/licenceEngine');
const lines = require('../../../data/tariff/zw_tariff.json').lines;
const kb = new Map(require('../../../data/lunarae_knowledge_base.json').tariff_records.map(r => [r.hs_code, r]));

const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
const rows = [['hs_code', 'description', 'before_licence', 'before_authority', 'before_si', 'now_licence', 'now_basis', 'page', 'reason'].join(',')];
const tally = {};
for (const code of Object.keys(lines)) {
  const r = kb.get(code) || {};
  const l = lookupLicence(code);
  const before = !!l.previous.importLicenceRequired;   // what the engine answered before (Engine A, else knowledge base)
  const prevAuth = l.previous.authority || r.authority;
  const now = l.importLicenceRequired;
  if (before === now) continue;
  let reason;
  if (now) reason = 'listed in SI 59/2026 First Schedule Part I; knowledge base had no licence';
  else if (/CBCA/i.test(prevAuth || '')) reason = 'knowledge base marked CBCA (pre-shipment inspection) as a licence; CBCA is reported separately';
  else if (/industry/i.test(prevAuth || '')) reason = 'not in SI 59/2026 (which replaced the whole licence schedule and repealed SI 122/2017 and earlier OGIL notices)';
  else reason = `previous authority "${prevAuth || 'none'}" not tied to a supplied instrument`;
  tally[reason] = (tally[reason] || 0) + 1;
  rows.push([code, q(lines[code].description), before, q(prevAuth), q(l.previous.siReferences.join(' | ')), now, q(l.licenceSource), l.licencePage || '', q(reason)].join(','));
}
const out = path.join(__dirname, '../../../data/controls/licence_changes.csv');
fs.writeFileSync(out, rows.join('\n') + '\n');
console.log(rows.length - 1, 'changed lines →', out);
console.log(tally);
setTimeout(() => process.exit(0), 10);
