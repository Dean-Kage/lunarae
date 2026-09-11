# Sprint 3 — Customs Intelligence AI Consolidation: Completion Report

**Completed:** 2026-08-24  
**Lead:** Dean-Kage (infoinkazim@gmail.com)  
**Sprint scope:** AI HS classification, reasons persistence, HS propagation, invoice→worksheet bridge, excise duty, legacy route deprecation  

---

## Deliverable Status

| Step | Deliverable | File(s) | Status |
|------|-------------|---------|--------|
| 3.0  | `reasons` column, reviewer auth fix, excise duty | `003_sprint3.sql`, `reviewStore.js`, `reviewRoutes.js` | ✓ Complete |
| 3.1  | AI HS classifier | `server/customs/aiClassifier.js` | ✓ Complete |
| 3.2  | Wire AI into hybrid classifier | `server/processing/hybridClassifier.js` | ✓ Complete |
| 3.3  | `hs_description` in processing routes | `server/processing/processingRoutes.js` | ✓ Complete |
| 3.4  | Invoice → Worksheet bridge | `server/routes/worksheets.js` | ✓ Complete |
| 3.5  | Approved HS propagation | `ClassificationReviewModal.jsx`, `LunaraeBOE.jsx` | ✓ Complete |
| 3.6  | Legacy engine route deprecation | `server/customs-engine/routes/customs.js` | ✓ Complete |
| 3.7  | Reasons in Review Center | `src/components/review/ReviewCenter.jsx` | ✓ Complete |
| 3.8  | Save as Worksheet button in BOE | `src/pages/LunaraeBOE.jsx` | ✓ Complete |
| 3.9  | RBZ rate auto-applied in export | `server/routes/worksheets.js` | ✓ Complete |
| 3.10 | Test harness | `server/customs/testing/aiClassifier.test.js` | ✓ Complete |
| 3.11 | DB migration | `server/schema/migrations/003_sprint3.sql` | ✓ Complete |

---

## Break Fixes (from Sprint 3 Audit)

| Break | Root Cause | Fix Applied |
|-------|-----------|-------------|
| A — No AI classifier | `needsAI=true` had no handler in hybridClassifier | Created `aiClassifier.js`; wired into `hybridClassifier.js` via `classify_ai()` |
| B — Reasons not persisted | `reasons[]` never written to DB or returned to UI | `reviewStore.js` stores reasons column; `reviewWorkflow.js` builds reasons array; `ReviewCenter.jsx` renders them |
| C — Approved HS not propagated | Modal had no callback to parent | `ClassificationReviewModal` calls `onApproved(approvedHs)`; `LunaraeBOE.jsx` updates live `result.line_items` via `handleClassificationApproved()` |
| D — No invoice→worksheet route | Missing bridge endpoint | `POST /api/worksheets/from-classification` added to `worksheets.js` |
| F — Excise duty missing | `processingRoutes.js` did not call exciseService | Excise calculation ported: `getExcise()` + `calculateExcise()` + correct Zimbabwe VAT formula `(CIF + duty + excise) × 14.5%` |
| G — `hs_description` missing | Classifier returned code only | Added `hs_description` field to `hybridClassifier.js` output and `processingRoutes.js` line_items |
| Reviewer auth | `approve`/`reject` routes had no `verifyToken` | Added `verifyToken` middleware; `reviewedBy` now set from `req.user` |

---

## New Files Created

| File | Purpose |
|------|---------|
| `server/customs/aiClassifier.js` | OpenRouter AI classification (anthropic/claude-haiku-4-5). Composite confidence model with 6 named weight constants. Never throws to caller; falls back to static_fallback on failure. OPENROUTER_API_KEY never logged. |
| `server/schema/migrations/003_sprint3.sql` | Idempotent MySQL migration. Adds `reasons TEXT NULL`, `ai_hs_code VARCHAR(20) NULL`, `reviewed_at TIMESTAMP NULL` to `classification_reviews`; adds `exchange_rate_source`, `exchange_rate_date` to `worksheets`. Uses PREPARE/EXECUTE conditional pattern — safe to run twice. |
| `server/customs/testing/aiClassifier.test.js` | Test harness: Suite A (7 canonical cases) + Suite B (17-item BOE accuracy benchmark vs. 41.2% static baseline). |
| `src/pages/PaymentSuccess.jsx` | (Pre-existing — Sprint 2 Paynow module) |
| `src/pages/PaymentFailed.jsx` | (Pre-existing — Sprint 2 Paynow module) |
| `src/pages/PaymentPending.jsx` | (Pre-existing — Sprint 2 Paynow module) |

---

## Files Modified

| File | Changes |
|------|---------|
| `server/customs/review/reviewStore.js` | Added `reasons`, `ai_hs_code`, `reviewed_at` columns to CREATE TABLE + INSERT + SELECT. `parseRow()` JSON-parses reasons. |
| `server/customs/review/reviewWorkflow.js` | Added `_buildReasons()`. Passes `reasons` and `aiHsCode` to `insertReview()`. Returns `reasons` in response. |
| `server/customs/review/reviewRoutes.js` | Added `verifyToken` middleware to POST /approve and /reject. `reviewedBy` derived from `req.user`. |
| `server/processing/hybridClassifier.js` | Full rewrite: L1→L2→engine→AI pipeline. Calls `classify_ai()` when static confidence < threshold. Returns `hs_description`, `ai_hs_code`, `ai_reasoning`, `ai_confidence`, `composite_confidence`. |
| `server/processing/processingRoutes.js` | Added excise duty calculation; added `hs_description`, `excise_rate`, `excise_usd`, AI fields to line_items output. Fixed `_source` to use `cl.source`. |
| `server/routes/worksheets.js` | Added `POST /api/worksheets/from-classification`. Added auto-RBZ rate to GET /:id/export. |
| `server/customs-engine/routes/customs.js` | Full rewrite: deprecated routes (`/calculate`, `/search`, `/cbca-check`, `/licence-check`, `/surtax`) redirected to primary 6,731-record engine. Non-superseded routes retained as-is. All deprecated routes add `_engine_warning`. |
| `src/components/review/ReviewCenter.jsx` | Added "Classification Reasoning" section to DetailPanel. Removed hardcoded `reviewedBy:'Admin'`. |
| `src/components/review/ClassificationReviewModal.jsx` | Added `onApproved` prop. Calls `onApproved(approvedHs)` after successful approve. |
| `src/pages/LunaraeBOE.jsx` | Added `reviewItem` state (now `{ item, index }`), `showWsModal`, `wsForm`, `wsSaving`, `wsSuccess`. Added `handleClassificationApproved()` and `saveAsWorksheet()`. Added "Save as Worksheet" toolbar button + form modal. Updated `ClassificationReviewModal` usage: passes `reviewItem.item`, `onApproved` prop. Added wsSuccess success banner. |

---

## AI Classifier — Architecture

```
describe → classify_ai()
   │
   ├─ L1/L2 cache check (classificationCache.js)
   │    └─ HIT → return cached result (source: 'cache')
   │
   ├─ static classify() → top-5 candidates
   │
   ├─ Build structured prompt (SYSTEM_PROMPT + user message with candidates + context)
   │
   ├─ OpenRouter POST (anthropic/claude-haiku-4-5, temperature=0, json_object)
   │    ├─ 25s AbortSignal timeout
   │    └─ OPENROUTER_API_KEY never logged
   │
   ├─ Validate JSON schema + hs_code corpus membership
   │    └─ Not in VALID_HS_CODES → fall back to top static candidate
   │
   ├─ computeCompositeConfidence()
   │    ├─ W_AI_CONFIDENCE        = 0.55
   │    ├─ W_STATIC_CONFIDENCE    = 0.25
   │    ├─ W_AI_MATCHES_STATIC    = 0.10
   │    ├─ W_LONG_DESCRIPTION     = 0.05
   │    └─ W_ALTERNATIVE_GAP      = 0.05
   │
   ├─ Cache result (source: 'ai')
   │
   └─ Return { hs_code, hs_description, confidence, reasoning, alternatives,
               missing_information, classification_basis, source, composite_confidence }
        └─ On any failure: static_fallback (never throws 500 to caller)
```

---

## Composite Confidence Formula

```
composite = (aiConf × 0.55)
          + (staticTopConf × 0.25)
          + (aiMatchesStatic ? 0.10 : 0)
          + (descriptionLength > 20 ? 0.05 : 0)
          + (alternativeGap > 0.30 ? 0.05 : 0)

clamped to [0, 1]
```

---

## Database Migration

Run `server/schema/migrations/003_sprint3.sql` against `lunarae_db` before deploying.

The migration is idempotent — safe to run multiple times. It uses MySQL 5.7+ compatible `PREPARE/EXECUTE` with `information_schema.columns` checks before each `ALTER TABLE`.

Columns added:

**`classification_reviews`**
- `reasons TEXT NULL` — JSON array of human-readable classification reasoning strings
- `ai_hs_code VARCHAR(20) NULL` — HS code returned by AI (may differ from final approved code)
- `reviewed_at TIMESTAMP NULL` — when approve/reject was actioned

**`worksheets`**
- `exchange_rate_source VARCHAR(50) NULL DEFAULT 'manual'` — `'manual'` | `'rbz_auto'`
- `exchange_rate_date DATE NULL` — date the rate was fetched from RBZ

---

## Running the Test Harness

```bash
# From repo root:
OPENROUTER_API_KEY=sk-or-... node server/customs/testing/aiClassifier.test.js
```

Without the key, AI calls fall back to `static_fallback`. Suite B accuracy will reflect static-only performance in that case.

Expected benchmark output (with key):
- Suite B top-1 accuracy: target ≥ 55% (up from 41.2% static baseline)
- Delta vs baseline: expected +10%–+20% on ambiguous/technical items

---

## Critical Rules Maintained

- All AI calls are server-side only — OPENROUTER_API_KEY never sent to frontend
- No files deleted — only deprecated (legacy routes redirect, not remove)
- No `DROP TABLE` or `DELETE` in migrations
- All migrations idempotent (conditional PREPARE/EXECUTE)
- Existing API response shapes preserved — only additive fields added
- Sprint 2.1 hardened files untouched (auth middleware, payment routes)
- `customsDecisionEngine.js` untouched
- `OPENROUTER_API_KEY` never logged anywhere in this sprint

---

## Next Steps (Sprint 4 Candidates)

1. Remove legacy `customs-engine/routes/customs.js` entirely (now safe — redirects in place)
2. Train `classificationCorrections` on approved reviews to improve static accuracy
3. Add batch AI classification endpoint (process entire BOE in one call)
4. Extend `aiClassifier.js` with chapter-specific prompt templates (chapters 22, 24, 27 excise)
5. Build accuracy regression CI step using `aiClassifier.test.js` Suite B
