'use strict';
/** Controls from the supplied SIs. Run: node server/tests/controls/controls.test.js (no DB) */
const { getControls, meta } = require('../../customs/controlsSource');
const { lookupLicence } = require('../../customs/licenceEngine');
const { lookupSurtax } = require('../../customs/surtaxEngine');
const { lookupTariff } = require('../../customs/tariffEngine');
const { buildLineItem } = require('../../processing/processingRoutes');
const data = require('../../../data/controls/zw_controls.json');
const lines = require('../../../data/tariff/zw_tariff.json').lines;

let pass = 0, fail = 0;
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const AS = '2026-12-10';

console.log('\nDataset provenance');
check(meta().instruments.every(i => i.sha256 && i.effective_from && i.file), 'every instrument has file hash and effective date');
check(meta().not_used.some(n => /Repealed by SI 59 of 2026/.test(n.reason)), 'SI 6/2024 recorded as repealed by SI 59/2026, not used');
check(meta().not_used.some(n => /Zambian/.test(n.reason)), 'Zambian SI 66/2018 recorded as not Zimbabwe law');
const okEntries = data.import_licence.entries.filter(e => e.status === 'ok');
check(okEntries.length > 100 && okEntries.every(e => e.page >= 4 && e.page <= 13 && e.lines > 0), `${okEntries.length} licence entries each cite a PDF page and resolve to tariff lines`);

console.log('\nImport licence — SI 59/2026 First Schedule Part I');
const milk = lookupLicence('04029110', { asOf: AS });
check(milk.importLicenceRequired && milk.siReference === 'SI 59/2026' && milk.licencePage === 4, 'milk 0402.91.10 needs a licence, cited to SI 59/2026 p.4');
check(milk.licenceFee && milk.licenceFee.import_usd === 50 && /SI 192/.test(milk.licenceFee.instrument), 'application fee US$50 under SI 192/2026 (from 27 Nov 2026)');
check(lookupLicence('04029110', { asOf: '2026-06-01' }).licenceFee.import_usd === 100, 'fee US$100 before SI 192/2026');
check(lookupLicence('94033000', { asOf: AS }).importLicenceRequired, 'wooden office furniture 9403.30 covered by "94.03"');
check(!lookupLicence('94034000', { asOf: AS }).importLicenceRequired, '9403.40.00 excluded as printed');
check(!lookupLicence('85171300', { asOf: AS }).importLicenceRequired, 'smartphones: no licence');
check(lookupLicence('73102110', { asOf: AS }).importLicenceRequired && lookupLicence('73102190', { asOf: AS }).importLicenceRequired, '7310.21.00 printed → both 7310.21 lines in the 2022 tariff');
check(lookupLicence('27101913', { asOf: AS }).importLicenceRequired, 'irregularly printed "2710.1913" read as 2710.19.13');
const sugar = lookupLicence('17011200', { asOf: AS });
check(!sugar.importLicenceRequired && sugar.exportLicenceRequired, 'raw sugar: no import licence, export licence (Part II)');
{ const u = lookupLicence('31021000', { asOf: AS }); check(u.siReference !== 'SI 59/2026' && u.otherPermits.some(o => /Agriculture/.test(o.authority)) && /unverified/.test(u.licenceSource), 'urea: not in SI 59/2026; Agriculture permit kept from knowledge base, marked unverified'); }
const pre = lookupLicence('17011200', { asOf: '2026-01-15' });
check(pre.previous && pre.licenceSource === 'knowledge base', 'before 25 Mar 2026 the previous source is used');

console.log('\nCBCA is not a licence; other-authority permits kept but labelled');
const ski = lookupLicence('61012000', { asOf: AS });
check(!ski.importLicenceRequired && /CBCA/.test(ski.previous.authority || ''), 'knowledge-base "ZIMRA/SAZ (CBCA)" no longer reported as an import licence');
const mcaz = lookupLicence('30041000', { asOf: AS });
check(mcaz.importLicenceRequired && mcaz.otherPermits.length && /unverified/.test(mcaz.licenceSource), 'MCAZ permit kept, marked unverified');

console.log('\nMedicines named in SI 59/2026');
const para = getControls('30049090', { asOf: AS, description: 'Paracetamol 500mg tablets x 1000' });
check(para.importLicence.likely && para.reviewRequired, 'paracetamol tablets → licence likely, review');
const vit = getControls('30049090', { asOf: AS, description: 'Multivitamin tablets' });
check(!vit.importLicence.likely && !vit.importLicence.required, 'other medicaments under 3004.90.90 not flagged');

console.log('\nSecond-hand vehicles — s7A');
const old = getControls('87032399', { asOf: AS, description: 'Used 2012 Toyota Fortuner 2.7 VVTi' });
check(old.prohibitions[0] && old.prohibitions[0].status === 'prohibited', 'used 2012 vehicle (14 yrs) → prohibited');
const young = getControls('87032399', { asOf: AS, description: 'Used 2019 Toyota Fortuner' });
check(young.prohibitions[0] && young.prohibitions[0].status === 'check', 'used 2019 vehicle → check date of manufacture');
check(getControls('87032399', { asOf: AS, description: 'Brand new 2026 Toyota Fortuner' }).prohibitions.length === 0, 'brand new vehicle → no flag');
check(getControls('87032399', { asOf: '2026-01-01', description: 'Used 2012 Toyota' }).prohibitions.length === 0, 'rule not applied before 25 Mar 2026');

console.log('\nSecond-hand clothing — s7B');
const bales = getControls('63090000', { asOf: AS, description: 'Bales of mixed clothing' });
check(bales.prohibitions.some(p => p.status === 'prohibited_unless_permit'), '6309 worn clothing → prohibited unless charitable permit');
const undies = getControls('63090000', { asOf: AS, description: 'used underwear bales' });
check(undies.prohibitions.some(p => p.id === 'second_hand_undergarments' && p.status === 'prohibited'), 'second-hand undergarments → prohibited outright');
check(getControls('61082100', { asOf: AS, description: 'New cotton underwear' }).prohibitions.length === 0, 'new underwear → no flag');

console.log('\nDuty suspensions are possible relief only');
const bus = getControls('87021011', { asOf: AS, description: 'New 65-seater bus' });
const s9hh = bus.suspensions.find(s => s.id === '9HH');
check(s9hh && s9hh.effective_rate_pct === 10 && s9hh.applied === false && /SI 74 of 2026/.test(s9hh.basis), '9HH bus suspension shown at 10% (SI 74/2026), not applied');
const busT = lookupTariff('87021011');
const busLine = buildLineItem({ no: 1, desc: 'New 65-seater bus', qty: 1, value: 100000 },
  { hs_code: '87021011', duty_rate: busT.duty.general, tariff: busT, licences: lookupLicence('87021011', { asOf: AS, description: 'New 65-seater bus' }), confidence: 95 },
  { freightShare: 0, insuranceShare: 0 });
check(busLine.ad_valorem_duty_usd === +(100000 * busT.duty.general / 100).toFixed(2) && busLine.possible_suspensions.length >= 1, 'BOE line keeps the tariff rate and lists the suspension');

console.log('\nSurtax — SI 84/2026 deletions');
check(getControls('72142000', { asOf: '2026-06-01' }).surtaxDeleted, '7214.20.00 deleted from surtax from 11 May 2026');
check(!getControls('72142000', { asOf: '2026-05-01' }).surtaxDeleted, 'not deleted before 11 May 2026');
console.log('\nSurtax — SI 112/2012 + SI 50A/2025 (data/surtax/zw_surtax.json)');
check(!lookupSurtax('52081200', { asOf: AS }).surtaxApplicable, 'cotton fabric: not in either schedule (old unsourced 30% gone)');
{ const c = lookupSurtax('02071200', { asOf: AS }); check(c.surtaxRate === 25 && c.si === 'SI 112 of 2012' && c.verified === true && /p\.713/.test(c.basis), 'frozen chicken 25%, SI 112/2012 p.713'); }
{ const y = lookupSurtax('04032000', { asOf: AS }); check(y.surtaxRate === 30 && y.si === 'SI 50A of 2025', 'yoghurt moved to the Second Schedule: 30% (SI 50A/2025)'); }
check(lookupSurtax('04032000', { asOf: '2025-01-01' }).surtaxRate === 25, 'yoghurt 25% before SI 50A/2025');
check(lookupSurtax('25232900', { asOf: AS }).surtaxRate === 30, 'portland cement 30% (SI 50A/2025)');
{ const s = lookupSurtax('72142000', { asOf: '2026-06-01' }); check(!s.surtaxApplicable && /SI 84/.test(s.deletedBy), 'rebar: Second Schedule entry deleted by SI 84/2026 from 11 May 2026'); }
check(lookupSurtax('72142000', { asOf: '2026-01-01' }).surtaxRate === 30, 'rebar 30% before the SI 84/2026 deletion');
{ const b = lookupSurtax('22030019', { asOf: AS, excisable: true }); check(b.surtaxRate === 30 && b.reviewRequired && b.warnings.some(w => /suspended on excisable/.test(w)), 'excisable opaque beer: charged per SI 50A, ZITA suspension flagged for review'); }
{ const m = lookupSurtax('02071200', { asOf: AS, origin: 'MW' }); check(m.surtaxRate === 25 && m.possibleRelief.length === 1 && !m.possibleRelief[0].applied, 'Malawi origin: s3 exclusion offered, not applied'); }
{ const v = lookupSurtax('87032399', { asOf: AS, description: 'Used 2015 Toyota Corolla' }); check(v.surtaxRate === 35 && v.verified === false && v.reviewRequired, 'second-hand car over 5 years: 35% (ZITA), flagged'); }
check(lookupSurtax('87032399', { asOf: AS, description: 'Used 2023 Toyota Corolla' }).surtaxRate === 0, 'second-hand car 3 years old: no surtax');
{ const u = lookupSurtax('87032399', { asOf: AS, description: 'Toyota Corolla' }); check(u.surtaxRate === 0 && u.reviewRequired, 'car of unknown condition: not charged, flagged to confirm'); }

console.log('\nBOE line — prohibitions and excise');
const cl = (hs, desc) => { const t = lookupTariff(hs); return { hs_code: hs, duty_rate: t.duty.general, tariff: t, licences: lookupLicence(hs, { asOf: AS, description: desc }), confidence: 95 }; };
const usedCar = buildLineItem({ no: 1, desc: 'Used 2012 Toyota Fortuner', qty: 1, value: 8000 }, cl('87032399', 'Used 2012 Toyota Fortuner'), { freightShare: 0, insuranceShare: 0 });
check(usedCar.compliance_status === 'PROHIBITED' && usedCar.prohibited && usedCar.review_required && usedCar.control_warnings.length, 'used 2012 vehicle line → PROHIBITED, review, warning');
const phone = buildLineItem({ no: 2, desc: 'Samsung A15 phones', qty: 10, value: 2000 }, cl('85171300', 'Samsung A15 phones'), { freightShare: 0, insuranceShare: 0 });
check(phone.compliance_status === 'CLEAR' && !phone.review_required && phone.prohibitions.length === 0, 'phones unaffected: CLEAR, no review');
const benzol = buildLineItem({ no: 3, desc: 'Benzol', qty: 1, value: 1000 }, cl('27071000', 'Benzol'), { freightShare: 0, insuranceShare: 0 });
check(benzol.review_required && benzol.duty_warnings.some(w => /excise rate not held/.test(w)), 'book "+ Excise" with no rate held → review');
const sorghumBeer = buildLineItem({ no: 4, desc: 'Sorghum beer', qty: 1, value: 1000 }, cl('22030091', 'Sorghum beer'), { freightShare: 0, insuranceShare: 0 });
check(sorghumBeer.review_required && sorghumBeer.duty_warnings.some(w => /does not print/.test(w)), 'excise charged where the book prints none → review');
const tob = buildLineItem({ no: 5, desc: 'Tobacco', qty: 1, value: 1000 }, cl('24031110', 'Tobacco'), { freightShare: 0, insuranceShare: 0 });
check(!tob.duty_warnings.some(w => /xcise/.test(w)), 'tobacco: book excise and held rate agree → no excise warning');

console.log(`\nControls: ${pass} passed, ${fail} failed`);
setTimeout(() => process.exit(fail ? 1 : 0), 10);
