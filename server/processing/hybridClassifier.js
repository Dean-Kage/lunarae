'use strict';

const { evaluate }              = require('../customs/customsDecisionEngine');
const { getCache, setCache }    = require('./classificationCache');

const CONFIDENCE_THRESHOLD = 90; // below this → mark needsAI (for admin analytics, not blocking)

/**
 * Classify one item: Cache → Customs Decision Engine.
 * Does NOT call the AI — the route returns needsAI=true items for
 * caller to batch-upgrade if desired.
 */
async function classifyItem({ desc, hs, qty, value }) {
  const description = String(desc || '').trim();
  if (!description) {
    return { hs_code: hs || null, confidence: 0, needsAI: true, source: 'none' };
  }

  // ── 1. Cache ─────────────────────────────────────────────────────────────
  const cached = await getCache(description);
  if (cached && cached.confidence >= CONFIDENCE_THRESHOLD) {
    return { ...cached, fromCache: true, needsAI: false };
  }

  // ── 2. Customs Decision Engine (KB + Learned Reviews + Tariff) ───────────
  let engineResult;
  try {
    engineResult = await evaluate({
      description,
      quantity:   qty         || undefined,
      unitPrice:  (value && qty) ? value / qty : undefined,
      fobValue:   value        || undefined,
    });
  } catch (e) {
    return { hs_code: hs || null, confidence: 0, needsAI: true, source: 'none', error: e.message };
  }

  const hsCode     = engineResult.classification?.hsCode     || hs    || null;
  const confidence = engineResult.classification?.confidence || 0;
  const tariff     = engineResult.tariff    || {};
  const licences   = engineResult.licences  || {};
  const cbca       = engineResult.cbca      || {};
  const surtax     = engineResult.surtax    || {};

  const result = {
    hs_code:          hsCode,
    duty_rate:        tariff.duty?.general  ?? null,
    cbca_required:    !!(cbca.triggered),
    licence_required: !!(licences.importLicenceRequired),
    confidence,
    source:           engineResult.classification?.learned ? 'learned' : 'engine',
    tariff,
    licences,
    cbca,
    surtax,
    reviewRequired:   engineResult.reviewRequired || false,
    needsAI:          confidence < CONFIDENCE_THRESHOLD,
    fromCache:        false,
  };

  // Cache entries with reasonable confidence to avoid re-running engine
  if (confidence >= 60 && hsCode) {
    await setCache(description, result);
  }

  return result;
}

/**
 * Classify an array of items concurrently (bounded by `concurrency`).
 * Results are returned in the same order as `items`.
 */
async function classifyChunk(items, concurrency = 10) {
  const results = new Array(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await classifyItem(items[i]);
      } catch (e) {
        results[i] = { hs_code: items[i].hs || null, confidence: 0, needsAI: true, error: e.message };
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, worker)
  );
  return results;
}

module.exports = { classifyItem, classifyChunk };
