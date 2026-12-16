'use strict';

const { classify } = require('../classifier');
const reviewStore  = require('./reviewStore');

// Confidence convention: classifier returns [0, 1] (e.g. 0.97).
// These thresholds use the same [0, 1] scale.
// Display as percentages where needed: (confidence * 100).toFixed(0) + '%'
const CONFIDENCE_AUTO_APPROVE = 0.95; // >= 0.95 → auto-approved, stored immediately
const CONFIDENCE_WARNING      = 0.80; // 0.80–0.94 → pending_warning (low risk, needs sign-off)
                                      // < 0.80   → pending_review (human decision required)

// ── Controlled learning gate ───────────────────────────────────────────────────
// A description pattern only becomes a learning signal after MIN_LEARNING_APPROVALS
// independent approved feedback records exist for it. This prevents a single reviewer
// from corrupting live classification behaviour.
// Default: 3 (matches the adaptive confidence threshold in learningRoutes.js).
// Override via environment: LEARNING_MIN_APPROVALS=5
const MIN_LEARNING_APPROVALS = Math.max(1, parseInt(process.env.LEARNING_MIN_APPROVALS || '3'));

// ── Learning cache ─────────────────────────────────────────────────────────────
// Populated from threshold-filtered classification_feedback — only patterns with
// sufficient independent approvals are loaded. Human decisions accumulate as
// evidence; they do not immediately alter live classification.

let _cache    = [];
let _cacheTs  = 0;
const CACHE_TTL = 5 * 60 * 1000;

async function _refreshCache() {
  try {
    _cache   = await reviewStore.getEligibleLearningPatterns(MIN_LEARNING_APPROVALS);
    _cacheTs = Date.now();
  } catch {
    // DB unavailable — keep stale cache rather than breaking classification
  }
}

// ── Similarity ────────────────────────────────────────────────────────────────

function _tokens(text) {
  return new Set(
    (text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean)
  );
}

// Sørensen–Dice coefficient over token sets
function _dice(a, b) {
  const setA = _tokens(a);
  const setB = _tokens(b);
  if (setA.size + setB.size === 0) return 0;
  let common = 0;
  for (const t of setA) { if (setB.has(t)) common++; }
  return (2 * common) / (setA.size + setB.size);
}

// Find the best approved review for this description (threshold: 0.75 Dice)
function _findLearned(description) {
  let best = null;
  for (const review of _cache) {
    const sim = _dice(description, review.description);
    if (sim >= 0.75 && (!best || sim > best.similarity)) {
      best = { hsCode: review.approved_hs, similarity: sim };
    }
  }
  return best;
}

// Inject or boost a learned HS code inside the predictions array
function _applyLearning(predictions, learned) {
  if (!learned) return predictions;

  const result = predictions.map(p => {
    if (p.hsCode === learned.hsCode) {
      return {
        ...p,
        // Boost by up to +0.20 (20 percentage points), capped at 1.0. Scale is [0,1].
        confidence:   Math.min(1.0, p.confidence + learned.similarity * 0.20),
        learnedBoost: true,
      };
    }
    return p;
  });

  if (!result.some(p => p.hsCode === learned.hsCode)) {
    result.push({
      hsCode:       learned.hsCode,
      description:  '(learned from approved review)',
      // Learned-only entry: cap at 0.90 (90%) weighted by similarity
      confidence:   learned.similarity * 0.90,
      learnedBoost: true,
    });
  }

  return result.sort((a, b) => b.confidence - a.confidence);
}

// ── Reasons builder ────────────────────────────────────────────────────────────

/**
 * Build a human-readable reasons array from the classify result.
 * These are stored in the DB so reviewers can understand why a code was suggested.
 *
 * @param {object} opts
 * @param {string}  opts.description
 * @param {Array}   opts.predictions - array of { hsCode, confidence, description }
 * @param {object}  opts.learned     - { hsCode, similarity } | null
 * @param {string}  opts.tier        - 'auto' | 'warning' | 'review_required'
 * @param {number}  opts.confidence  - top-1 confidence in [0,1] scale
 * @returns {string[]}
 */
function _buildReasons({ description, predictions, learned, precedent, tier, confidence }) {
  const reasons = [];
  const top  = predictions[0] || {};
  const top2 = predictions[1] || {};

  // Display confidence as a percentage (multiply [0,1] by 100)
  const pct     = n => `${(Number(n || 0) * 100).toFixed(0)}%`;
  const autoPct = `${(CONFIDENCE_AUTO_APPROVE * 100).toFixed(0)}%`;
  const warnPct = `${(CONFIDENCE_WARNING * 100).toFixed(0)}%`;

  if (top.hsCode) {
    reasons.push(
      `HS ${top.hsCode} matched with ${pct(confidence)} confidence via Zimbabwe tariff keyword scoring`
    );
    if (top.description) {
      reasons.push(`Tariff description: "${top.description}"`);
    }
  }

  if (learned) {
    reasons.push(
      `Learning boost: previous approved review for similar description matched at ${(learned.similarity * 100).toFixed(0)}% Dice similarity`
    );
    if (top.learnedBoost) {
      reasons.push(`Confidence was boosted because HS ${top.hsCode} matches a prior approved correction`);
    }
  }

  if (precedent) {
    const p = precedent.precedent;
    reasons.push(
      `Past declarations: HS ${precedent.hsCode} was declared for similar goods ${p.support} time(s) — closest: "${(p.neighbours[0] || {}).description || ''}" (${Math.round(p.bestSimilarity * 100)}% similar, ${Math.round(p.agreement * 100)}% of similar lines agree)`
    );
  }

  if (top2.hsCode) {
    reasons.push(
      `Alternative: HS ${top2.hsCode} — "${top2.description || ''}" at ${pct(top2.confidence)} confidence`
    );
  }

  if (tier === 'auto') {
    reasons.push(`Confidence ≥ ${autoPct} — classification auto-approved without manual review`);
  } else if (tier === 'warning') {
    reasons.push(`Confidence ${warnPct}–${autoPct} — review recommended before final acceptance`);
  } else {
    reasons.push(`Confidence < ${warnPct} — human review required before this classification can be used`);
  }

  return reasons;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Classify a description, apply learning, determine workflow tier,
 * persist to classification_reviews (including reasons), and return the full outcome.
 *
 * @param {string} description
 * @param {object} [opts]
 * @param {string}  [opts.aiHsCode]   - AI-suggested HS code (from aiClassifier), stored for audit
 * @param {number}  [opts.companyId]  - Authenticated tenant ID from req.user.company_id
 * @returns {Promise<object>}
 */
async function reviewClassification(description, { aiHsCode, companyId } = {}) {
  const raw = classify({ description });

  // Refresh cache if stale, then apply controlled learning boost.
  // Only patterns with MIN_LEARNING_APPROVALS independent approvals enter _cache.
  if (Date.now() - _cacheTs > CACHE_TTL) await _refreshCache();
  const learned     = _findLearned(description);
  // Learning engine: precedents imported from past BOEs (learning/). Used only when no approved
  // review pattern matched; at most boosts/injects like an approved pattern (injected ≤ 0.90, so a
  // precedent alone never auto-approves). Empty engine or LEARNING_PRECEDENTS=off → no change.
  const precedent   = learned ? null : await require('../../learning').precedentFor(description);
  const predictions = _applyLearning(raw, learned || precedent);

  const top        = predictions[0] || {};
  const suggestedHs = top.hsCode   || null;
  const confidence  = top.confidence || 0;

  let status, tier, autoApprovedHs;

  if (confidence >= CONFIDENCE_AUTO_APPROVE) {
    status         = 'auto_approved';
    tier           = 'auto';
    autoApprovedHs = suggestedHs;
  } else if (confidence >= CONFIDENCE_WARNING) {
    status = 'pending_warning';
    tier   = 'warning';
  } else {
    status = 'pending_review';
    tier   = 'review_required';
  }

  const reasons = _buildReasons({ description, predictions, learned, precedent, tier, confidence });

  let id = null;
  try {
    id = await reviewStore.insertReview({
      description,
      suggestedHs,
      confidence,
      allPredictions: predictions.slice(0, 5),
      status,
      approvedHs: autoApprovedHs || null,
      reasons,
      aiHsCode:  aiHsCode  || null,
      companyId: companyId || null,
    });
    if (!id) console.error('[reviewWorkflow] insertReview returned falsy id — classification_reviews table may be misconfigured');
  } catch (err) {
    console.error('[reviewWorkflow] DB insert failed — user will not be able to approve this classification:', err.message);
  }

  return {
    id,
    status,
    tier,
    suggestedHs,
    confidence,
    predictions:  predictions.slice(0, 5),
    learned:      null,
    thresholds:   { autoApprove: CONFIDENCE_AUTO_APPROVE, warning: CONFIDENCE_WARNING },
    reasons,
  };
}

module.exports = {
  reviewClassification,
  refreshCache: _refreshCache,
  CONFIDENCE_AUTO_APPROVE,
  CONFIDENCE_WARNING,
  MIN_LEARNING_APPROVALS,
};
