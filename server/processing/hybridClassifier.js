'use strict';

const { evaluate, lookupRules } = require('../customs/customsDecisionEngine');
const { getCache, setCache }    = require('./classificationCache');
const { classify_ai, computeCompositeConfidence } = require('../customs/aiClassifier');

// Confidence convention:
//   staticConf (from customsDecisionEngine/classifier) → [0, 1] scale (e.g. 0.97)
//   finalConf / cached.confidence / result.confidence  → [0, 100] scale (e.g. 97)
// The threshold is stored on the 0-100 scale for backward-compatible cache/output checks.
// staticConf is multiplied by 100 before comparing against this threshold.
const CONFIDENCE_THRESHOLD = 90; // 0-100 scale — AI is called when static confidence < 90%

function publicConfidence(value) {
  const confidence = Number(value || 0);
  return Math.round(Math.min(Math.max(confidence <= 1 ? confidence * 100 : confidence, 0), 100));
}

function staticCandidates(predictions = []) {
  return predictions.slice(0, 5).map(candidate => ({
    hs_code: candidate.hsCode || candidate.hs_code || null,
    hs_description: candidate.description || '',
    confidence: publicConfidence(candidate.confidence),
  }));
}

/**
 * Classify one item: Cache → Customs Decision Engine → AI (when low confidence).
 *
 * Response shape (backward-compatible — additive fields only):
 *   hs_code, duty_rate, cbca_required, licence_required, confidence,
 *   source, tariff, licences, cbca, surtax, reviewRequired, needsAI, fromCache,
 *   hs_description,        [SPRINT 3 — always present]
 *   ai_hs_code,            [SPRINT 3 — when AI called]
 *   ai_reasoning,          [SPRINT 3 — when AI called]
 *   ai_confidence,         [SPRINT 3 — when AI called]
 *   composite_confidence,  [SPRINT 3 — when AI called]
 */
// Result for a code whose rates/controls come from lookupRules (cache hits and AI choices).
function ruleFields(rules) {
  const { tariff = {}, licences = {}, cbca = {}, surtax = {} } = rules || {};
  return {
    duty_rate:        tariff.duty?.general ?? null,
    cbca_required:    !!(cbca.triggered),
    licence_required: !!(licences.importLicenceRequired),
    tariff, licences, cbca, surtax,
    hs_description:   tariff.description || '',
    regulatory_flags: {
      cbca_required: !!(cbca.triggered),
      licence_required: !!(licences.importLicenceRequired),
      surtax_applicable: !!(surtax.surtaxApplicable),
      sadc_treatment: tariff?.sadc || null,
    },
  };
}

async function classifyItem(item = {}, { companyId = null, origin = null, fobFactor = 1 } = {}) {
  const { desc, hs, qty, value, country } = item;
  const lineFob = (Number(value) || 0) * (Number(fobFactor) || 1) || undefined;
  const description = String(desc || '').trim();
  if (!description) {
    return { hs_code: hs || null, confidence: 0, needsAI: false, source: 'none' };
  }

  // ── 1. Cache: the DECISION only. Rates and controls are always looked up fresh ──
  const cached = await getCache(description, companyId);
  if (cached && cached.hs_code && cached.confidence >= CONFIDENCE_THRESHOLD) {
    const rules = await lookupRules(cached.hs_code, { fobValue: lineFob, description, item, origin });
    return {
      hs_code: cached.hs_code, confidence: cached.confidence, source: cached.source,
      ...ruleFields(rules),
      reviewRequired: false, needsAI: false, fromCache: true,
      reasoning: `Previously classified for this company as HS ${cached.hs_code}; rates and controls re-checked for this line`,
      reasons: [], evidence: { classification_basis: ['company_cache'], missing_information: [], corpus_validated: true },
      alternatives: [], static_candidates: [],
    };
  }

  // ── 2. Customs Decision Engine (KB + Learned Reviews + Tariff) ───────────
  let engineResult;
  try {
    engineResult = await evaluate({
      description,
      quantity:   qty         || undefined,
      unitPrice:  (value && qty) ? value / qty : undefined,
      fobValue:   value        || undefined,
      companyId,
    });
  } catch (e) {
    return { hs_code: hs || null, confidence: 0, needsAI: false, source: 'none', error: e.message };
  }

  const staticHsCode   = engineResult.classification?.hsCode     || hs    || null;
  const staticConf     = engineResult.classification?.confidence || 0;
  let   tariff         = engineResult.tariff    || {};
  let   licences       = engineResult.licences  || {};
  let   cbca           = engineResult.cbca      || {};
  let   surtax         = engineResult.surtax    || {};


  // ── 3. AI Classification (when static confidence < threshold) ────────────
  let aiResult = null;
  // staticConf is in [0,1]; CONFIDENCE_THRESHOLD is in [0,100] — scale before comparing
  const needsAI = (staticConf * 100) < CONFIDENCE_THRESHOLD;

  if (needsAI) {
    try {
      aiResult = await classify_ai({
        description,
        context: {
          quantity: qty,
          value,
          country_of_origin: country,
        },
      });
    } catch (e) {
      // Non-fatal — log and continue with static result
      console.warn('[hybridClassifier] AI classify error:', e.message);
    }
  }

  // ── 4. Merge static + AI results ─────────────────────────────────────────
  let finalHsCode   = staticHsCode;
  let finalConf     = publicConfidence(staticConf);
  let source        = engineResult.classification?.learned ? 'learned' : 'engine';
  let aiHsCode      = null;
  let aiReasoning   = null;
  let aiRawConf     = null;
  let compositeConf = null;
  const candidates  = staticCandidates(engineResult.classification?.predictions || []);

  if (aiResult && aiResult.source !== 'static_fallback') {
    finalHsCode   = aiResult.hs_code || staticHsCode;
    aiHsCode      = aiResult.hs_code;
    aiReasoning   = aiResult.reasoning;
    aiRawConf     = aiResult.ai_confidence;
    compositeConf = aiResult.composite_confidence;

    // Composite confidence on a 0-100 scale for backward compatibility
    finalConf = publicConfidence(compositeConf);
    source    = aiResult.source || 'ai';
  } else if (aiResult && aiResult.source === 'static_fallback') {
    // AI tried but failed — use static result, mark source
    source = 'static_fallback';
  }

  // ── 4b. Rates and controls must belong to the FINAL code (D3) ─────────────
  const norm8 = c => String(c || '').replace(/\D/g, '');
  if (finalHsCode && norm8(finalHsCode) !== norm8(staticHsCode)) {
    const rules = await lookupRules(finalHsCode, { fobValue: lineFob, description, item, origin });
    ({ tariff, licences, cbca, surtax } = rules);
  }

  // hs_description: from the final code's tariff line
  const hs_description = tariff.description
    || (norm8(finalHsCode) === norm8(staticHsCode) ? engineResult.classification?.predictions?.[0]?.description : '')
    || '';

  const result = {
    hs_code:             finalHsCode,
    duty_rate:           tariff.duty?.general  ?? null,
    cbca_required:       !!(cbca.triggered),
    licence_required:    !!(licences.importLicenceRequired),
    confidence:          finalConf,
    source,
    tariff,
    licences,
    cbca,
    surtax,
    reviewRequired:      engineResult.reviewRequired || false,
    needsAI:             finalConf < CONFIDENCE_THRESHOLD,
    fromCache:           false,
    hs_description,
    // P2-B: propagate the classification_reviews ID so worksheet line items can be
    // linked back to their review record and receive approved-HS propagation.
    classification_review_id: engineResult.reviewStatus?.id || null,
    // AI-specific fields (null when AI was not called or not available)
    ai_hs_code:          aiHsCode,
    ai_reasoning:        aiReasoning,
    ai_confidence:       aiRawConf,
    composite_confidence: compositeConf,
    // Sprint 4 explanation contract — concise operational evidence only.
    reasoning:            aiResult?.reasoning || `Static tariff candidate selected for: ${description.slice(0, 240)}`,
    reasons:              aiResult?.classification_basis || engineResult.reasons || [],
    evidence:             {
      classification_basis: aiResult?.classification_basis || ['static_tariff_candidate'],
      missing_information:  aiResult?.missing_information || [],
      corpus_validated:     aiResult?.corpus_validated ?? !!finalHsCode,
    },
    alternatives:          aiResult?.alternatives || candidates.slice(1),
    static_candidates:     candidates,
    ai_source:             aiResult?.source || null,
    ai_matches_static:     aiResult?.ai_matches_static ?? null,
    regulatory_flags:      {
      cbca_required: !!(cbca.triggered),
      licence_required: !!(licences.importLicenceRequired),
      surtax_applicable: !!(surtax.surtaxApplicable),
      sadc_treatment: tariff?.sadc || null,
    },
  };

  // Cache the decision for this company (served only at >= CONFIDENCE_THRESHOLD)
  if (finalConf >= 60 && finalHsCode) {
    await setCache(description, { hs_code: finalHsCode, confidence: finalConf, source }, companyId).catch(() => {});
  }

  return result;
}

/**
 * Classify an array of items concurrently (bounded by `concurrency`).
 * Results are returned in the same order as `items`.
 */
async function classifyChunk(items, concurrency = 10, opts = {}) {
  const results = new Array(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await classifyItem(items[i], opts);
      } catch (e) {
        results[i] = { hs_code: items[i].hs || null, confidence: 0, needsAI: false, error: e.message };
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, worker)
  );
  return results;
}

module.exports = { classifyItem, classifyChunk };
