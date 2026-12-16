'use strict';
/**
 * Builds data/forex/zw_forex_duty.json — goods whose customs duty is payable in foreign currency.
 *
 * Sources (supplied by the owner, 14 Dec 2026):
 *   SI 252A of 2018  Customs and Excise (Designation of Foreign Currency Dutiable Goods) Notice, 2018
 *                    in force 23 Nov 2018; Schedule = designated tariff codes.
 *   SI 72A of 2022   (Amendment) Notice, 2022 (No. 4), gazetted 14 Apr 2022; replaces s3(2):
 *                    - all duty on designated goods in foreign currency;
 *                    - designated motor vehicles imported by Government Ministries and Departments:
 *                      duty in local currency at the official weekly average rate;
 *                    - (2A) 8703.21.90 and 8703.22.90 imported by anyone else: 50% foreign / 50% local.
 *   SI 161 of 2024   (Amendment) Notice, 2024 (No. 6) — 2710.12.13 (already held in data/controls).
 * Amendment Notices No. 1–3 and 5 were NOT supplied: codes they added or removed are not here.
 *
 * Codes are printed in the SI as 1605.1091 / 2008. 9700 etc.; they are normalised to 8 digits and
 * checked against the SI 203/2022 tariff book. A code the book has since split is expanded to its
 * sub-codes with review_required.
 *
 * Run: node server/scripts/forex/build_forex.js
 */
const fs   = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const TARIFF = require(path.join(ROOT, 'data', 'tariff', 'zw_tariff.json')).lines;

// SI 252A/2018 Schedule, in printed order (1604.20.29 is printed twice — kept once).
const SI252A = [
  '04061000', '04062000', '04063000', '04064000', '04069000', '08061000', '12024200', '15171000', '16023200', '16023900',
  '16024100', '16024900', '16025000', '16029000', '16041110', '16041190', '16041310', '16041390', '16041600', '16041910',
  '16041990', '16042021', '16042029', '16043100', '16043200', '16051091', '16051010', '16052191', '16052199', '16052110',
  '16055191', '16055299', '16055210', '16055391', '16055399', '16055499', '16055410', '16055691', '16055699', '16055899',
  '17041000', '17049000', '18062000', '18063100', '18063200', '18069000', '19012000', '19019090', '19021100', '19021900',
  '19022000', '19023000', '19041010', '19041090', '19042000', '19049000', '19051000', '19052000', '19053100', '19053200',
  '19054000', '19059020', '20011000', '20019000', '20021000', '20029000', '20031000', '20039000', '20041000', '20049000',
  '20051000', '20052000', '20054000', '20055100', '20055900', '20056000', '20057000', '20058000', '20059900', '20060000',
  '20071000', '20079900', '20081100', '20082000', '20083000', '20084000', '20085000', '20086000', '20087000', '20088000',
  '20089100', '20089700', '20089900', '20091200', '20091900', '20092900', '20093100', '20093900', '20094100', '20094900',
  '20095000', '20096100', '20096900', '20097100', '20097900', '20098900', '20099000', '22030099', '22041019', '22041099',
  '22042112', '22042119', '22042192', '22042199', '22042912', '22042919', '22042992', '22042999', '22043000', '22051019',
  '22051099', '22059019', '22060010', '22060052', '22060059', '22060072', '22060079', '22060090', '22082011', '22082019',
  '22082090', '22083010', '22083090', '22084011', '22084019', '22084090', '22085019', '22085090', '22086090', '22087010',
  '22087090', '22089029', '22089099', '24021000', '24022010', '24022020', '24022040', '24022090', '24031120', '24031910',
  '24031990', '24039190', '24039910', '24039930', '24039990', '33030000', '33041000', '33042000', '33043000', '33049100',
  '33051000', '33052000', '33053000', '33059000', '33071000', '33073000', '33074900', '33079090', '42010000', '42021100',
  '42021200', '42021900', '42022100', '42022200', '42022900', '42023100', '42023200', '42023990', '42031000', '42032100',
  '42032900', '42033000', '42034000', '42050000', '48182000', '48183000', '48185000', '63011000', '63024000', '63025100',
  '63025300', '63025900', '63026000', '63029100', '63029300', '63029900', '87031000', '87032110', '87032190', '87032210',
  '87032290', '87032311', '87032319', '87032391', '87032399', '87032410', '87032490', '87033190', '87033211', '87033219',
  '87033291', '87033299', '87033310', '87033390', '87039010', '87039090', '87042120', '87043120', '95042000', '95043000',
];

const HALF_SPLIT = ['87032190', '87032290'];   // SI 72A/2022 s3(2A)

const codes = {};
const issues = [];
for (const c of SI252A) {
  const base = { instrument: 'SI 252A of 2018', effective_from: '2018-11-23', printed_as: c.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3') };
  const split = HALF_SPLIT.includes(c) ? { forex_pct: 50, local_pct: 50, split_basis: 'SI 72A of 2022 s3(2A)' } : { forex_pct: 100, local_pct: 0 };
  if (TARIFF[c]) { codes[c] = { ...base, ...split }; continue; }
  const subs = Object.keys(TARIFF).filter(k => k.startsWith(c.slice(0, 6)));
  issues.push({ code: c, problem: 'not in SI 203/2022 tariff book', mapped_to: subs });
  for (const s of subs) codes[s] = { ...base, ...split, mapped_from: c, review_required: true,
    note: `SI 252A lists ${base.printed_as}; the current book splits it — confirm this sub-code is designated` };
}
codes['27101213'] = { instrument: 'SI 161 of 2024', effective_from: '2024-09-27', printed_as: '2710.12.13', forex_pct: 100, local_pct: 0 };

const out = {
  meta: {
    generated: new Date().toISOString().slice(0, 10),
    instruments: ['SI 252A of 2018', 'SI 72A of 2022', 'SI 161 of 2024'],
    government_vehicle_rule: 'SI 72A of 2022 s3(2) proviso: designated motor vehicles imported by Government Ministries and Departments — duty in local currency at the official weekly average rate',
    not_supplied: 'Amendment Notices No. 1, 2, 3 and 5 — codes they added or removed are not reflected',
    issues,
  },
  codes,
};
fs.mkdirSync(path.join(ROOT, 'data', 'forex'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data', 'forex', 'zw_forex_duty.json'), JSON.stringify(out, null, 1));
console.log(`zw_forex_duty.json: ${Object.keys(codes).length} codes, ${issues.length} issue(s)`);
