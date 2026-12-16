'use strict';
/**
 * Import controls from the Statutory Instruments supplied by the owner
 * (data/controls/zw_controls.json, built by server/scripts/controls/build_controls.py).
 *
 * Every result cites instrument + section/schedule (+ PDF page for licence entries) and
 * respects effective dates via `asOf`. Duty suspensions are returned as POSSIBLE relief only:
 * each one depends on importer approval and conditions Lunarae cannot verify, so they are
 * never applied to the duty calculation.
 */
const path = require('path');
const DATA_FILE = path.join(__dirname, '../../data/controls/zw_controls.json');
const data = require(DATA_FILE);

const norm = c => String(c || '').replace(/\D/g, '');
const today = () => new Date().toISOString().slice(0, 10);
const inForce = (from, to, asOf) => (!from || asOf >= from) && (!to || asOf <= to);
const lc = s => ` ${String(s || '').toLowerCase()} `;
const hasAny = (text, words) => (words || []).find(w => text.includes(w.toLowerCase()));

const SECOND_HAND = /\b(second[\s-]?hand|used|pre[\s-]?owned|worn|ex[\s-]?japan|reconditioned)\b/i;
const NEW_GOODS   = /\bbrand[\s-]?new\b|\bnew\b/i;

// Licence entries indexed by match prefix (8, 6 or 4 digits)
const LIC = data.import_licence;
const licenceRequiredEntries = LIC.entries.filter(e => ['ok', 'printed_irregularly', 'subheading_split_in_tariff'].includes(e.status));
const medicineEntries = LIC.entries.filter(e => e.status === 'medicine_by_name');

function findLicenceEntry(code) {
  // most specific match wins
  return licenceRequiredEntries
    .filter(e => code.startsWith(e.match) && !(e.exclude || []).includes(code))
    .sort((a, b) => b.match.length - a.match.length)[0] || null;
}

function cite(instrument, part, extra) { return [instrument, part, extra].filter(Boolean).join(', '); }

/** Year of manufacture stated on the line (e.g. "2012 Toyota Hilux"), if any. */
function statedYear(description, item = {}) {
  if (item.year_of_manufacture) return Number(item.year_of_manufacture);
  const m = String(description || '').match(/\b(19[5-9]\d|20[0-4]\d)\b/);
  return m ? Number(m[1]) : null;
}

/**
 * @param {string} hsCode
 * @param {object} [opts]
 * @param {string} [opts.asOf]        YYYY-MM-DD (default today)
 * @param {string} [opts.description] goods description on the line (for described rules)
 * @param {object} [opts.item]        raw line (year_of_manufacture, condition) when available
 */
function getControls(hsCode, { asOf = today(), description = '', item = {} } = {}) {
  const code = norm(hsCode);
  const text = lc(description);
  const out = {
    hsCode: code, asOf,
    importLicence: { required: false, likely: false, basis: null, page: null, authority: null, fee: null, note: null },
    exportLicence: { required: false, basis: null },
    prohibitions: [],
    suspensions: [],
    surtaxDeleted: null,
    foreignCurrencyDuty: null,
    warnings: [],
    reviewRequired: false,
  };
  if (!code) return out;

  // ── Import licence: SI 59/2026 First Schedule Part I ─────────────────────
  if (asOf >= LIC.effective_from) {
    const fee = [...LIC.fees].filter(f => asOf >= f.from).pop() || null;
    const e = findLicenceEntry(code);
    const base = { authority: LIC.authority, fee: fee && { import_usd: fee.import_usd, instrument: fee.instrument } };
    if (e) {
      Object.assign(out.importLicence, base, {
        required: true,
        basis: cite(LIC.instrument, LIC.schedule, `tariff code ${e.printed}`), page: e.page,
        note: e.note || null,
      });
    } else if (medicineEntries.some(x => code.startsWith(x.match)) && hasAny(text, LIC.listed_medicines.keywords)) {
      const m = medicineEntries.find(x => code.startsWith(x.match));
      const word = hasAny(text, LIC.listed_medicines.keywords).trim();
      Object.assign(out.importLicence, base, {
        likely: true, basis: cite(LIC.instrument, LIC.schedule, 'listed medicines'), page: m && m.page,
        note: `"${word}" is a medicine listed in ${LIC.instrument} (p.${m.page}); confirm the product, strength and form against the SI and its printed exclusions (${LIC.listed_medicines.exclusions_printed.join('; ')})`,
      });
      out.warnings.push(`Import licence likely: ${out.importLicence.note}`);
      out.reviewRequired = true;
    } else {
      const d = LIC.described_items.find(i => i.keywords && hasAny(text, i.keywords));
      if (d) {
        Object.assign(out.importLicence, base, {
          likely: true, basis: cite(LIC.instrument, LIC.schedule, d.item),
          note: `"${d.item}" requires an import licence under ${LIC.instrument}; confirm the goods fall within it`,
        });
        out.warnings.push(`Import licence likely: ${out.importLicence.note}`);
        out.reviewRequired = true;
      }
    }
  }

  // ── Export licence: SI 59/2026 First Schedule Part II ────────────────────
  const EX = data.export_licence;
  if (asOf >= EX.effective_from) {
    const x = EX.items.find(i => (i.match_prefixes || []).some(p => code.startsWith(p)));
    if (x) out.exportLicence = { required: true, basis: cite(EX.instrument, EX.schedule, x.item) };
  }

  // ── Prohibitions ──────────────────────────────────────────────────────────
  for (const p of data.prohibitions) {
    if (!inForce(p.effective_from, p.effective_to, asOf)) continue;
    const where = cite(p.instrument, `s${p.section}`);

    if (p.id === 'used_vehicle_age') {
      if (!p.codes.some(c => code.startsWith(c.match))) continue;
      const secondHand = SECOND_HAND.test(description) || /used|second/i.test(item.condition || '');
      const isNew = !secondHand && NEW_GOODS.test(description);
      if (isNew) continue;
      const year = statedYear(description, item);
      const age  = year ? Number(asOf.slice(0, 4)) - year : null;
      if (secondHand && age != null && age >= p.max_age_years) {
        out.prohibitions.push({ id: p.id, status: 'prohibited', basis: where, rule: p.rule, consequence: p.consequence, exceptions: p.exceptions,
          detail: `Second-hand, manufactured ${year} (${age} years): at or above the ${p.max_age_years}-year limit` });
      } else {
        out.prohibitions.push({ id: p.id, status: 'check', basis: where, rule: p.rule, exceptions: p.exceptions,
          detail: secondHand
            ? (age != null ? `Second-hand, manufactured ${year} (${age} years): under the limit — confirm date of manufacture` : 'Second-hand: confirm date of manufacture (10-year limit)')
            : 'Confirm whether the vehicle is new or second-hand and its date of manufacture (10-year limit for second-hand vehicles)' });
      }
    }

    if (p.id === 'second_hand_clothing') {
      const byCode = (p.match_prefixes || []).some(pre => code.startsWith(pre));
      const byWords = hasAny(text, p.keywords);
      if (!byCode && !byWords) continue;
      out.prohibitions.push({ id: p.id, status: 'prohibited_unless_permit', basis: where, rule: p.rule,
        detail: byCode ? 'Tariff heading 63.09 covers worn clothing' : `Description mentions "${byWords.trim()}"`,
        permit: 'Charitable-purposes permit from the Secretary for Industry and Commerce' });
    }

    if (p.id === 'second_hand_undergarments') {
      const w = hasAny(text, p.keywords);
      const secondHand = SECOND_HAND.test(description) || code.startsWith('6309');
      if (!w || !secondHand) continue;
      out.prohibitions.push({ id: p.id, status: 'prohibited', basis: where, rule: p.rule, detail: `Second-hand "${w.trim()}"` });
    }
  }
  if (out.prohibitions.length) {
    out.reviewRequired = true;
    for (const p of out.prohibitions) {
      out.warnings.push(p.status === 'check' ? `Check (${p.basis}): ${p.detail}` : `${p.status === 'prohibited' ? 'PROHIBITED' : 'Prohibited unless permit'} (${p.basis}): ${p.detail}`);
    }
  }

  // ── Duty suspensions: possible relief only, never applied ────────────────
  for (const s of data.suspensions) {
    if (!inForce(s.effective_from, s.effective_to, asOf)) continue;
    let rate = null, hit = false;
    if (s.rates && s.rates[code] != null) { hit = true; rate = s.rates[code]; }
    if ((s.codes_added || []).includes(code)) hit = true;
    if (!hit) continue;
    out.suspensions.push({ id: s.id, title: s.title, basis: s.instrument, effective_rate_pct: rate, condition: s.condition, applied: false });
  }

  // ── Surtax deletions (SI 84/2026) ────────────────────────────────────────
  const SD = data.surtax_deletions;
  if (SD.codes.includes(code) && asOf >= SD.effective_from) out.surtaxDeleted = { basis: SD.instrument, from: SD.effective_from };

  const fc = data.foreign_currency_duty.find(f => f.code === code && asOf >= f.effective_from);
  if (fc) out.foreignCurrencyDuty = { basis: fc.instrument, note: fc.note };

  return out;
}

module.exports = { getControls, meta: () => data.meta, DATA_FILE };
