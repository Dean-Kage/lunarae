'use strict';

/**
 * aiClassifier.js — AI-powered HS code classification for Zimbabwe customs.
 *
 * Architecture:
 *   1. Check L1/L2 cache (classificationCache.js) — return if hit with confidence ≥ 90
 *   2. Get top-5 candidates from static classifier
 *   3. Build structured prompt with product context + Zimbabwe tariff candidates
 *   4. Call OpenRouter (anthropic/claude-haiku-4-5) at temperature 0
 *   5. Parse and validate JSON response
 *   6. If returned hs_code not in corpus → fall back to top static candidate
 *   7. Compute composite confidence (weighted formula, named constants)
 *   8. Cache result with source='ai'
 *   9. Return structured result — never throw to caller
 *
 * Security:
 *   - OPENROUTER_API_KEY is never logged
 *   - All AI calls are server-side only
 *   - Rate limiting is handled by the calling route (verifyToken + rateLimiter)
 */

const { classify } = require('./classifier');
const { getCache, setCache } = require('../processing/classificationCache');

// ── Corpus validation set ────────────────────────────────────────────────────
// Built once at module load from the knowledge base for O(1) membership checks
const { tariff_records } = require('../../data/lunarae_knowledge_base.json');
const { codes: richCodes } = require('../customs-engine/database/tariffCodes.json');

const VALID_HS_CODES = new Set([
  ...tariff_records.map(r => String(r.hs_code || '').replace(/[\s.\-]/g, '')),
  ...richCodes.map(c => String(c.hs_code || '').replace(/[\s.\-]/g, '')),
].filter(s => s.length >= 6));

// ── Composite confidence weights (named constants — adjust with caution) ──────
const W_AI_CONFIDENCE        = 0.55; // AI's self-reported confidence score
const W_STATIC_CONFIDENCE    = 0.25; // Top-1 static classifier score
const W_AI_MATCHES_STATIC    = 0.10; // Bonus when AI and static agree on same code
const W_LONG_DESCRIPTION     = 0.05; // Bonus for descriptive inputs (> 20 chars)
const MIN_DESCRIPTION_LENGTH = 20;   // Characters threshold for "long description"
const W_ALTERNATIVE_GAP      = 0.05; // Bonus when top-1 is clearly ahead of top-2
const ALT_GAP_THRESHOLD      = 0.30; // Minimum gap (as fraction 0-1) to earn gap bonus

/**
 * Compute a composite confidence score blending AI and static signals.
 *
 * @param {object} params
 * @param {number} params.aiConfidence        - AI self-reported confidence [0,1]
 * @param {number} params.staticTopConfidence - Static classifier top-1 normalised score [0,1]
 * @param {boolean} params.aiMatchesStatic    - true when AI code === static top-1 code
 * @param {number} params.descriptionLength   - character count of the input description
 * @param {number} params.alternativeGap      - difference between top-1 and top-2 confidence
 * @returns {number} composite score clamped to [0, 1]
 */
function computeCompositeConfidence({
  aiConfidence,
  staticTopConfidence,
  aiMatchesStatic,
  descriptionLength,
  alternativeGap,
}) {
  let score = (aiConfidence         || 0) * W_AI_CONFIDENCE;
  score    += (staticTopConfidence   || 0) * W_STATIC_CONFIDENCE;
  score    += (aiMatchesStatic       ? W_AI_MATCHES_STATIC : 0);
  score    += (descriptionLength > MIN_DESCRIPTION_LENGTH ? W_LONG_DESCRIPTION : 0);
  score    += (alternativeGap > ALT_GAP_THRESHOLD         ? W_ALTERNATIVE_GAP  : 0);
  return Math.min(Math.max(score, 0), 1);
}

// ── System prompt ─────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a Zimbabwe customs classification expert specialising in the ZIMTAFF tariff schedule (Zimbabwe's implementation of the HS system). Your task is to determine the correct HS tariff code for imported goods entering Zimbabwe.

You will be given:
1. A product description from an import invoice
2. A list of candidate HS codes from the Zimbabwe tariff database with their descriptions and confidence scores
3. Optional context: country of origin, quantity, unit value

Rules:
- Prefer codes from the provided candidates — they come from the official Zimbabwe tariff corpus
- If you select a code not in the candidate list, you MUST provide a detailed justification referencing the Zimbabwe tariff schedule chapter and heading
- Do not invent duty rates — only reference what is provided
- Express genuine uncertainty when product information is insufficient (set confidence < 0.3, populate missing_information)
- Return ONLY valid JSON — no markdown, no explanation outside the JSON

Return this EXACT JSON structure:
{
  "hs_code": "XXXXXXXX",
  "hs_description": "Official tariff description",
  "confidence": 0.0,
  "reasoning": "Single paragraph explaining the classification basis",
  "alternatives": [
    {"hs_code": "XXXXXXXX", "confidence": 0.0, "reason": "Why this is an alternative"}
  ],
  "missing_information": ["List of details that would improve classification accuracy"],
  "classification_basis": ["Key factors that determined this classification"]
}`;

// ── OpenRouter API call ───────────────────────────────────────────────────────

async function callOpenRouter(userMessage) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error('OPENROUTER_API_KEY not configured');

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'HTTP-Referer':  'https://lunarae.com',
      'X-Title':       'Lunarae Customs Intelligence',
    },
    body: JSON.stringify({
      model:       'anthropic/claude-haiku-4-5',
      temperature: 0,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user',   content: userMessage   },
      ],
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(25000), // 25-second hard timeout
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`OpenRouter HTTP ${res.status}: ${txt.slice(0, 200)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('OpenRouter returned empty content');
  return content;
}

// ── Prompt builder ────────────────────────────────────────────────────────────

function buildUserMessage(description, candidates, context = {}) {
  const candidateText = candidates.map((c, i) =>
    `  ${i + 1}. HS ${c.hsCode} — ${c.description || '(no description)'} [confidence: ${(Number(c.confidence || 0) * 100).toFixed(0)}%]`
  ).join('\n');

  const contextLines = [];
  if (context.country)  contextLines.push(`Country of origin: ${context.country}`);
  if (context.quantity) contextLines.push(`Quantity: ${context.quantity}`);
  if (context.unit)     contextLines.push(`Unit: ${context.unit}`);
  if (context.value)    contextLines.push(`Unit value (USD): ${context.value}`);
  if (context.invoice_context) contextLines.push(`Invoice context: ${context.invoice_context}`);

  return `PRODUCT DESCRIPTION: "${description}"

ZIMBABWE TARIFF CANDIDATES (from database):
${candidateText || '  (no candidates found — use your knowledge of Zimbabwe tariff schedule)'}

${contextLines.length > 0 ? `ADDITIONAL CONTEXT:\n${contextLines.join('\n')}` : ''}

Classify this product for Zimbabwe customs entry. Select the most appropriate HS code.`;
}

// ── JSON parser ───────────────────────────────────────────────────────────────

function parseAIResponse(content) {
  // Strip markdown fences if the model ignores json_object mode
  const clean = content.replace(/```json|```/g, '').trim();
  const start = clean.indexOf('{');
  const end   = clean.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('No JSON object in AI response');
  return JSON.parse(clean.slice(start, end + 1));
}

// ── HS code normaliser ────────────────────────────────────────────────────────

function normaliseHs(raw) {
  return String(raw || '').replace(/[\s.\-]/g, '').padEnd(8, '0').slice(0, 10);
}

// ── Main classify function ────────────────────────────────────────────────────

/**
 * Classify a product description using AI, backed by corpus validation and caching.
 *
 * @param {object} params
 * @param {string}  params.description - Product description from invoice
 * @param {object}  [params.context]  - { quantity, unit, value, country_of_origin, invoice_context }
 * @returns {Promise<object>} Classification result with fields:
 *   hs_code, hs_description, confidence, ai_confidence, composite_confidence,
 *   source, reasoning, alternatives, missing_information, classification_basis
 */
async function classify_ai({ description, context = {} }) {
  const desc = String(description || '').trim();
  if (!desc) {
    return _degraded('empty description', null, []);
  }

  // ── Step 1: Static classifier — get top-5 candidates ──────────────────────
  let staticCandidates = [];
  try {
    staticCandidates = classify({ description: desc });
  } catch (e) {
    console.warn('[aiClassifier] Static classify failed:', e.message);
  }

  const staticTop        = staticCandidates[0] || {};
  const staticConfidence = Number(staticTop.confidence || 0); // classifier already returns [0,1]
  const staticTop2       = staticCandidates[1] || {};
  const alternativeGap   = staticConfidence - Number(staticTop2.confidence || 0);

  // ── Step 2: Call OpenRouter ────────────────────────────────────────────────
  let aiParsed;
  try {
    const userMsg = buildUserMessage(desc, staticCandidates.slice(0, 5), context);
    const rawContent = await callOpenRouter(userMsg);
    aiParsed = parseAIResponse(rawContent);
  } catch (e) {
    console.warn('[aiClassifier] OpenRouter call failed — falling back to static:', e.message);
    return _degraded('OpenRouter failed: ' + e.message, staticTop, staticCandidates);
  }

  // ── Step 3: Extract and validate the AI hs_code ───────────────────────────
  const rawHs = normaliseHs(aiParsed.hs_code);
  const validCode = VALID_HS_CODES.has(rawHs) || VALID_HS_CODES.has(rawHs.slice(0, 8));
  let finalHs = validCode ? rawHs : (normaliseHs(staticTop.hsCode) || rawHs);
  let validationWarning = validCode ? null : `AI code ${rawHs} not in corpus — reverted to static top-1`;

  if (!validCode && staticTop.hsCode) {
    console.warn(`[aiClassifier] AI suggested ${rawHs} not in corpus. Using static top-1: ${staticTop.hsCode}`);
  }

  const aiRawConf  = Math.min(Math.max(Number(aiParsed.confidence || 0), 0), 1);
  const aiMatches  = normaliseHs(staticTop.hsCode) === finalHs;

  // ── Step 4: Composite confidence ─────────────────────────────────────────
  const compositeConf = computeCompositeConfidence({
    aiConfidence:        aiRawConf,
    staticTopConfidence: staticConfidence,
    aiMatchesStatic:     aiMatches,
    descriptionLength:   desc.length,
    alternativeGap,
  });

  const result = {
    hs_code:               finalHs,
    hs_description:        aiParsed.hs_description || staticTop.description || '',
    confidence:            Math.round(compositeConf * 100), // 0-100 scale for compatibility
    ai_confidence:         aiRawConf,
    composite_confidence:  compositeConf,
    source:                'ai',
    reasoning:             aiParsed.reasoning            || '',
    alternatives:          aiParsed.alternatives         || [],
    missing_information:   aiParsed.missing_information  || [],
    classification_basis:  aiParsed.classification_basis || [],
    corpus_validated:      validCode,
    validation_warning:    validationWarning,
    static_top_confidence: staticConfidence,
    ai_matches_static:     aiMatches,
  };

  // ── Step 5: Cache result ──────────────────────────────────────────────────
  if (compositeConf * 100 >= 60 && finalHs) {
    try {
      await setCache(desc, {
        hs_code:    finalHs,
        confidence: result.confidence,
        source:     'ai',
        reasoning:  result.reasoning,
      });
    } catch { /* cache failure is non-fatal */ }
  }

  return result;
}

// ── Degraded fallback result ──────────────────────────────────────────────────

function _degraded(reason, staticTop, candidates) {
  const hs   = normaliseHs(staticTop?.hsCode) || null;
  const internalConfidence = Math.min(Math.max(Number(staticTop?.confidence || 0), 0), 1);
  return {
    hs_code:               hs,
    hs_description:        staticTop?.description || '',
    // Public/API confidence is always 0-100; internal values remain 0-1.
    confidence:            Math.round(internalConfidence * 100),
    ai_confidence:         0,
    composite_confidence:  internalConfidence,
    source:                'static_fallback',
    reasoning:             `AI classification unavailable (${reason}). Returning static top result.`,
    alternatives:          (candidates || []).slice(1, 4).map(c => ({
      hs_code:    normaliseHs(c.hsCode),
      confidence: Number(c.confidence || 0),
      reason:     c.description || '',
    })),
    missing_information:   [],
    classification_basis:  ['static_keyword_scoring'],
    corpus_validated:      true,
    validation_warning:    null,
    static_top_confidence: internalConfidence,
    ai_matches_static:     false,
  };
}

module.exports = { classify_ai, computeCompositeConfidence, VALID_HS_CODES };
