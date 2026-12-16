'use strict';
/**
 * Charges levied over and above customs duty, excise, VAT and surtax.
 * None of these is in the VAT base (customs/vatRule.js).
 *
 * Instruments NOT supplied to Lunarae (rates from training material — every hit is flagged
 * for review until the instrument is checked):
 *   - SI 239A of 2025 vehicle surcharge  (the supplied "SI 239 of 2025" is a different
 *     instrument: film-production rebates and repeals)
 *   - Presumptive tax on importers without a tax clearance certificate (ITF 263)
 * Source for all three: ZITA 2026 Customs & Excise Lesson 2, slides 33–35.
 */
const path = require('path');
const ZITA = 'ZITA 2026 Customs & Excise Lesson 2';

// ── Vehicle surcharge (slide 34) ───────────────────────────────────────────
// Non-commercial vehicles whose FOB value exceeds USD 120,000.
// The slide gives bands on FOB but not the value the rate is applied to; Lunarae applies it
// to the customs value (VDP), like surtax and presumptive tax — confirm against SI 239A/2025.
const SURCHARGE = {
  basis: `SI 239A of 2025 (not supplied) — rates per ${ZITA}, slide 34`,
  headings: ['8703'],                                   // motor cars and other passenger vehicles
  threshold: 120000,
  bands: [ { over: 700000, pct: 50 }, { over: 300000, pct: 40 }, { over: 120000, pct: 30 } ],
  applied_to: 'customs value (VDP) — base not stated on the slide',
};

function vehicleSurcharge({ hsCode, unitFob, vdp }) {
  const code = String(hsCode || '');
  if (!SURCHARGE.headings.some(h => code.startsWith(h))) return { rate: 0, amount: 0, warning: null, review: false };
  const band = SURCHARGE.bands.find(b => unitFob > b.over);
  if (!band) return { rate: 0, amount: 0, warning: null, review: false };
  return {
    rate: band.pct / 100,
    amount: vdp * band.pct / 100,
    warning: `Vehicle surcharge ${band.pct}% (FOB per vehicle US$${Math.round(unitFob).toLocaleString('en-US')} > US$${band.over.toLocaleString('en-US')}) on the ${SURCHARGE.applied_to}; ${SURCHARGE.basis} — confirm, and exclude if the vehicle is commercial`,
    review: true,
  };
}

// ── Presumptive tax (slide 35) ─────────────────────────────────────────────
const PRESUMPTIVE = { pct: 20, basis: `${ZITA}, slide 35 (importer without a valid tax clearance certificate, ITF 263)` };

/** taxClearance: true = valid ITF 263 held, false = commercial importer without one, null = not stated */
function presumptiveTax({ vdp, taxClearance }) {
  if (taxClearance === false) {
    return { rate: PRESUMPTIVE.pct / 100, amount: vdp * PRESUMPTIVE.pct / 100,
      warning: `Presumptive tax ${PRESUMPTIVE.pct}% of customs value — ${PRESUMPTIVE.basis}` };
  }
  return { rate: 0, amount: 0, warning: null };
}

// ── Duty payable in foreign currency ───────────────────────────────────────
// data/forex/zw_forex_duty.json — SI 252A/2018 Schedule as amended by SI 72A/2022 (and SI 161/2024).
//   designated codes → all duty in foreign currency;
//   8703.21.90 / 8703.22.90 → 50% foreign, 50% local (SI 72A/2022 s3(2A));
//   designated motor vehicles imported by Government Ministries/Departments → local currency (s3(2) proviso).
const FOREX = require(path.join(__dirname, '..', '..', 'data', 'forex', 'zw_forex_duty.json'));

/** governmentImporter: true when the importer is a Government Ministry or Department */
function dutyCurrency({ hsCode, duty, foreignCurrencyDuty, asOf, governmentImporter = false }) {
  const code = String(hsCode || '').replace(/\D/g, '');
  const date = asOf || new Date().toISOString().slice(0, 10);
  const hit  = FOREX.codes[code] && date >= FOREX.codes[code].effective_from ? FOREX.codes[code] : null;
  if (!hit && !foreignCurrencyDuty) return null;
  const basis = hit ? (hit.split_basis ? `${hit.instrument}, ${hit.split_basis}` : `${hit.instrument} as amended by SI 72A of 2022`) : foreignCurrencyDuty.basis;
  const review = !!(hit && hit.review_required);
  if (governmentImporter && code.startsWith('87')) {
    return { forex: 0, local: duty, basis: `${basis}; SI 72A of 2022 s3(2) proviso`, review,
      warning: 'Designated motor vehicle imported by a Government Ministry/Department — duty payable in local currency at the official weekly average rate (SI 72A of 2022)' };
  }
  const pct = hit ? hit.forex_pct : 100;
  const forex = duty * pct / 100;
  const warning = pct === 100
    ? `Customs duty payable in foreign currency (${basis})${review ? ' — ' + hit.note : ''}`
    : `Duty ${pct}% in foreign currency, ${100 - pct}% in local currency at the official weekly average rate (${basis})`;
  return { forex, local: duty - forex, basis, warning, review };
}

module.exports = { vehicleSurcharge, presumptiveTax, dutyCurrency, SURCHARGE, PRESUMPTIVE, FOREX };
