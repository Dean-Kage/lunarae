'use strict';

const { tariff_records } = require('../../data/lunarae_knowledge_base.json');
const { codes: richCodes } = require('../customs-engine/database/tariffCodes.json');
const tariffSource = require('./tariffSource');
const { getControls } = require('./controlsSource');

const baseMap = new Map(tariff_records.map(r => [r.hs_code, r]));
const richMap = new Map(richCodes.map(c => [c.hs_code, c]));

// Industry & Commerce import licences come from SI 59/2026 (First Schedule replaced in full;
// SI 122/2017 and the earlier OGIL notices were repealed by its Fourth Schedule).
const COMMERCE_AUTHORITY = /industry\s*&?\s*(and)?\s*commerce/i;
// Knowledge-base "licence" flags that are really CBCA (pre-shipment inspection), not licences.
const CBCA_AUTHORITY = /CBCA/i;

/**
 * Licence requirements and prohibitions for one HS code.
 *
 * @param {string} hsCode  8-digit HS code
 * @param {object} [opts]  { asOf, description, item } — description lets described rules
 *                         (school uniforms, listed medicines, used vehicles/clothing) be checked
 */
function lookupLicence(hsCode, { asOf, description = '', item = {} } = {}) {
  if (!hsCode) return { found: false, error: 'HS code is required' };

  const key = String(hsCode).replace(/[.\s-]/g, '');
  const base = baseMap.get(key);
  const rich = richMap.get(key);
  const book = tariffSource.getLine(key);

  if (!base && !rich && !book) {
    return { found: false, hsCode: key, error: `HS code ${key} not found` };
  }

  const r = base || {};
  const e = rich || {};
  const controls = getControls(key, { asOf, description, item });
  const siInForce = controls.asOf >= '2026-03-25';

  // ── Previous (knowledge base / Engine A) values, kept for transparency ──
  const kbImport = e.import_licence_required != null ? e.import_licence_required : (r.import_licence_required || false);
  const kbAuthority = e.authority || r.authority || null;
  const kbSiRefs = e.si_references && e.si_references.length > 0 ? e.si_references : (r.si_reference ? [r.si_reference] : []);

  // ── Import licence ──
  let importRequired, licenceType = null, issuingAuthority = null, siReference = null, licenceSource;
  const otherPermits = [];
  if (siInForce) {
    importRequired = controls.importLicence.required;
    if (importRequired) {
      licenceType = 'Import Licence'; issuingAuthority = controls.importLicence.authority;
      siReference = 'SI 59/2026'; licenceSource = controls.importLicence.basis;
    }
    // Permits from other authorities are outside SI 59/2026; their instruments were not
    // supplied, so they are kept from the knowledge base and labelled unverified.
    if (kbImport && kbAuthority && !COMMERCE_AUTHORITY.test(kbAuthority) && !CBCA_AUTHORITY.test(kbAuthority)) {
      otherPermits.push({ authority: kbAuthority, basis: kbSiRefs.join(' | ') || null, source: 'knowledge base (instrument not supplied — unverified)' });
    }
    if (!importRequired && otherPermits.length) {
      importRequired = true; licenceType = 'Import Permit'; issuingAuthority = otherPermits[0].authority;
      siReference = otherPermits[0].basis; licenceSource = otherPermits[0].source;
    }
  } else {
    importRequired = kbImport;
    issuingAuthority = kbAuthority;
    siReference = kbSiRefs[0] || null;
    licenceSource = 'knowledge base';
    if (importRequired && kbAuthority) licenceType = 'Import Permit';
  }

  const exportRequired = siInForce
    ? controls.exportLicence.required
    : (e.export_licence_required != null ? e.export_licence_required : (r.export_licence_required || false));

  // ── Prohibitions / restrictions ──
  const prohibitedBySi = controls.prohibitions.some(p => p.status === 'prohibited');
  const restrictedBySi = controls.prohibitions.some(p => p.status === 'check' || p.status === 'prohibited_unless_permit');
  const siCoversProhibition = controls.prohibitions.length > 0;
  const prohibited = siCoversProhibition ? prohibitedBySi : !!(e.prohibited || r.prohibited);
  const restricted = siCoversProhibition ? restrictedBySi && !prohibitedBySi : !!e.restricted;

  return {
    found: true,
    hsCode: key,
    description: (book && book.fullDescription) || e.description || (r.description || '').replace(/Page \d+/g, '').replace(/\s+/g, ' ').trim() || null,

    importLicenceRequired: !!importRequired,
    importLicenceLikely:   !importRequired && controls.importLicence.likely,
    exportLicenceRequired: !!exportRequired,
    licenceRequired: !!(importRequired || exportRequired),

    licenceType,
    issuingAuthority,
    licenceSource: licenceSource || null,
    licencePage:   controls.importLicence.page,
    licenceFee:    controls.importLicence.fee,
    otherPermits,

    siReference,
    allSiReferences: siInForce ? [...new Set([siReference, ...controls.prohibitions.map(p => p.basis)].filter(Boolean))] : kbSiRefs,

    restricted,
    prohibited,
    prohibitions: controls.prohibitions,
    suspensions:  controls.suspensions,
    foreignCurrencyDuty: controls.foreignCurrencyDuty,
    warnings:     controls.warnings,
    reviewRequired: controls.reviewRequired,

    previous: { importLicenceRequired: kbImport, authority: kbAuthority, siReferences: kbSiRefs },

    notes: controls.importLicence.note || e.restriction_reason || e.notes || null,
  };
}

module.exports = { lookupLicence };
