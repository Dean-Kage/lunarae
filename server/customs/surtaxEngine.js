'use strict';
/**
 * Surtax (Customs and Excise Act s97) — rates from the supplied instruments only.
 *
 *   data/surtax/zw_surtax.json  (built by server/scripts/surtax/build_surtax.js)
 *     SI 112 of 2012   First Schedule 25% ad valorem; s3 trade-agreement exclusion (MW/NA/BW);
 *                      second-hand 87.03 vehicles more than five years old
 *     SI 50A of 2025   yoghurt moved out of the First Schedule; Second Schedule 30% ad valorem
 *     SI 84 of 2026    Second Schedule steel deletions from 2026-05-11
 *
 * Surtax is charged on the value for duty purposes (VDP / CIF) — the caller multiplies.
 * Replaces the Engine A tariffCodes.json surtax rates (10/20/30%, no source) used before 2026-12-14.
 *
 * Not decided here (returned as warnings so the line is reviewed, never silently changed):
 *   - ZITA 2026 Lesson 2 says surtax is suspended on all excisable goods; the suspension
 *     instrument was not supplied, and SI 50A/2025 lists excisable opaque beer (2203.00.19).
 *   - Goods entered under the Malawi/Namibia/Botswana agreements are excluded (s3) only when
 *     actually entered under that agreement, so the exclusion is offered, not applied.
 */
const path = require('path');
const DATA = require(path.join(__dirname, '..', '..', 'data', 'surtax', 'zw_surtax.json'));
const TARIFF = require(path.join(__dirname, '..', '..', 'data', 'tariff', 'zw_tariff.json')).lines;

const SECOND_HAND = /\b(second[\s-]?hand|used|pre[\s-]?owned|ex[\s-]?japan|ex[\s-]?uk|reconditioned)\b/i;
const NEW_GOODS   = /\bbrand[\s-]?new\b|\bnew\b/i;
const today = () => new Date().toISOString().slice(0, 10);

function inForce(e, asOf) {
  return asOf >= e.effective_from && (!e.effective_to || asOf < e.effective_to);
}

function statedYear(description, item = {}) {
  if (item.year_of_manufacture) return Number(item.year_of_manufacture);
  const m = String(description || '').match(/\b(19[5-9]\d|20[0-4]\d)\b/);
  return m ? Number(m[1]) : null;
}

function vehicleSurtax(code, { asOf, description, item }) {
  const V = DATA.vehicles;
  if (!code.startsWith(V.heading)) return null;
  const text = `${description || ''} ${item && item.condition || ''}`;
  const secondHand = SECOND_HAND.test(text);
  if (!secondHand && NEW_GOODS.test(text)) return null;
  const year = statedYear(description, item || {});
  const age  = year ? Number(asOf.slice(0, 4)) - year : null;
  const basis = `${V.statutory.instrument} (p.${V.statutory.page}), rate per ${V.training_material.source}`;
  if (secondHand && age != null && age > V.min_age_years_exclusive) {
    return { rate: V.applied_rate_pct, applied: true, basis,
      warning: `Surtax ${V.applied_rate_pct}%: second-hand 87.03 vehicle manufactured ${year} (${age} years, over 5). ${V.applied_note}` };
  }
  if (secondHand && age != null) return null; // second-hand, five years old or less
  return { rate: 0, applied: false, basis,
    warning: secondHand
      ? `Second-hand 87.03 vehicle: surtax ${V.applied_rate_pct}% applies if more than five years old — enter the year of manufacture`
      : `87.03 vehicle: surtax ${V.applied_rate_pct}% applies if second-hand and more than five years old — confirm condition and year of manufacture` };
}

/**
 * @param {string} hsCode 8-digit code
 * @param {object} [opts]
 * @param {string} [opts.asOf]        YYYY-MM-DD (default today)
 * @param {string} [opts.description] line description (vehicle condition/year)
 * @param {object} [opts.item]        raw line (year_of_manufacture, condition)
 * @param {string} [opts.origin]      ISO-2 country of origin (s3 exclusion)
 * @param {boolean}[opts.excisable]   tariff line carries excise
 */
function lookupSurtax(hsCode, { asOf, description, item, origin, excisable } = {}) {
  if (!hsCode) return { found: false, error: 'HS code is required' };
  const key  = String(hsCode).replace(/[.\s-]/g, '');
  const date = asOf || today();
  const book = TARIFF[key];

  const entries = DATA.lines[key] || [];
  const live    = entries.filter(e => inForce(e, date));
  const ended   = entries.filter(e => !inForce(e, date) && e.deleted_by && date >= e.effective_to);
  const warnings = [];
  let reviewRequired = false;

  // Highest schedule rate in force (a code is never in both at once after SI 50A, but be safe)
  let hit = live.sort((a, b) => b.rate_pct - a.rate_pct)[0] || null;
  let rate = hit ? hit.rate_pct : 0;
  let si = hit ? hit.instrument : null;
  let basis = hit ? `${hit.instrument}, ${hit.schedule} Schedule (${hit.section}), p.${hit.page}, printed ${hit.printed_code}` : null;
  let verified = hit ? !hit.needs_review : null;
  if (hit && hit.needs_review) { warnings.push(`Surtax schedule code renumbered: ${hit.review_reason}`); reviewRequired = true; }

  const veh = vehicleSurtax(key, { asOf: date, description, item });
  if (veh) {
    warnings.push(veh.warning);
    reviewRequired = true;
    if (veh.applied && veh.rate > rate) { rate = veh.rate; si = DATA.vehicles.statutory.instrument; basis = veh.basis; verified = false; }
  }

  if (rate > 0 && excisable) {
    warnings.push('ZITA 2026 Lesson 2 states surtax is suspended on excisable goods; the suspension instrument was not supplied — surtax charged per the schedule, confirm');
    reviewRequired = true;
  }
  const possibleRelief = [];
  const X = DATA.meta.excluded_origins;
  if (rate > 0 && origin && X.codes.includes(String(origin).toUpperCase())) {
    possibleRelief.push({ basis: X.basis, condition: X.rule, applied: false });
    warnings.push(`Origin ${String(origin).toUpperCase()}: no surtax if entered under the trade agreement (${X.basis}) — not applied`);
    reviewRequired = true;
  }

  const deleted = ended.find(e => e.deleted_by);
  return {
    found: !!book || entries.length > 0,
    hsCode: key,
    description: book ? book.description : null,
    surtaxApplicable: rate > 0,
    surtaxRate: rate,
    si,
    basis,
    reason: rate > 0 ? `${rate}% surtax — ${basis}` : null,
    rateSource: rate > 0 ? basis : null,
    verified,
    deletedBy: !hit && deleted ? `${deleted.deleted_by} (from ${deleted.effective_to})` : null,
    warnings,
    reviewRequired,
    possibleRelief,
  };
}

/** Every code with surtax in force on asOf (vehicles excluded: they depend on age). */
function listSurtaxable({ asOf } = {}) {
  const date = asOf || today();
  return Object.entries(DATA.lines)
    .map(([code, es]) => {
      const e = es.filter(x => inForce(x, date)).sort((a, b) => b.rate_pct - a.rate_pct)[0];
      return e && { hsCode: code, description: TARIFF[code] ? TARIFF[code].description : e.printed_description, surtaxRate: e.rate_pct, si: e.instrument, schedule: e.schedule };
    })
    .filter(Boolean)
    .sort((a, b) => b.surtaxRate - a.surtaxRate || a.hsCode.localeCompare(b.hsCode));
}

module.exports = { lookupSurtax, listSurtaxable, meta: () => DATA.meta };
