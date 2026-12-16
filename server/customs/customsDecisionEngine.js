'use strict';

const { classify }             = require('./classifier');
const { lookupTariff }         = require('./tariffEngine');
const { lookupLicence }        = require('./licenceEngine');
const { lookupCbca }           = require('./cbcaEngine');
const { lookupSurtax }         = require('./surtaxEngine');
const { validateHsCode }       = require('./validationEngine');
const { reviewClassification } = require('./review/reviewWorkflow');

const ENGINE_VERSION = '4.0.0';

// ── Phase 7H: DB-driven rule helpers ─────────────────────────────────────────
// Lazy-load db so the engine still works if DB is unavailable at startup.
let _db = null;
function getDb() {
  if (!_db) { try { _db = require('../db'); } catch {} }
  return _db;
}

async function queryLearnedClassification(desc) {
  const db = getDb(); if (!db) return null;
  try {
    const [rows] = await db.query(
      `SELECT hs_code, confidence FROM learned_classifications
       WHERE status IN ('active','promoted') AND LOWER(description_pattern) = LOWER(?)
       ORDER BY confidence DESC LIMIT 1`,
      [desc]
    );
    return rows.length > 0 ? rows[0] : null;
  } catch { return null; }
}

async function queryTariffRuleDB(hs) {
  const db = getDb(); if (!db) return null;
  try {
    const [rows] = await db.query(
      `SELECT duty_rate, vat_rate, surtax_rate, cbca_required, licence_required
       FROM tariff_rules WHERE hs_code = ? AND status = 'active' LIMIT 1`,
      [hs]
    );
    return rows.length > 0 ? rows[0] : null;
  } catch { return null; }
}

async function queryLicenceRulesDB(hs) {
  const db = getDb(); if (!db) return null;
  try {
    const [rows] = await db.query(
      `SELECT licence_name, issuing_authority FROM licence_rules
       WHERE hs_code = ? AND status = 'active' AND required = 1 LIMIT 5`,
      [hs]
    );
    return rows;
  } catch { return null; }
}

async function queryCbcaRuleDB(hs) {
  const db = getDb(); if (!db) return null;
  try {
    const [rows] = await db.query(
      `SELECT cbca_required FROM cbca_rules WHERE hs_code = ? AND status = 'active' LIMIT 1`,
      [hs]
    );
    return rows.length > 0 ? rows[0] : null;
  } catch { return null; }
}

// ── Explanation trail ─────────────────────────────────────────────────────────

function buildReasons({
  description, hsCode, confidence, reviewResult,
  tariff, licences, cbca, cbcaTriggered, surtax, validation, fobForCheck,
}) {
  const reasons = [];

  // ── Classification source ──────────────────────────────────────────────────
  if (hsCode) {
    const snippet = description.length > 60
      ? `"${description.slice(0, 60)}…"`
      : `"${description}"`;
    reasons.push(`Keyword match: ${snippet} → HS ${hsCode}`);
  } else {
    reasons.push('Classification: no HS code could be determined from the description provided');
  }

  // ── Approved review learning ───────────────────────────────────────────────
  if (reviewResult.learned) {
    reasons.push(
      `Approved review match: ${Math.round(reviewResult.learned.similarity * 100)}% similar to a` +
      ` previously approved classification — HS ${reviewResult.learned.hsCode} boosted`
    );
  }

  // ── Tariff database source ─────────────────────────────────────────────────
  if (tariff.found) {
    if (tariff.authority) {
      reasons.push(`Curated tariff record: HS ${hsCode} — verified with authority "${tariff.authority}"`);
    } else {
      reasons.push(`Tariff schedule match: HS ${hsCode} found in Zimbabwe tariff schedule`);
    }
  } else if (hsCode) {
    reasons.push(`Warning: HS ${hsCode} not found in tariff database — rates unavailable, manual lookup required`);
  }

  // ── Confidence tier ────────────────────────────────────────────────────────
  const conf = Number(confidence).toFixed(1);
  const tier = confidence >= 95
    ? 'High — auto-approved'
    : confidence >= 80
      ? 'Moderate — advisory review'
      : 'Low — human review required';
  reasons.push(`Classification confidence: ${conf}% (${tier})`);

  if (confidence < 80) {
    reasons.push(
      'Review required: confidence below 80% threshold — human verification needed before processing'
    );
  }

  // ── Duty rates ─────────────────────────────────────────────────────────────
  if (tariff.found) {
    const d = tariff.duty;
    if (d.general != null) {
      let dutyLine = `Import duty: ${d.general}% (general rate)`;
      if (d.sadc   != null) dutyLine += `; SADC preferential: ${d.sadc}%`;
      if (d.comesa != null) dutyLine += `; COMESA preferential: ${d.comesa}%`;
      reasons.push(dutyLine);
    } else {
      reasons.push('Import duty: not recorded — verify against current tariff schedule');
    }

    if (tariff.vat.applicable) {
      reasons.push(`VAT: ${tariff.vat.rate}%`);
    } else {
      reasons.push('VAT: exempt (zero-rated or not applicable)');
    }

    if (tariff.excise.applicable) {
      reasons.push(`Excise duty: ${tariff.excise.rate}%`);
    }
  }

  // ── Surtax ─────────────────────────────────────────────────────────────────
  if (surtax.found) {
    if (surtax.surtaxApplicable) {
      reasons.push(`Surtax: ${surtax.surtaxRate}% — ${surtax.basis}`);
    } else {
      reasons.push(surtax.reason || 'Surtax: not applicable to this HS code');
    }
  }

  // ── CBCA ───────────────────────────────────────────────────────────────────
  if (cbca.found) {
    if (cbcaTriggered) {
      if (cbca.cbcaAlways) {
        reasons.push(
          `CBCA required: mandatory for all shipments of this commodity (${cbca.siReference})`
        );
      } else {
        const fobStr = fobForCheck != null
          ? `USD ${Number(fobForCheck).toLocaleString()}`
          : 'value provided';
        reasons.push(
          `CBCA triggered: FOB ${fobStr} > threshold USD ${Number(cbca.threshold || 1000).toLocaleString()} (${cbca.siReference})`
        );
      }
    } else if (cbca.cbcaIfAboveUsd1000) {
      reasons.push(
        `CBCA: applicable if FOB value > USD ${Number(cbca.threshold || 1000).toLocaleString()} — not triggered at current value`
      );
    } else {
      reasons.push('CBCA: not required for this HS code');
    }
  }

  // ── Licences ───────────────────────────────────────────────────────────────
  if (licences.found) {
    const siProhibitions = licences.prohibitions || [];
    if (licences.prohibited && !siProhibitions.length) {
      reasons.push(
        'PROHIBITED: importation of this commodity is prohibited under Zimbabwe customs law'
      );
    }
    siProhibitions.forEach(p => {
      const label = p.status === 'prohibited' ? 'PROHIBITED' : p.status === 'prohibited_unless_permit' ? 'PROHIBITED unless permit' : 'Check';
      reasons.push(`${label} (${p.basis}): ${p.detail}`);
    });
    if (!licences.prohibited) {
      if (licences.importLicenceRequired) {
        const authority = licences.issuingAuthority || 'relevant authority';
        const type      = licences.licenceType       || 'permit';
        const src       = licences.licenceSource ? ` (${licences.licenceSource}${licences.licencePage ? `, p.${licences.licencePage}` : ''})` : (licences.siReference ? ` (${licences.siReference})` : '');
        reasons.push(`Import licence required: ${type} from ${authority}${src}`);
      } else if (licences.importLicenceLikely) {
        reasons.push(`Import licence likely: ${licences.notes}`);
      } else {
        reasons.push('Import licence: not required');
      }
    }
    (licences.suspensions || []).forEach(s => {
      reasons.push(`Possible duty suspension ${s.id} (${s.basis})${s.effective_rate_pct != null ? ` at ${s.effective_rate_pct}%` : ''} — not applied; requires: ${s.condition}`);
    });

    if (licences.restricted && !licences.prohibited) {
      const detail = licences.notes || tariff.restrictionReason || 'see applicable regulations';
      reasons.push(`Restricted goods: ${detail}`);
    }
  }

  // ── Validation warnings ────────────────────────────────────────────────────
  if (validation.warnings && validation.warnings.length > 0) {
    validation.warnings.forEach(w => reasons.push(`Validation warning: ${w}`));
  }

  // ── SI references summary ──────────────────────────────────────────────────
  const siSummary = [
    ...(tariff.siReferences || []),
    licences.siReference,
    cbca.siReference,
    surtax.si,
  ].filter(Boolean);
  const uniqueSi = [...new Set(siSummary)].sort();
  if (uniqueSi.length > 0) {
    reasons.push(`Applicable legislation: ${uniqueSi.join(', ')}`);
  }

  return reasons;
}

// ── Tariff + controls for one HS code ─────────────────────────────────────────
/**
 * Rates and controls for a specific HS code, evaluated fresh for this line's value.
 * Used by evaluate() and by the hybrid classifier whenever the final code differs from
 * the engine's suggestion (AI choice or cached decision), so code and rates always match.
 */
async function lookupRules(hsCode, { fobValue, cifValue, asOf, description, item, origin } = {}) {
  const tariff   = hsCode ? lookupTariff(hsCode, { asOf }) : { found: false, hsCode: null };
  const licences = hsCode ? lookupLicence(hsCode, { asOf, description, item }) : { found: false, hsCode: null };
  const cbcaBase = hsCode ? lookupCbca(hsCode)    : { found: false, hsCode: null };
  const surtax   = hsCode ? lookupSurtax(hsCode, { asOf, description, item, origin, excisable: !!(tariff.excise && tariff.excise.applicable) }) : { found: false, hsCode: null };
  const validation = hsCode
    ? validateHsCode(hsCode)
    : {
        valid:       false,
        hsCode:      null,
        description: null,
        warnings:    ['No HS code could be determined — classification confidence too low or description insufficient'],
        summary: {
          dutyPresent: false, vatPresent: false, licenceRulesPresent: false,
          cbcaRulesPresent: false, siReferencesPresent: false, prohibited: false, restricted: false,
        },
      };

  // ── CBCA trigger (this line's value, never a cached one) ──────────────────
  const fobForCheck   = fobValue ?? cifValue ?? null;
  // SI 35/2024 s5: FOB value of MORE than US$1,000
  const cbcaTriggered = !!(cbcaBase.cbcaAlways ||
    (cbcaBase.cbcaIfAboveUsd1000 &&
     fobForCheck != null          &&
     fobForCheck > (cbcaBase.threshold || 1000)));
  const cbca = { ...cbcaBase, triggered: cbcaTriggered };

  // ── Phase 7H: DB-driven rule overrides (tariff/licence/cbca) ─────────────
  if (hsCode) {
    try {
      const [dbTariff, dbLicRows, dbCbca] = await Promise.all([
        queryTariffRuleDB(hsCode),
        queryLicenceRulesDB(hsCode),
        queryCbcaRuleDB(hsCode),
      ]);
      if (dbTariff) {
        if (!tariff.duty) tariff.duty = {};
        tariff.duty.general = Number(dbTariff.duty_rate);
        tariff.duty.source = { rateSource: 'tariff_rules (admin override)', instrument: null, page: null, needsReview: false };
        if (dbTariff.cbca_required)    cbca.triggered = true;
        if (dbTariff.licence_required) licences.importLicenceRequired = true;
        tariff._dbSource = true;
      }
      if (dbLicRows && dbLicRows.length > 0) {
        licences.importLicenceRequired = true;
        licences._dbLicences = dbLicRows;
      }
      if (dbCbca && dbCbca.cbca_required) {
        cbca.triggered = true;
        cbca._dbSource = true;
      }
    } catch { /* DB unavailable — use existing engine results */ }
  }
  return { tariff, licences, cbca, cbcaTriggered: cbca.triggered, surtax, validation, fobForCheck };
}

// ── Main evaluate function ────────────────────────────────────────────────────

/**
 * Single-entry-point for all customs intelligence.
 *
 * Calls: classifier → reviewWorkflow → tariffEngine → licenceEngine
 *        → cbcaEngine → surtaxEngine → validationEngine
 *
 * All sync engines are called after reviewClassification resolves.
 *
 * @param {object} input
 * @param {string}  input.description   — goods description (required)
 * @param {number} [input.quantity]
 * @param {number} [input.unitPrice]     — per-unit USD
 * @param {number} [input.cifValue]      — CIF value USD (used as FOB fallback for CBCA)
 * @param {number} [input.fobValue]      — FOB value USD (primary CBCA check)
 * @param {string} [input.country]       — origin country code
 * @param {string} [input.importerType]  — 'private' | 'commercial' | 'diplomatic'
 * @returns {Promise<object>}
 */
async function evaluate({
  description,
  quantity,
  unitPrice,
  cifValue,
  fobValue,
  country,
  importerType,
  companyId,
} = {}) {

  if (!description || !String(description).trim()) {
    return {
      error: 'description is required',
      reviewRequired: true,
      meta: { evaluatedAt: new Date().toISOString(), engineVersion: ENGINE_VERSION },
    };
  }

  const desc = String(description).trim();

  // ── Phase 7H Step 0: Learned classifications (highest priority) ───────────
  let learnedOverride = null;
  try { learnedOverride = await queryLearnedClassification(desc); } catch {}

  // ── Step 1: Review-aware classification ───────────────────────────────────
  // reviewClassification runs classify(), applies learned boosts from approved
  // reviews, routes to the correct tier, and persists the result to the DB.
  let reviewResult;
  try {
    reviewResult = await reviewClassification(desc, { companyId: companyId || null });
  } catch (dbErr) {
    // DB unavailable — fall back to plain classify() with no persistence
    console.warn('[decisionEngine] Review workflow DB unavailable:', dbErr.message);
    const raw = classify({ description: desc, quantity, unitPrice, country });
    const top = raw[0] || {};
    const c   = top.confidence || 0;
    reviewResult = {
      id:          null,
      status:      null,
      tier:        c >= 95 ? 'auto' : c >= 80 ? 'warning' : 'review_required',
      suggestedHs: top.hsCode   || null,
      confidence:  c,
      predictions: raw.slice(0, 5),
      learned:     null,
      thresholds:  { autoApprove: 95, warning: 80 },
    };
  }

  // Apply learned override if it beats the review result confidence
  if (learnedOverride && learnedOverride.hs_code &&
      (learnedOverride.confidence || 0) >= 75 &&
      (learnedOverride.confidence || 0) > (reviewResult.confidence || 0)) {
    reviewResult.suggestedHs  = learnedOverride.hs_code;
    reviewResult.confidence   = learnedOverride.confidence;
    reviewResult._learnedDbSource = true;
  }

  const hsCode        = reviewResult.suggestedHs;
  const confidence    = reviewResult.confidence || 0;
  const reviewRequired = confidence < 80;

  const { tariff, licences, cbca, cbcaTriggered, surtax, validation, fobForCheck } =
    await lookupRules(hsCode, { fobValue, cifValue, description: desc });

  // ── Collect all SI references across all engines ──────────────────────────
  const siSet = new Set();
  (tariff.siReferences             || []).forEach(s => s && siSet.add(s));
  (licences.allSiReferences        || []).forEach(s => s && siSet.add(s));
  (validation.summary?.siReferences || []).forEach(s => s && siSet.add(s));
  if (licences.siReference) siSet.add(licences.siReference);
  if (cbca.siReference)     siSet.add(cbca.siReference);
  if (surtax.si)            siSet.add(surtax.si);
  const allSiReferences = [...siSet].filter(Boolean).sort();

  // Unique issuing authorities
  const authSet = new Set();
  if (tariff.authority)          authSet.add(tariff.authority);
  if (licences.issuingAuthority) authSet.add(licences.issuingAuthority);
  const authorities = [...authSet].filter(Boolean);

  // ── Explanation trail ──────────────────────────────────────────────────────
  const reasons = buildReasons({
    description: desc, hsCode, confidence, reviewResult,
    tariff, licences, cbca, cbcaTriggered, surtax, validation, fobForCheck,
  });

  // ── Final output ───────────────────────────────────────────────────────────
  return {
    classification: {
      hsCode,
      confidence,
      predictions:   reviewResult.predictions,
      reasons,
      reviewRequired,
      reviewId:      reviewResult.id,
      learned:       reviewResult.learned,
    },
    tariff,
    licences,
    cbca,
    surtax,
    validation,
    references: {
      allSiReferences,
      authorities,
    },
    reviewStatus: {
      tier:   reviewResult.tier,
      status: reviewResult.status,
      id:     reviewResult.id,
    },
    reviewRequired,
    meta: {
      evaluatedAt:  new Date().toISOString(),
      description:  desc,
      quantity:     quantity     ?? null,
      unitPrice:    unitPrice    ?? null,
      cifValue:     cifValue     ?? null,
      fobValue:     fobValue     ?? null,
      country:      country      ?? null,
      importerType: importerType ?? null,
      engineVersion: ENGINE_VERSION,
    },
  };
}

module.exports = { evaluate, lookupRules };
