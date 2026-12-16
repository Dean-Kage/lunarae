'use strict';
/**
 * Engine A CBCA service — Consignment Based Conformity Assessment, SI 35 of 2024.
 * Delegates to customs/cbcaRules.js (data/controls/zw_cbca.json) so both engines give the same
 * answer. The old database/cbcaRules.json "always" chapters (22, 24, 27, 93 …) are not from the SI
 * and are no longer used.
 */
const { cbcaStatus, cbcaTriggered, isExemptImporter, CBCA, THRESHOLD } = require('../../customs/cbcaRules');

const _normalise = hsCode => String(hsCode || '').replace(/[\s.\-]/g, '');

/** CBCA needed for this consignment? First Schedule always; Fourth Schedule when FOB > US$1,000. */
function requiresCBCA(hsCode, fobValue) {
  return cbcaTriggered(hsCode, typeof fobValue === 'number' ? fobValue : undefined);
}

function isCBCAAlwaysRequired(hsCode) {
  return cbcaStatus(hsCode).status === 'always';
}

function getCBCAReason(hsCode) {
  const st = cbcaStatus(hsCode);
  if (st.status === 'always') return `Motor vehicles, chassis, bodies and trailers (${st.entry.slice(0, 2)}.${st.entry.slice(2, 4)}) — CBCA irrespective of FOB value (SI 35/2024, First Schedule)`;
  if (st.status === 'fob_over_1000') return `FOB value exceeds USD ${THRESHOLD.toLocaleString()} — SI 35/2024, Fourth Schedule`;
  if (st.excluded) return 'Expressly excluded from CBCA by SI 35/2024';
  return 'Not listed in SI 35/2024 — no CBCA';
}

function getCBCAInfo(hsCode, fobValue) {
  const st = cbcaStatus(hsCode);
  const alwaysRequired = st.status === 'always';
  const required = requiresCBCA(hsCode, fobValue);
  return {
    hs_code:       _normalise(hsCode),
    cbca_required: required,
    cbca_always:   alwaysRequired,
    cbca_listed:   st.status !== 'none',
    schedule:      st.schedule,
    fob_value:     fobValue,
    fob_threshold: THRESHOLD,
    threshold_met: typeof fobValue === 'number' ? fobValue > THRESHOLD : null,
    reason:        required ? getCBCAReason(hsCode) : null,
    si_reference:  'SI 35/2024',
    process:       required ? { certificate: CBCA.meta.certificate } : null,
    penalties:     required ? { no_certificate: CBCA.meta.penalty } : null,
  };
}

function getCBCAThreshold() {
  return { amount: THRESHOLD, currency: 'USD', basis: 'FOB' };
}

/** SI 35/2024: only UN organisations and Diplomatic Missions are exempt. */
function isExempt(importerType) {
  return isExemptImporter(importerType);
}

module.exports = { requiresCBCA, isCBCAAlwaysRequired, getCBCAReason, getCBCAInfo, getCBCAThreshold, isExempt };
