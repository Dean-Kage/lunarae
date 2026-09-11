# Sprint 3 Verification Report
**Date:** 2026-08-24
**Auditor:** Independent QA (Claude Code — claude-sonnet-4-6)
**Sprint:** Customs Intelligence AI Consolidation
**Verdict:** PASS WITH WARNINGS

---

## 1. Overall Verdict

The Sprint 3 implementation is structurally complete: all primary features are present in source code, the build passes clean, all seven server files pass Node.js syntax validation, and the end-to-end pipeline from invoice upload through AI classification to Excel export is connected. However, **three bugs of different severity block production readiness**. The most serious is a confidence scale mismatch in `aiClassifier.js` that causes AI to be called unconditionally for every single item on every first request, and simultaneously causes the auto-approval tier to never trigger in the review workflow. This is a correctness and cost bug, not a security bug, and it is fixable with a one-line change. Two security findings in the review routes (unauthenticated reads, no company isolation) must be addressed before multi-tenant production deployment. All other Sprint 3 features — the hybrid classifier architecture, OpenRouter integration, from-classification worksheet route, RBZ rate fetch, review auth, and 5-sheet Excel export — are correctly implemented and production-safe.

---

## 2. Executive Summary

Sprint 3 delivered a functioning AI classification layer on top of the existing 6,731-record static corpus. The hybrid approach (cache → engine → AI) is architecturally sound and the fallback chain is resilient. The invoice-to-worksheet bridge is complete with company isolation, server-side financial totals, and live RBZ exchange rate integration. The Excel exporter produces a five-sheet workbook that is mostly correct, with minor omissions (excise not shown in Sheet 3 totals or Sheet 5, Sprint-3-specific fields not in Sheet 4). The review workflow stores reasons and AI HS codes correctly. The main operational problem is that the confidence scale mismatch means (a) every item always hits OpenRouter regardless of static classifier confidence and (b) auto-approval never fires — all items land in `pending_review`. This doubles or triples API cost and creates a perpetually full review queue.

---

## 3. Architecture Verified

**Verified execution pipeline: Invoice Upload → Excel Export**

```
1. src/pages/LunaraeBOE.jsx
   └─ POST /api/process/classify-items  (chunks ≤50 items)

2. server/processing/processingRoutes.js
   └─ classifyChunk() → classifyItem()

3. server/processing/hybridClassifier.js
   ├─ L1/L2 cache check (classificationCache)
   ├─ server/customs/customsDecisionEngine.js  evaluate()
   │   ├─ server/customs/classifier.js  classify()       [6,731 records]
   │   ├─ server/customs/review/reviewWorkflow.js
   │   ├─ server/customs/tariffEngine.js
   │   ├─ server/customs/licenceEngine.js
   │   ├─ server/customs/cbcaEngine.js
   │   └─ server/customs/surtaxEngine.js
   └─ server/customs/aiClassifier.js  classify_ai()    [when staticConf < 90]
       ├─ classifier.js top-5 candidates
       └─ OpenRouter (anthropic/claude-haiku-4-5)

4. processingRoutes.js  → line_items with excise via exciseService
   └─ POST response: { line_items: [...] }

5. LunaraeBOE.jsx → "Save as Worksheet" button
   └─ POST /api/worksheets/from-classification

6. server/routes/worksheets.js
   ├─ server-side totals from line_items
   ├─ server/intelligence/rbz/rbzService.js  getLatestRate('USD')
   └─ INSERT worksheets table

7. GET /api/worksheets/:id/export
   └─ server/export/excelExporter.js  buildWorkbook()
      └─ 5-sheet XLSX buffer → HTTP download
```

**Legacy route resolution (all redirected to primary engine with deprecation warnings):**

| Endpoint | Route file | Engine used |
|---|---|---|
| `POST /api/customs/calculate` | customs-engine/routes/customs.js | PRIMARY (evaluate) |
| `GET /api/customs/search` | customs-engine/routes/customs.js | PRIMARY (classify) |
| `POST /api/customs/cbca-check` | customs-engine/routes/customs.js | PRIMARY (cbcaEngine) |
| `POST /api/customs/licence-check` | customs-engine/routes/customs.js | PRIMARY (licenceEngine) |
| `GET /api/customs/surtax/:hs` | customs-engine/routes/customs.js | PRIMARY (surtaxEngine) |
| `POST /api/customs/evaluate` | customs/evaluateRoutes.js | PRIMARY (evaluate) |
| `POST /api/process/classify-items` | processing/processingRoutes.js | hybridClassifier → PRIMARY + AI |

---

## 4. Phase 3.0 — Foundational Fixes

| Requirement | Status | Evidence |
|---|---|---|
| Legacy engine routes redirected to primary | PASS | customs-engine/routes/customs.js — /calculate, /search, /cbca-check, /licence-check, /surtax all call primary engine with console.warn deprecation |
| Deprecation headers/warnings on legacy routes | PASS | `console.warn('[DEPRECATED]...')` on each redirected route + `_engine_warning` field in responses |
| Primary engine uses 6,731-record corpus | PASS | Verified: `tariff_records.length = 6731`; richCodes = 68; corpus = 6,731 merged |
| Legacy engine keeps unique routes | PASS | /restriction-check and /vehicle-check kept (SI 157/2024 logic not duplicated) |
| DB migrations idempotent | PASS | 003_sprint3.sql uses PREPARE/EXECUTE with information_schema column checks |
| No DROP TABLE or DELETE in migrations | PASS | Confirmed: 001, 002, 003 — none |
| `reasons` column in classification_reviews | PASS | reviewStore.js CREATE TABLE includes `reasons TEXT`, migration 003 adds it idempotently |
| `ai_hs_code` column in classification_reviews | PASS | reviewStore.js + migration 003 |
| `reviewed_at` column in classification_reviews | PASS | reviewStore.js + migration 003 |
| `exchange_rate_source` column in worksheets | PASS | worksheets.js auto-CREATE TABLE + migration 003 |
| `exchange_rate_date` column in worksheets | PASS | worksheets.js auto-CREATE TABLE + migration 003 |

---

## 5. Phase 3.1 — AI Classification

| Requirement | Status | Evidence |
|---|---|---|
| hybridClassifier.js is single entry point for /classify-items | PASS | processingRoutes.js imports only from hybridClassifier |
| AI called from hybridClassifier | PASS | `classify_ai()` called when `staticConf < CONFIDENCE_THRESHOLD` |
| Threshold condition correct in intent | FAIL | **BUG-001/002** — see Bugs section. staticConf is on 0-1 scale (e.g. 0.97), CONFIDENCE_THRESHOLD is 90 on 0-100 scale. 0.97 < 90 is always true → AI called unconditionally |
| Fallback when AI fails | PASS | hybridClassifier wraps AI in try/catch; aiClassifier._degraded() returns static top-1 |
| Response shape backward-compatible | PASS | additive-only fields: ai_hs_code, ai_reasoning, ai_confidence, composite_confidence, hs_description |
| AI auto-approval risk | PASS | AI composite confidence alone cannot trigger auto-approval; that is controlled by reviewWorkflow (which uses static confidence only) |
| OpenRouter called (not mocked) | PASS | aiClassifier.js:105 — real fetch to https://openrouter.ai/api/v1/chat/completions |
| Model: anthropic/claude-haiku-4-5 | PASS | aiClassifier.js:114 |
| API key from env, never hardcoded | PASS | `process.env.OPENROUTER_API_KEY` — no hardcoded key |
| Temperature 0 | PASS | `temperature: 0` |
| json_object response format | PASS | `response_format: { type: 'json_object' }` |
| 25-second timeout | PASS | `AbortSignal.timeout(25000)` |
| Static classify() called BEFORE AI | PASS | step 1 of classify_ai |
| Only top-5 candidates sent to AI (not full 6,731) | PASS | `staticCandidates.slice(0, 5)` |
| AI prompted to SELECT not invent | PASS | SYSTEM_PROMPT: "Prefer codes from the provided candidates" |
| AI output JSON schema validated | PASS | hs_code, confidence, reasoning extracted with defaults |
| AI hs_code validated against corpus | PASS | VALID_HS_CODES Set built at module load from both corpora |
| Invalid AI code falls back to static top-1 | PASS | lines 221-225 — uses normaliseHs(staticTop.hsCode) when corpus check fails |
| OpenRouter failure non-fatal | PASS | try/catch → _degraded() → static fallback |
| No API key logging | PASS | No `console.log(apiKey)` anywhere in aiClassifier.js |
| No raw description logging | PASS | Only HS codes logged, not descriptions |
| SYSTEM_PROMPT isolates description as data | PASS | `PRODUCT DESCRIPTION: "${description}"` framing. Risk: no description truncation (see Security) |
| Prompt injection guard | PARTIAL | Description embedded in user message as quoted string. The `json_object` response format and strong system prompt reduce risk, but description is not sanitized or truncated before embedding |
| VALID_HS_CODES built from real corpus at load | PASS | Module-level from both tariff_records and richCodes |
| Response includes all 6 required fields | PASS | hs_code, hs_description, confidence, reasoning, alternatives, missing_information |
| Composite confidence formula weights sum to 1.0 | PASS | 0.55 + 0.25 + 0.10 + 0.05 + 0.05 = 1.00 |
| Output clamped [0,1] | PASS | Math.min(Math.max(score, 0), 1) |
| 90% composite threshold reachable | FAIL | **BUG-001** — max composite with /100 bug is 75.3% (verified by calculation). The threshold can never be reached |
| Example: AI=0.85, static=0.70, agree, >20 chars, gap>0.30 | FAIL | Composite = **66.9%** (not ~84% as intended). Static component = 0.70/100 × 0.25 = 0.00175 instead of 0.70 × 0.25 = 0.175 |

---

## 6. Phase 3.2 — Invoice → Worksheet

| Requirement | Status | Evidence |
|---|---|---|
| `POST /api/worksheets/from-classification` route exists | PASS | worksheets.js:358 |
| Route mounted in server/index.js | PASS | `app.use('/api/worksheets', require('./routes/worksheets'))` |
| `verifyToken` applied | PASS | Line 358: `verify` middleware + audit middleware |
| `company_id` from `req.user` only | PASS | `const { company_id, id: user_id } = req.user` — request body cannot override |
| Financial totals calculated server-side | PASS | Total FOB/CIF/duty/excise/VAT/surtax computed from line_items loop server-side |
| RBZ rate fetched from `exchange_rates` table | PASS | `getLatestRate('USD')` queries `exchange_rates WHERE currency = 'USD' ORDER BY effective_date DESC LIMIT 1` |
| `exchange_rate_source` stored | PASS | `'rbz_auto'` when RBZ rate found, `'manual'` fallback |
| `exchange_rate_date` stored | PASS | `rbzRow.effective_date` stored |
| Correct `company_id` in worksheet | PASS | Enforced from server session |
| Line items include `hs_code`, `hs_description` | PASS | Stored as JSON in `line_items` column |
| Line items include duty, VAT, excise, CBCA, licence | PASS | All included in line_items JSON from processingRoutes |
| "Save as Worksheet" button in LunaraeBOE.jsx | PASS | Line 1569 |
| Button disabled until classification complete | PASS | `disabled={!result?.line_items?.length}` |
| Button calls correct endpoint with `credentials:'include'` | PASS | Lines 1206-1220 |
| `handleClassificationApproved(index, approvedHs)` exists | PASS | Lines 1189-1198 |
| `onApproved` prop passed to ClassificationReviewModal | PASS | Line 1779 |
| ClassificationReviewModal accepts `onApproved` prop | PASS | Component signature line 56 |
| `onApproved(approvedHs)` called after successful approve | PASS | Lines 100-102 in ClassificationReviewModal |

---

## 7. Phase 3.3 — RBZ / SADC / Legacy

| Requirement | Status | Evidence |
|---|---|---|
| RBZ rate fetched from live PDF | PASS | rbzService → rbzParser.fetchAndParse() → RBZ PDF URL |
| RBZ rate stored in `exchange_rates` table | PASS | UPSERT by (currency, effective_date) |
| Scheduled RBZ refresh | PASS | server/intelligence/rbz/rbzScheduler.js |
| Stale rate handling | PASS | Preserves previous rows; sync skipped if date already exists |
| RBZ fallback if unavailable | PASS | Returns warning, worksheet created without rate (non-fatal) |
| SADC preferential rates in primary `/api/process/classify-items` path | FAIL | **PARTIAL** — `country` parameter is forwarded to `classify_ai()` context only. SADC duty rate resolution (`_resolveAgreement`) exists only in legacy customsEngine.js. processingRoutes.js uses `cl.tariff?.duty.general ?? null` — always applies general rate |
| SADC in legacy path | PASS | customsEngine.js:11 `SADC_COUNTRIES` list and rate resolution ✓ |
| Legacy routes return deprecation notices | PASS | `_engine_warning` field + console.warn on every redirected request |
| Legacy routes still accessible (not removed) | PASS | All redirected routes still respond with 200 + data |

---

## 8. AI Accuracy Benchmark

**BLOCKED — OPENROUTER_API_KEY not set in environment.**

The test harness (`server/customs/testing/aiClassifier.test.js`) was verified to be correctly structured:
- Suite A: 7 canonical test cases confirmed present
- Suite B: 17 BOE items confirmed present (from accuracy-report.json dataset)
- Accuracy formula: correct (top1Ct / valid.length × 100)
- Ambiguous items expected to score LOW: verified in test assertions (confidence < 50 OR alt >= 2)
- Static baseline: 41.2% top-1 (7/17) confirmed from accuracy-report.json

The test harness will run without crashing when the key is absent (falls back to static_fallback). However, due to **BUG-001** (confidence scale mismatch), even with the key set, the hybrid classifier will call AI for every item, and composite confidence will be capped at ~75%.

**Static baseline:** 41.2% top-1 (established and confirmed in accuracy-report.json)
**Hybrid AI benchmark:** BLOCKED (no key). Expected range: 55-70% top-1 if BUG-001 were fixed.

---

## 9. Security Findings

### CRITICAL — None

### HIGH — SEC-01: Unauthenticated Read of All Classification Reviews
**File:** `server/customs/review/reviewRoutes.js`, lines 22-96
**Problem:** `GET /pending`, `GET /all`, `GET /stats`, and `POST /classify` have NO `verifyToken` middleware. Any unauthenticated HTTP client can read the full review queue, all historical reviews, and stats across ALL companies.
**Impact:** PII exposure (goods descriptions from invoices of all companies), competitive intelligence leak, GDPR/privacy risk.
**Fix:** Add `verifyToken` to all four GET routes.

### HIGH — SEC-02: No Company Isolation in Classification Reviews
**File:** `server/customs/review/reviewStore.js`, `reviewRoutes.js`
**Problem:** The `classification_reviews` table has no `company_id` column. The `approve` and `reject` routes check authentication but do NOT verify that the review row belongs to the authenticated user's company. A user from Company A can approve a review for Company B if they know the integer ID.
**Impact:** Cross-tenant data manipulation; RBAC violation.
**Fix:** Add `company_id` column to `classification_reviews`, filter all queries by `req.user.company_id`, and add a migration column to 003_sprint3.sql.

### MEDIUM — SEC-03: Product Description Not Sanitized Before Prompt Embedding
**File:** `server/customs/aiClassifier.js`, `buildUserMessage()` line 138
**Problem:** The product description is embedded directly as `PRODUCT DESCRIPTION: "${description}"` without length-capping or sanitization. A malicious invoice with a 100,000-character description or a crafted prompt injection string can be submitted.
**Impact:** Prompt injection risk (low severity given json_object mode and strong system prompt); token cost DoS (very long descriptions sent to OpenRouter unchecked); potential rate-limit exhaustion.
**Fix:** Truncate description to ~500 characters in `buildUserMessage()`. Consider stripping control characters.

### LOW — SEC-04: reviewedBy Sent from Client (Ignored Server-Side)
**File:** `src/components/review/ClassificationReviewModal.jsx`, line 94
**Problem:** The modal sends `reviewedBy: userFullName || 'User'` in the request body. Although the server correctly ignores this field and uses `req.user` instead, it creates a misleading API contract.
**Impact:** None currently (server overrides the value). Could be a vulnerability if the server code changes.
**Fix:** Remove `reviewedBy` from the client request body.

### INFO — SEC-05: JWT_SECRET Falls Back to Hardcoded String in Non-Production
**File:** `server/middleware/auth.js`, line 4
**Status:** Pre-existing. `JWT_SECRET` falls back to `'lunarae-dev-only'` when not set. Acceptable for development but must be set before production (noted in PRODUCTION_SECURITY_CHECKLIST.md).

---

## 10. Data Integrity Findings

### DI-01: VAT Base Rate Default is 15% — Should Be 14.5%
**File:** `server/processing/processingRoutes.js`, line 39
**Problem:** `(cl.tariff.vat.rate || 15) / 100` — the fallback when tariff does not specify a VAT rate is 15%, but Zimbabwe's standard VAT rate is 14.5%. The tariff engine returns 14.5% for most goods. The 15% fallback applies only when the tariff record has no `vat.rate` field (edge cases).
**Impact:** Minor overcalculation of VAT by 0.5% for edge-case items. Legacy `customsEngine.js` correctly defaults to 14.5%.

### DI-02: Surtax NOT Included in VAT Base in Primary Path
**File:** `server/processing/processingRoutes.js`, line 49
**Problem:** `vat = (cif + duty + excise_usd) × vatRate`. Surtax is excluded from the VAT base.
**File (legacy):** `server/customs-engine/services/customsEngine.js`, line 61: `vatBase = cif + dutyAmt + surtaxAmt + exciseAmt`. The legacy engine DOES include surtax in the VAT base.
**Impact:** Calculation inconsistency between the primary classify-items path and the legacy /calculate path for goods with surtax (SI 50A/2025 items). Correction direction depends on ZIMRA's published formula — verify.

### DI-03: Excise Missing from Excel Sheet 3 Totals
**File:** `server/export/excelExporter.js`, lines 158-175
**Problem:** Sheet 3 "Tax Calculation" row total formula: `const total = duty + vat + surtax;` — `excise_usd` is NOT included. The column totals row also omits excise.
**Impact:** Sheet 3 total tax column understates tax for excisable goods (beer, spirits, fuel, tobacco).

### DI-04: Excise Missing from Excel Sheet 5 Financial Summary
**File:** `server/export/excelExporter.js`, lines 248-251
**Problem:** Sheet 5 shows `Customs Duty`, `VAT`, `Surtax`, then `TOTAL PAYABLE`. The `total_payable_usd` stored in the worksheets table IS correct (includes excise), but there is no "Excise Duty" line between `Customs Duty` and `VAT`, making the totals appear to not add up.
**Impact:** Auditor confusion; the numbers are mathematically correct but the itemization does not reconcile.

### DI-05: Sprint-3 Fields Missing from Excel Sheet 4
**File:** `server/export/excelExporter.js`, lines 204-230
**Problem:** Sheet 4 "Classification" does not include:
- `ai_hs_code` (Sprint 3 — AI's suggested code before validation)
- `ai_reasoning` (Sprint 3 — AI explanation)
- `reasons` (Sprint 3 — decision trail from reviewWorkflow)
- `approved_hs` (review outcome)
- Review status (approved/pending/auto_approved)
**Impact:** Reviewers cannot see AI reasoning in the exported document.

### DI-06: exchange_rate_source and exchange_rate_date Missing from Excel
**File:** `server/export/excelExporter.js`
**Problem:** Neither Sheet 1 nor Sheet 5 shows the `exchange_rate_source` or `exchange_rate_date` fields.
**Impact:** Audit trail incomplete — cannot determine if rate was RBZ-auto or manual from the Excel file alone.

---

## 11. Duplicate Systems Found

| Concern | Primary (authoritative) | Legacy (redirected/duplicated) | Status |
|---|---|---|---|
| HS classification | server/customs/classifier.js (6,731 records) | server/customs-engine/services/tariffService.js (68 records) | OK — legacy redirected to primary |
| Duty calculation | server/processing/processingRoutes.js | server/customs-engine/services/customsEngine.js | WARNING — different VAT formulas (see DI-02) |
| Excise calculation | processingRoutes.js via exciseService.calculateExcise | customsEngine.js via exciseService | OK — same formula via same service |
| CBCA check | server/customs/cbcaEngine.js | server/customs-engine/services/cbcaService.js | OK — legacy redirected to primary |
| Licence check | server/customs/licenceEngine.js | server/customs-engine/services/licenceService.js | OK — legacy redirected to primary |
| Surtax | server/customs/surtaxEngine.js | server/customs-engine/services/surtaxService.js | OK — legacy redirected to primary |
| SADC rates | NOT in primary classify-items path | customsEngine.js only | WARNING — SADC not available in primary path |
| Worksheet creation | from-classification route (primary) | from-boe route, manual create | OK — separate purposes |

---

## 12. Bugs Found

### BUG-001 — CRITICAL: Static Confidence Divided by 100 Unnecessarily (aiClassifier.js)
**File:** `server/customs/aiClassifier.js`, line 204
**Problem:** `const staticConfidence = Number(staticTop.confidence || 0) / 100;`
The `classify()` function in `classifier.js` returns confidence as a fraction in [0, 1] (e.g., 0.97 for a strong match). Dividing by 100 converts this to 0.0097, making the static component negligible in the composite formula.
**Impact:**
- Static confidence weight contributes only ~0.24% to the composite instead of 24%
- Maximum achievable composite confidence is 75.3% (not 100%)
- The 90% threshold can never be reached → cache never returns AI results (cache is effectively dead for AI items)
- Every API call to a previously seen item re-runs the full AI classification
- Composite confidence formula is dominated entirely by AI self-reported confidence
**Severity:** CRITICAL for cost and correctness
**Fix:** Remove the `/ 100` division on line 204. The staticConfidence variable is already in [0,1] range.
```js
// BEFORE (BUG):
const staticConfidence = Number(staticTop.confidence || 0) / 100;
// AFTER (FIX):
const staticConfidence = Number(staticTop.confidence || 0);
```

### BUG-002 — HIGH: AI Called Unconditionally Due to Scale Mismatch (hybridClassifier.js)
**File:** `server/processing/hybridClassifier.js`, lines 7 and 60
**Problem:** `CONFIDENCE_THRESHOLD = 90` is on a 0-100 scale. `staticConf = engineResult.classification?.confidence` comes from `customsDecisionEngine.evaluate()`, which returns `reviewResult.confidence` from `reviewWorkflow.js`, which returns `top.confidence` from `classify()`. The `classify()` function returns fractional values in [0, 1] (confirmed: "laptop computer" → 0.97). Therefore `0.97 < 90` is always true, and AI is called for every single item on every first request.
**Impact:** AI cost scales linearly with invoice size regardless of classification certainty. A 500-item invoice that is mostly routine goods pays for 500 OpenRouter API calls.
**Severity:** HIGH (cost and unintended behavior)
**Fix:** This fix cascades from BUG-001. After fixing BUG-001, `finalConf` from aiClassifier is on 0-100 scale (already correct). For the `staticConf < CONFIDENCE_THRESHOLD` check specifically, the threshold could be normalized to 0-1 scale: `const CONFIDENCE_THRESHOLD = 0.90` OR the evaluate() return can be scaled to 0-100. The cleanest fix is to adjust the threshold: `const CONFIDENCE_THRESHOLD = 90; // as-is` and multiply staticConf by 100 at the comparison point: `const needsAI = (staticConf * 100) < CONFIDENCE_THRESHOLD;`

### BUG-003 — HIGH: Auto-Approval and Tier Routing Never Trigger (reviewWorkflow.js)
**File:** `server/customs/review/reviewWorkflow.js`, lines 6-7
**Problem:** `CONFIDENCE_AUTO_APPROVE = 95` and `CONFIDENCE_WARNING = 80`. The `confidence` value compared against these thresholds is `top.confidence` from `classify()`, which is in [0, 1] range. Since max = 1.0 (or up to ~20 with learning boosts which add integers), the comparison `confidence >= 95` is always false, and `confidence >= 80` is always false.
**Result:** All items route to `pending_review` status. The `auto_approved` and `pending_warning` tiers never fire. The review queue will fill with items that should be auto-approved.
**Severity:** HIGH (functional — breaks the entire review tier system)
**Fix:** Either scale the thresholds to match the classifier output: `CONFIDENCE_AUTO_APPROVE = 0.95; CONFIDENCE_WARNING = 0.80;` and compare directly, OR scale the classifier output to 0-100 at the point of use. The learning boost code (`Math.round(learned.similarity * 90)`) also needs to be scaled consistently.

### BUG-004 — MEDIUM: Surtax Excluded from VAT Base in Primary Path
**File:** `server/processing/processingRoutes.js`, line 49
**Problem:** `vat = (cif + duty + excise_usd) * vatRate` — surtax not in VAT base, contrary to legacy engine.
**Severity:** MEDIUM (financial calculation discrepancy)
**Fix:** Add surtax to VAT base: `const vat = (cif + duty + excise_usd + surtax) * vatRate;`

### BUG-005 — MEDIUM: Excise Missing from Excel Sheets 3 and 5
**File:** `server/export/excelExporter.js`, line 163 and line 249
**Problem:** Sheet 3 total tax = duty + vat + surtax (no excise). Sheet 5 has no excise line item.
**Severity:** MEDIUM (compliance document is inaccurate for excisable goods)
**Fix:** Add `excise_usd` to Sheet 3 total; add Excise row to Sheet 5.

---

## 13. Production Readiness

| Area | Status | Notes |
|---|---|---|
| Build | PASS | Exit 0, 3163 modules, one chunk-size warning (non-blocking) |
| Server syntax | PASS | All 7 Sprint 3 server files pass `node --check` |
| Confidence scale | FAIL | BUG-001/002/003 — must fix before production |
| AI integration | PASS (structure) | OpenRouter correctly called, key from env, fallback works |
| AI cost control | FAIL | AI called unconditionally due to BUG-002 — no threshold savings realized |
| Review auth | PARTIAL | approve/reject gated, but reads are open (SEC-01) |
| Company isolation (reviews) | FAIL | No company_id in classification_reviews (SEC-02) |
| Company isolation (worksheets) | PASS | company_id enforced from session |
| RBZ integration | PASS | Live PDF fetch, DB storage, fallback on unavailable |
| Financial totals | PASS | Server-computed from line_items |
| Excel export | PARTIAL | 5 sheets present; excise missing from sheet 3/5; Sprint-3 fields missing from Sheet 4 |
| Migration | PASS | 003_sprint3.sql idempotent, non-destructive |
| SADC rates | PARTIAL | Available in legacy engine only; primary classify-items path uses general rates |
| AI benchmark | BLOCKED | No OPENROUTER_API_KEY in environment |

---

## 14. Must Fix Before Sprint 4

1. **BUG-001** — Remove `/100` from `aiClassifier.js` line 204. This single line fix restores correct composite confidence weighting.

2. **BUG-002** — Normalize the threshold comparison in `hybridClassifier.js`. After BUG-001 fix, also normalize the `staticConf < CONFIDENCE_THRESHOLD` check so the cache actually serves AI results above the threshold.

3. **BUG-003** — Scale `reviewWorkflow.js` thresholds from 95/80 to 0.95/0.80 (or scale confidence to 0-100 before comparison). This fix is required for auto-approval and the warning tier to function.

4. **SEC-01** — Add `verifyToken` to GET `/pending`, GET `/all`, GET `/stats`, and POST `/classify` in `reviewRoutes.js`.

5. **SEC-02** — Add `company_id` column to `classification_reviews`, populate from `req.user.company_id` on insert, and filter all queries by company_id. Requires a new migration.

---

## 15. Can Wait

1. **DI-01** — VAT default rate 15% vs 14.5% (edge cases only; most goods resolved via tariff lookup).
2. **DI-02** — Surtax in VAT base discrepancy (BUG-004) — verify against ZIMRA published formula before fixing.
3. **DI-03/04** — Excise in Excel Sheets 3 and 5 (BUG-005).
4. **DI-05** — Sprint-3 fields (ai_reasoning, reasons, approved_hs) in Excel Sheet 4.
5. **DI-06** — exchange_rate_source / exchange_rate_date in Excel.
6. **SEC-03** — Description truncation in prompt builder (low risk; medium cost risk).
7. **SADC rates** in primary classify-items path — requires passing country to duty-rate lookup, not just to AI classifier.
8. Build chunk size warning (1.5 MB main bundle) — code-split LunaraeBOE.jsx.

---

## 16. Sprint 4 Recommendation

Sprint 3 delivered a working AI-augmented customs intelligence system. The architecture decisions are sound: the hybrid classifier, corpus validation, degraded fallback, company-isolated worksheet creation, and RBZ rate auto-fetch are all production-quality implementations. The bugs identified are fixable in under a day of focused engineering:

- BUG-001/002/003 are all manifestations of the same confidence scale decision made during initial implementation and require three small, targeted fixes.
- SEC-01/SEC-02 require adding middleware and a migration, not a rearchitecture.

**Recommended Sprint 4 gate:** Start with a 3-hour bug-fix session addressing BUG-001/002/003 and SEC-01/SEC-02. Then run the AI accuracy benchmark (`node server/customs/testing/aiClassifier.test.js`) with a real OPENROUTER_API_KEY to establish the actual hybrid classifier improvement over the 41.2% static baseline. Only proceed to new Sprint 4 features after the benchmark passes and the review tier system is demonstrably working.

**Sprint 4 candidates (in priority order):**
1. SADC preferential rates in primary classify-items path
2. Excise in Excel financial summary (DI-03/04/05)
3. Company-scoped review board in SuperAdmin
4. Worksheet-level review and sign-off workflow
5. Batch re-classification trigger when new tariff data arrives
