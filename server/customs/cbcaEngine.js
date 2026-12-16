'use strict';

const { tariff_records } = require('../../data/lunarae_knowledge_base.json');
const { codes: richCodes } = require('../customs-engine/database/tariffCodes.json');

const baseMap = new Map(tariff_records.map(r => [r.hs_code, r]));
const richMap = new Map(richCodes.map(c => [c.hs_code, c]));

const { cbcaStatus, CBCA, THRESHOLD } = require('./cbcaRules');
const BOOK = require('../../data/tariff/zw_tariff.json').lines;
const CBCA_SI = 'SI 35/2024';

/**
 * Consignment Based Conformity Assessment (CBCA) requirement for an HS code — SI 35 of 2024
 * (data/controls/zw_cbca.json via customs/cbcaRules.js; the knowledge-base flags are no longer used).
 *
 * cbcaAlways         — First Schedule (87.01–87.07, 87.16): CBCA whatever the FOB value.
 * cbcaIfAboveUsd1000 — Fourth Schedule: CBCA when the FOB value is MORE than US$1,000.
 *
 * @param {string} hsCode  8-digit HS code
 */
function lookupCbca(hsCode) {
  if (!hsCode) return { found: false, error: 'HS code is required' };
  const key = String(hsCode).replace(/[.\s-]/g, '');
  const base = baseMap.get(key);
  const rich = richMap.get(key);
  const book = BOOK[key];
  if (!base && !rich && !book) return { found: false, hsCode: key, error: `HS code ${key} not found` };

  const st = cbcaStatus(key);
  const cbcaAlways = st.status === 'always';
  const cbcaIfAboveUsd1000 = st.status === 'fob_over_1000';
  const threshold = cbcaIfAboveUsd1000 ? THRESHOLD : null;
  const triggerNote = cbcaAlways
    ? `CBCA required for every consignment — ${st.schedule} of ${CBCA_SI} (heading ${st.entry.slice(0, 2)}.${st.entry.slice(2, 4)})`
    : cbcaIfAboveUsd1000
      ? `CBCA required when the FOB value is more than USD ${THRESHOLD.toLocaleString()} — ${st.schedule} of ${CBCA_SI}`
      : st.excluded ? `Expressly excluded from CBCA by ${CBCA_SI}` : null;

  return {
    found: true,
    hsCode: key,
    description: (rich && rich.description) || (book && book.description) || ((base && base.description) || '').replace(/Page \d+/g, '').replace(/\s+/g, ' ').trim() || null,
    cbcaRequired: cbcaAlways || cbcaIfAboveUsd1000,
    cbcaAlways,
    cbcaIfAboveUsd1000,
    threshold,
    thresholdCurrency: threshold ? 'USD' : null,
    thresholdBasis:    threshold ? 'FOB' : null,
    siReference: CBCA_SI,
    siConfirmed: true,
    schedule: st.schedule,
    scheduleEntry: st.entry,
    triggerNote,
    penalty: (cbcaAlways || cbcaIfAboveUsd1000) ? CBCA.meta.penalty : null,
    notes: (rich && rich.notes) || null,
  };
}

module.exports = { lookupCbca };
