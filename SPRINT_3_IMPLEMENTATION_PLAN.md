# SPRINT 3 IMPLEMENTATION PLAN
## Lunarae Customs Intelligence — AI Consolidation

**Prepared:** 2026-08-24  
**Engineer:** Claude (Lead Software Architect)  
**Status:** In-progress

---

## 1. EXISTING RELEVANT FILES

| File | Current State |
|------|--------------|
| `server/processing/hybridClassifier.js` | Cache → Decision Engine. Marks `needsAI=true` when confidence < 90. No AI called. |
| `server/processing/processingRoutes.js` | POST /api/process/classify-items. Calculates duty/VAT/surtax. Missing excise, `hs_description`. |
| `server/customs/customsDecisionEngine.js` | v4.0.0 orchestrator. Calls classifier → review → tariff/licence/cbca/surtax engines. `buildReasons()` exists. |
| `server/customs/classifier.js` | 6,731 + 68 record static corpus. `classify({ description })` → top-5 predictions. |
| `server/customs/review/reviewStore.js` | MySQL CRUD for `classification_reviews`. Missing `reasons`, `ai_hs_code`, `reviewed_at` columns. |
| `server/customs/review/reviewWorkflow.js` | Learning layer. Does NOT persist `reasons[]`. |
| `server/customs/review/reviewRoutes.js` | `/api/customs/review/*`. `reviewedBy` taken from request body (unauthenticated). No verifyToken. |
| `server/customs/tariffEngine.js` | 100% accurate. DO NOT TOUCH. |
| `server/customs-engine/services/customsEngine.js` | Has excise + SADC logic. To be ported. |
| `server/customs-engine/routes/customs.js` | Legacy routes still live. Will be redirected to primary engine. |
| `server/customs-engine/services/exciseService.js` | Excise rates for alcohol/tobacco/fuel. Chapters 22, 24, 27. |
| `server/routes/worksheets.js` | Worksheet CRUD + Excel export. Missing from-classification route. Missing auto-RBZ on export. |
| `server/intelligence/rbz/rbzService.js` | `getLatestRate(currency)` → rate row or null. Reads from `exchange_rates` table. |
| `src/pages/LunaraeBOE.jsx` | Main BOE UI. Missing Save as Worksheet button. Missing approval propagation. |
| `src/components/review/ReviewCenter.jsx` | Admin review UI. Missing `reasons` and `ai_reasoning` display in DetailPanel. |
| `src/components/review/ClassificationReviewModal.jsx` | Per-item review. Missing `onApproved` callback to propagate approved HS back to session. |

---

## 2. EXISTING ROUTES

| Route | Handler | Status |
|-------|---------|--------|
| POST /api/process/classify-items | processingRoutes.js | ACTIVE — missing excise, hs_description |
| POST /api/process/queue | processingRoutes.js | ACTIVE |
| GET /api/customs/review/pending | reviewRoutes.js | ACTIVE |
| POST /api/customs/review/approve | reviewRoutes.js | ACTIVE — missing verifyToken, reviewedBy from req.user |
| POST /api/customs/review/reject | reviewRoutes.js | ACTIVE — missing verifyToken |
| GET /api/customs/review/stats | reviewRoutes.js | ACTIVE |
| GET /api/customs/review/all | reviewRoutes.js | ACTIVE |
| POST /api/customs/review/classify | reviewRoutes.js | ACTIVE |
| POST /api/worksheets | worksheets.js | ACTIVE |
| GET /api/worksheets/:id/export | worksheets.js | ACTIVE — missing auto-RBZ |
| POST /api/worksheets/from-boe/:boeId | worksheets.js | ACTIVE — disconnected from processing pipeline |
| POST /api/customs/calculate | customs-engine/routes/customs.js | LEGACY — uses 68-record engine |
| GET /api/customs/search | customs-engine/routes/customs.js | LEGACY — uses 68-record engine |
| POST /api/customs/cbca-check | customs-engine/routes/customs.js | LEGACY |
| POST /api/customs/licence-check | customs-engine/routes/customs.js | LEGACY |
| GET /api/customs/surtax/:hsCode | customs-engine/routes/customs.js | LEGACY |

**New route to add:** `POST /api/worksheets/from-classification`

---

## 3. EXISTING DATABASE TABLES

| Table | Status |
|-------|--------|
| `classification_reviews` | ACTIVE — missing `reasons`, `ai_hs_code`, `reviewed_at` columns |
| `classification_cache` | ACTIVE |
| `processing_jobs` | ACTIVE |
| `learned_classifications` | ACTIVE |
| `worksheets` | ACTIVE — missing `exchange_rate_source`, `exchange_rate_date` columns |
| `exchange_rates` | ACTIVE — used by rbzService.js |
| `boes` | ACTIVE |

---

## 4. FILES THAT WILL CHANGE

| File | Change |
|------|--------|
| `server/customs/review/reviewStore.js` | Add `reasons` + `ai_hs_code` to INSERT; `reviewed_at` to UPDATE; update SELECT |
| `server/customs/review/reviewWorkflow.js` | Build `reasons[]` from classify result; pass to `insertReview()` |
| `server/customs/review/reviewRoutes.js` | Add `verifyToken`; replace `reviewedBy` with `req.user` identity; set `reviewed_at` |
| `server/processing/hybridClassifier.js` | Import and call `aiClassifier.classify()` when `needsAI=true`; add composite confidence fields |
| `server/processing/processingRoutes.js` | Add excise duty calculation; add `hs_description` to line_items output |
| `server/routes/worksheets.js` | Add `POST /api/worksheets/from-classification` route; auto-RBZ rate in export |
| `server/customs-engine/routes/customs.js` | Redirect calculate/search/cbca-check/licence-check/surtax to primary engine |
| `src/components/review/ReviewCenter.jsx` | Add "Classification Reasoning" section in DetailPanel |
| `src/pages/LunaraeBOE.jsx` | Add handleClassificationApproved; Save as Worksheet button + modal |
| `src/components/review/ClassificationReviewModal.jsx` | Add `onApproved` prop; call it on successful approval |

---

## 5. FILES THAT WILL NOT CHANGE

- `server/customs/customsDecisionEngine.js` (v4.0.0 — read only)
- `server/customs/tariffEngine.js`
- `server/customs/licenceEngine.js`
- `server/customs/cbcaEngine.js`
- `server/customs/surtaxEngine.js`
- `server/customs/validationEngine.js`
- `server/invoice/` (entire directory)
- `server/export/excelExporter.js`
- `server/middleware/auth.js`
- `server/middleware/rateLimiter.js`
- `server/payments/` (entire directory)
- `server/routes/payments.js`
- `data/lunarae_knowledge_base.json`
- `server/processing/classificationCache.js`

---

## 6. NEW FILES TO CREATE

| File | Purpose |
|------|---------|
| `server/customs/aiClassifier.js` | AI HS classification using OpenRouter. Cache → static top-5 → LLM → validate → composite confidence. |
| `server/schema/migrations/003_sprint3.sql` | Idempotent DB migration. Adds: `reasons`, `ai_hs_code`, `reviewed_at` to `classification_reviews`; `exchange_rate_source`, `exchange_rate_date` to `worksheets`. |
| `server/customs/testing/aiClassifier.test.js` | 7-case test harness for aiClassifier. Accuracy benchmark vs. 41.2% baseline. |
| `SPRINT_3_IMPLEMENTATION_PLAN.md` | This document. |
| `SPRINT_3_COMPLETION.md` | Delivery confirmation. |

---

## 7. DATABASE MIGRATIONS

**File:** `server/schema/migrations/003_sprint3.sql`

```
classification_reviews:
  + reasons TEXT NULL AFTER notes
  + ai_hs_code VARCHAR(20) NULL AFTER reasons
  + reviewed_at TIMESTAMP NULL AFTER reviewed_by

worksheets:
  + exchange_rate_source VARCHAR(50) NULL DEFAULT 'manual' AFTER exchange_rate
  + exchange_rate_date DATE NULL AFTER exchange_rate_source
```

All migrations use the conditional pattern (MySQL < 8.0 safe):
```sql
SET @exists = (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='...' AND column_name='...');
SET @sql = IF(@exists=0, 'ALTER TABLE ... ADD COLUMN ...', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
```

---

## 8. RISKS

| Risk | Mitigation |
|------|-----------|
| OpenRouter API key not set | aiClassifier.js degrades gracefully to `static_fallback` |
| AI returns hs_code not in corpus | Validation step rejects and falls back to top static prediction |
| AI timeout/HTTP error | Try/catch returns degraded result, never 500 to caller |
| MySQL < 8.0 (no IF NOT EXISTS) | Migration uses conditional PREPARE/EXECUTE pattern |
| `reviewedBy` change breaking existing review data | Only new approvals use req.user — old data unchanged |
| Legacy route traffic disruption | Responses remain backward-compatible (additive fields only) |

---

## 9. API COMPATIBILITY NOTES

All changes are **additive only** — existing fields preserved, new fields added:

**`POST /api/process/classify-items` response additions:**
```json
{
  "line_items": [{
    "hs_description": "...",         // NEW
    "excise_rate": 0,                // NEW
    "excise_usd": 0,                 // NEW
    "ai_hs_code": "...",             // NEW (when AI used)
    "ai_reasoning": "...",           // NEW (when AI used)
    "ai_confidence": 0.0,            // NEW (when AI used)
    "composite_confidence": 0.0,     // NEW (when AI used)
    "_source": "ai|static|cache|static_fallback"  // WAS "ai_pending", now actual
  }]
}
```

**`POST /api/customs/review/approve` response:** unchanged (returns updated review record)

**`POST /api/worksheets/from-classification`:** NEW endpoint, no compatibility concern

**Legacy routes:** Response shape identical, additive `_engine_warning` field only
