'use strict';
/**
 * Authoritative Zimbabwe tariff source (First Schedule).
 *
 * Built from SI 203 of 2022 (Customs and Excise (Tariff) Notice, 2022, consolidated
 * copy supplied by the owner) plus SI 162 of 2024 and SI 195 of 2026, by
 * server/scripts/tariff/*. Every line carries its source instrument and page.
 * Lines whose rate could not be read from the book carry needs_review=true and,
 * where possible, the knowledge-base value marked rate_source='knowledge_base_unverified'.
 *
 * Duty shapes (pct = % of customs value):
 *   ad_valorem   { pct }
 *   compound     { pct, amount_usd, per }   pct of value PLUS amount per unit
 *   alternative  { pct, amount_usd, per }   printed as "X% or US$Y/unit"; the choice rule
 *                                           is not stated on the line, so it is never applied
 *                                           automatically (needs confirmation)
 *   specific     { amount_usd, per }
 *   missing      no rate available
 * excise: true when the line is printed with "+ Excise" (the excise rate itself is not in this schedule).
 */
const path = require('path');
const fs   = require('fs');

const DATA_FILE = path.join(__dirname, '..', '..', 'data', 'tariff', 'zw_tariff.json');

let _data = null;
function load() {
  if (_data) return _data;
  if (!fs.existsSync(DATA_FILE)) {
    _data = { meta: null, lines: {} };
    return _data;
  }
  _data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  return _data;
}

const norm = hs => String(hs || '').replace(/[^0-9]/g, '');

/**
 * Duty in force on `asOf` (YYYY-MM-DD; default: today). Amendments with a later
 * effective date are rolled back to the rate they replaced.
 */
function dutyAsOf(line, asOf) {
  let duty = line.duty, source = line.source;
  const ams = [...(line.amendments || [])].filter(a => a.new).sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)));
  for (const a of ams) {
    if (asOf && a.effective_from && a.effective_from > asOf) {
      duty = a.previous; source = a.previous_source || source;
    }
  }
  return { duty, source };
}

/**
 * @param {string} hsCode 8-digit code (dots allowed)
 * @param {{asOf?: string}} [opts]
 * @returns {null | object}
 */
function getLine(hsCode, opts = {}) {
  const line = load().lines[norm(hsCode)];
  if (!line) return null;
  const asOf = opts.asOf || new Date().toISOString().slice(0, 10);
  const { duty, source } = dutyAsOf(line, asOf);
  return {
    hsCode: line.hs_code,
    hsDisplay: line.hs_display,
    chapter: line.chapter,
    heading: line.heading,
    headingText: line.heading_text,
    path: line.path || [],
    description: line.description,
    fullDescription: line.full_description || line.description,
    duty,
    rateSource: line.rate_source,
    source,
    needsReview: !!line.needs_review,
    reviewReason: line.review_reason || null,
    amendments: (line.amendments || []).map(a => ({
      instrument: a.instrument, title: a.title, effectiveFrom: a.effective_from, note: a.note || null,
    })),
  };
}

/** Percentage part of the duty (0-100), or null when the line has no ad valorem component. */
function adValoremPct(duty) {
  if (!duty) return null;
  if (duty.kind === 'ad_valorem' || duty.kind === 'compound' || duty.kind === 'alternative') return Number(duty.pct);
  if (duty.kind === 'specific') return 0;
  return null;
}

function meta() { return load().meta; }
function size() { return Object.keys(load().lines).length; }

module.exports = { getLine, adValoremPct, meta, size, DATA_FILE };
