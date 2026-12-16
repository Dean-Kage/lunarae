'use strict';
/**
 * Builds data/surtax/zw_surtax.json from the supplied surtax instruments:
 *
 *   SI 112 of 2012  Customs and Excise (Surtax Tariff) Notice, 2012 — s2: 25% ad valorem on the
 *                   Schedule (gazetted 22 June 2012, pp.713–715); s3: not applicable to goods entered
 *                   under the trade agreements with Malawi, Namibia and Botswana; and 25% on
 *                   second-hand light passenger vehicles of 87.03 more than five years old.
 *   SI 50A of 2025  Surtax Tariff (Amendment) Notice, 2025 (No. 6) (gazetted 15 May 2025):
 *                   deletes 0403.20.00 (yoghurt) from the Schedule (now the First Schedule) and adds a
 *                   Second Schedule at 30% ad valorem.
 *   SI 84 of 2026   deletes the steel codes from the Second Schedule from 2026-05-11
 *                   (already held in data/controls/zw_controls.json → surtax_deletions).
 *
 * SI 112/2012 prints codes in the 2012 nomenclature (e.g. 0207.1100). Each is matched to the
 * SI 203/2022 tariff book line with the same 8 digits; where the book no longer has that code
 * the renumbering is recorded and the line is marked needs_review.
 *
 * Run: node server/scripts/surtax/build_surtax.js
 */
const fs   = require('fs');
const path = require('path');

const ROOT    = path.join(__dirname, '..', '..', '..');
const TARIFF  = require(path.join(ROOT, 'data', 'tariff', 'zw_tariff.json')).lines;
const CONTROL = require(path.join(ROOT, 'data', 'controls', 'zw_controls.json'));
const OUT     = path.join(ROOT, 'data', 'surtax', 'zw_surtax.json');

// SI 112 of 2012, Schedule (section 2), as printed on pp.713–715.
const SI112_SCHEDULE = [
  ['0207.1100', 'Fresh or chilled whole chickens', 713], ['0207.1200', 'Frozen whole chickens', 713],
  ['0207.1300', 'Fresh or chilled cuts and offal of chickens', 713], ['0207.1490', 'Frozen cuts and offal', 713],
  ['0403.1000', 'Yoghurt', 713], ['0406.3000', 'Processed cheese, not grated or powdered', 713],
  ['0406.9000', 'Cheese, n.e.s.', 713], ['0407.2100', 'Of fowls of the species Gallus domesticus', 713],
  ['0407.2900', "Other birds' eggs, in shell, fresh, preserved or cooked", 713],
  ['0407.9000', "Other bird's eggs, in shell, preserved or cooked", 713],
  ['0701.9000', 'Other potatoes, fresh or chilled', 713], ['0702.0000', 'Tomatoes fresh or chilled', 713],
  ['0703.1000', 'Onions and shallots, fresh or chilled', 713], ['0706.1000', 'Carrots and turnips, fresh or chilled', 713],
  ['0710.9000', 'Mixtures of vegetables, frozen', 714],
  ['0711.9000', 'Other vegetables; mixtures of vegetables but not fit for immediate consumption', 714],
  ['0712.2000', 'Dried onions, but not further prepared', 714],
  ['0713.1090', 'Other peas excluding garden and marple peas, shelled', 714],
  ['0713.2090', 'Other dried chickpeas, shelled or split', 714], ['0713.3190', 'Other beans, dried, shelled', 714],
  ['0713.5090', 'Other broad beans, horse beans n.e.s.', 714], ['0803.1000', 'Plantains fresh or chilled', 714],
  ['0803.9000', 'Bananas fresh or chilled', 714], ['0808.1000', 'Apples, fresh', 714],
  ['1601.0000', 'Sausages and similar products; food preparations based on these products', 714],
  ['1901.9090', 'Other food preparations of flour nes', 714], ['1904.3000', 'Bulgur wheat', 714],
  ['1905.3100', 'Sweet biscuits', 714], ['1905.9090', 'Other bread, cakes, biscuits, etc, nes', 714],
  ['2005.2000', 'Potatoes, preserved other than by vinegar or acetic acid, not frozen', 714],
  ['2005.4000', 'Peas, preserved other than by vinegar or acetic acid, not frozen', 714],
  ['2005.5100', 'Shelled beans, preserved other than by vinegar, etc, not frozen', 714],
  ['2005.5900', 'Beans, unshelled, preserved other than by vinegar, etc, not frozen', 714],
  ['2007.1000', 'Jams, fruit jellies, marmalades, etc, homogenised', 714],
  ['2007.9100', 'Jams, fruit jellies, marmalades, etc, of citrus fruit', 714],
  ['2007.9900', 'Other jams, fruit jellies, marmalades, etc, being cooked preparations', 714],
  ['2103.2000', 'Tomato ketchup and other tomato sauces', 714], ['2104.1000', 'Soups and broths and preparations therefore', 714],
  ['2104.2000', 'Homogenised composite food preparations', 714],
  ['2105.0000', 'Ice cream and other edible ice whether or not containing cocoa', 714],
  ['2202.9000', 'Other non-alcoholic beverages, n.e.s.', 714],
  ['2203.0091', 'Beer made from malt (excluding opaque beer)', 714], ['2203.0099', 'Other clear beer made from malt nes', 714],
  ['2401.1010', 'Flue-cured tobacco, of the virginia type, not stemmed/stripped', 714],
  ['2401.2010', 'Flue-cured tobacco of the virginia type, partly or wholly stemmed/stripped', 714],
  ['2401.2020', 'Burley tobacco, partly or wholly stemmed/stripped', 714],
  ['2401.2090', 'Other tobacco, partly or wholly stemmed/stripped', 715],
  ['3401.1900', 'Soap and organic surface-active products in bars, etc, n.e.s.', 715],
  ['3405.4000', 'Scouring pastes and powders and other scouring preparations', 715],
  ['3405.9000', 'Other polishes, creams and similar preparations, n.e.s.', 715],
  ['3406.0000', 'Candles, tapers and the like', 715],
  ['6305.3200', 'Flexible intermediate bulk containers, of man-made textile materials', 715],
  ['6401.9200', 'Footwear covering the ankle but not covering the knee', 715],
  ['8418.1000', 'Combined refrigerators-freezers, with separate external doors', 715],
  ['8418.2100', 'Compression-type household refrigerators', 715], ['8418.2900', 'Household refrigerators, n.e.s.', 715],
  ['8418.3000', 'Freezers of the chest type, capacity =< 800 litres', 715],
  ['8418.4000', 'Freezers of the upright type, capacity =< 900 litres', 715],
  ['8418.5000', 'Other refrigerating/freezing chests, cabinets and similar refrigeration furniture n.e.s.', 715],
  ['8516.6000', 'Other ovens, cookers, cooking plates, boiling rings, grillers and roasters n.e.s.', 715],
];

// 2012-nomenclature codes the SI 203/2022 book no longer carries.
const RENUMBERED = {
  '04031000': { to: ['04032000'], note: 'HS 2012 0403.10 (yoghurt) is 0403.20 in HS 2022; SI 50A/2025 itself deletes 0403.20.00 from this Schedule' },
  '22029000': { to: ['22029100', '22029910', '22029990'], note: 'HS 2012 2202.90 was split into 2202.91 (non-alcoholic beer) and 2202.99 (other) — confirm which goods the Schedule still covers' },
};

// SI 50A of 2025, Second Schedule (30%), as printed on pp.547–548.
const SI50A_SECOND = [
  ['04011000', 'Milk/cream, fat content not exceeding 1%'], ['04012000', 'Milk/cream, fat content exceeding 1% but not exceeding 6%'],
  ['04032000', 'Yoghurt'], ['17011300', 'Cane sugar specified in subheading note 2 to Chapter 17'],
  ['17011400', 'Other cane sugar'], ['17019900', 'Other (sugar)'],
  ['22030019', 'Other (printed "2203.0019")'], ['25232100', 'White cement, whether or not artificially coloured'],
  ['25232900', 'Other (portland cement)'], ['69072100', 'Tiles, water absorption ≤ 0.5%'],
  ['69072200', 'Tiles, water absorption > 0.5% but ≤ 10%'], ['69072300', 'Tiles, water absorption > 10%'],
  ['72111900', 'Other (flat-rolled iron/steel)'], ['72142000', 'Bars and rods with indentations, ribs, grooves'],
  ['72143000', 'Other, of free-cutting steel'], ['72149900', 'Other (bars and rods)'],
  ['72161000', 'U, I or H sections, height < 80mm'], ['72162100', 'L sections'], ['72162200', 'T sections'],
];

const SI112 = { instrument: 'SI 112 of 2012', title: 'Customs and Excise (Surtax Tariff) Notice, 2012', gazetted: '2012-06-22' };
const SI50A = { instrument: 'SI 50A of 2025', title: 'Customs and Excise (Surtax Tariff) (Amendment) Notice, 2025 (No. 6)', gazetted: '2025-05-15' };
const SD    = CONTROL.surtax_deletions;

const lines = {};
const issues = [];
function put(code, entry) {
  if (!TARIFF[code]) issues.push({ code, problem: 'not in SI 203/2022 tariff book' });
  (lines[code] = lines[code] || []).push(entry);
}

for (const [printed, desc, page] of SI112_SCHEDULE) {
  const code = printed.replace('.', '');
  const ren  = RENUMBERED[code];
  const targets = ren ? ren.to : [code];
  for (const t of targets) {
    const deleted = t === '04032000' ? { by: SI50A.instrument, from: SI50A.gazetted } : null;
    put(t, {
      schedule: 'First', rate_pct: 25, instrument: SI112.instrument, section: 's2', page,
      printed_code: printed, printed_description: desc, effective_from: SI112.gazetted,
      effective_to: deleted ? deleted.from : null, deleted_by: deleted ? deleted.by : null,
      needs_review: !!ren, review_reason: ren ? ren.note : null,
    });
  }
}
for (const [code, desc] of SI50A_SECOND) {
  const del = SD.codes.includes(code) ? { by: SD.instrument, from: SD.effective_from } : null;
  put(code, {
    schedule: 'Second', rate_pct: 30, instrument: SI50A.instrument, section: 's3 (Second Schedule)', page: code < '25' ? 547 : 548,
    printed_code: code.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3'), printed_description: desc,
    effective_from: SI50A.gazetted, effective_to: del ? del.from : null, deleted_by: del ? del.by : null,
    needs_review: false, review_reason: null,
  });
}

const out = {
  meta: {
    built: new Date().toISOString().slice(0, 10),
    sources: [SI112, SI50A, { instrument: SD.instrument, note: 'Second Schedule deletions', effective_from: SD.effective_from }],
    basis: 'Surtax is charged ad valorem on the value for duty purposes (VDP / CIF)',
    excluded_origins: { codes: ['MW', 'NA', 'BW'], basis: 'SI 112 of 2012 s3', rule: 'Section 2 does not apply to goods entered in terms of the Customs and Trade Agreements with Malawi, Namibia and Botswana' },
    issues,
  },
  vehicles: {
    heading: '8703', condition: 'second-hand light passenger motor vehicles more than five years old from the date of original manufacture',
    min_age_years_exclusive: 5,
    statutory: { rate_pct: 25, instrument: SI112.instrument, page: 715 },
    training_material: { rate_pct: 35, source: 'ZITA 2026 Customs & Excise Lesson 2, slide 32 ("35% for vehicles over 5 years")' },
    applied_rate_pct: 35,
    applied_note: 'Applied at 35% per ZITA 2026 (later than SI 112/2012, which prints 25%); the amending instrument was not supplied — confirm',
  },
  lines,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`wrote ${OUT}: ${Object.keys(lines).length} codes, ${issues.length} issues`);
