# Sprint 5 Discovery Audit
**Lunarae Customs Intelligence Platform**
**Audit Date:** 2026-08-24
**Auditor:** Sprint 5 Pre-Implementation Review

---

## 1. Executive Summary

Lunarae has a working end-to-end customs intelligence pipeline: invoice upload → AI+static hybrid classification → human review → worksheet → 5-sheet Excel export. All major Sprints 1–4 features are present in code and the core data flow is functional.

**What works well:** The hybrid classifier (cache → 6,731-record static engine → OpenRouter AI fallback) is architecturally sound. Tenant isolation is solid in worksheets, reviews, and most routes. The Excel workbook is production-grade. The RBZ exchange rate auto-fetch is live. The ASYCUDA XML structure exists and follows the correct format for file-based submission.

**The biggest structural problem** is a **split between two parallel BOE workflows that are not connected**. The legacy `LunaraeBOE.jsx` page uses an inline HS_KNOWLEDGE JavaScript hash (a few hundred codes), performs its own duty calculations, generates XML client-side, and saves BOEs to the `boes` table. The new pipeline (invoice ingest → classify-items → worksheet → Excel) saves to `worksheets`. A clearing clerk gets two different results depending on which flow they use, and neither flow produces a complete, reviewable, signed-off declaration document that includes the other's data.

**Key production blockers:** (1) The AI classification learning system is silently disabled — `reviewWorkflow.js` hardcodes `learned = null`. Human approvals collect into `classification_feedback` but never influence future results. (2) `/api/customs/evaluate` has no authentication — the full customs decision engine is publicly accessible. (3) The job queue background processor produces incomplete tax calculations (VAT = 0, no excise). (4) Admin-created tariff rules default to 15% VAT, while the calculation engine correctly uses 14.5%.

**What Sprint 5 must accomplish:** Unify the two BOE flows into one professional declaration workspace, activate the learning pipeline, close the security gap on the evaluate endpoint, and extend the review workspace so clearing clerks can see AI reasoning, edit HS codes, and produce a complete declaration-ready document.

---

## 2. Capability Matrix

### 2A — Customs Intelligence

| Capability | Status | Notes |
|---|---|---|
| HS classification (static) | **COMPLETE** | 6,731-record `lunarae_knowledge_base.json`, keyword + synonym scoring |
| AI classification | **COMPLETE** | OpenRouter / Claude Haiku 4.5, composite confidence formula |
| Hybrid classifier | **COMPLETE** | Cache → engine → AI when static confidence < 90% |
| HS descriptions in output | **COMPLETE** | Returned in `hs_description` field from processingRoutes |
| Alternative classifications | **COMPLETE** | AI alternatives + static candidates array |
| Confidence scores | **COMPLETE** | [0,1] internally, [0,100] public/API/cache |
| Classification rationale | **COMPLETE** | `reasoning`, `classification_basis`, `reasons` arrays |
| Evidence fields | **COMPLETE** | `evidence` object: `classification_basis`, `missing_information`, `corpus_validated` |
| Reviewer override (change HS) | **COMPLETE** | ReviewCenter UI + `POST /api/customs/review/approve` |
| Reviewer reason (notes) | **COMPLETE** | `notes` field persisted in `classification_reviews` |
| Feedback dataset | **COMPLETE** | `classification_feedback` table with outcome, reviewer_reason |
| Review event audit trail | **COMPLETE** | `classification_review_events` — append-only, immutable |
| **Learning workflow** | **BROKEN** | `reviewWorkflow.js` line 163: `const learned = null` — hardcoded. `_findLearned` and `_applyLearning` functions exist but are never called. Human approvals accumulate in `classification_feedback` but do not influence any future classification. |

### 2B — Customs Calculations

| Capability | Status | Notes |
|---|---|---|
| CIF calculation | **COMPLETE** | `fob * (1 + freightShare + insuranceShare)`; defaults 0.5% freight + 0.1% insurance |
| Duty calculation | **COMPLETE** | Tariff engine → `tariff.duty.general` rate applied to CIF |
| Excise duty | **COMPLETE** | `exciseService.getExcise(hs)` per line item; included in VAT base |
| VAT (14.5%) | **PARTIAL** | Correct 14.5% fallback in `processingRoutes.js:39`. **Bug:** `tariffRoutes.js:78` defaults VAT to 15% for admin-created rules — inconsistency |
| Surtax | **COMPLETE** | `surtaxEngine.js`; surtax on CIF per SI 50A/2025 |
| CBCA levy | **COMPLETE** | `cbcaEngine.js`; triggered by FOB ≥ USD 1,000 or commodity category |
| Import licences | **COMPLETE** | `licenceEngine.js`; per SI 122/2017 |
| SADC preferential rates | **PARTIAL** | Present in 68-record `tariffCodes.json` rich corpus only. The 6,731-record knowledge base has no SADC column. Most items classified from the large KB get no SADC rate. |
| RBZ exchange rate | **COMPLETE** | Live PDF fetch from RBZ, `exchange_rates` DB table, auto-applied on worksheet export |

### 2C — Documents

| Capability | Status | Notes |
|---|---|---|
| Invoice upload | **COMPLETE** | Multer; PDF, DOCX, TXT, CSV, XML; 20 MB limit (50 MB at invoice route) |
| Invoice extraction | **COMPLETE** | `extractFromFile` → text + tables; OCR optional (Tesseract not installed) |
| Classification from extraction | **COMPLETE** | `POST /api/process/classify-items` via `classifyChunk` |
| Worksheet creation | **COMPLETE** | `POST /api/worksheets` and `POST /api/worksheets/from-classification` |
| Worksheet approval workflow | **COMPLETE** | Status: draft → reviewed → approved → exported |
| Excel export | **COMPLETE** | 5-sheet workbook (Worksheet, Cargo Lines, Tax Calculation, Classification, Financial Summary) |
| PDF export | **MISSING** | No PDF generation exists anywhere in the codebase |
| XML export | **PARTIAL** | Client-side only in `LunaraeBOE.jsx:generateASYCUDAXml()`. Not available from the Worksheet page. Not server-side. |
| ASYCUDA World direct API | **MISSING** | No HTTP calls to ASYCUDA World server. File download only. |

### 2D — Cargo Coverage

| Category | KB Records | Enriched Records | Classification | Calculations | Flags | Overall |
|---|---|---|---|---|---|---|
| General commercial | 6,731 total | 68 total | **COMPLETE** | **COMPLETE** | **COMPLETE** | **COMPLETE** |
| Hides / raw leather (Ch. 41) | 38 | 0 | **PARTIAL** | **PARTIAL** | UNVERIFIED | **PARTIAL** |
| Leather articles (Ch. 42) | 22 | 0 | **PARTIAL** | **PARTIAL** | UNVERIFIED | **PARTIAL** |
| Vehicles (Ch. 87) | 172 | 5 | **PARTIAL** | **PARTIAL** | **COMPLETE** (SI 157/2024 age check) | **PARTIAL** |
| Machinery / industrial (Ch. 84) | 589 | 6 | **COMPLETE** | **PARTIAL** (no SADC) | UNVERIFIED | **PARTIAL** |
| Electrical goods (Ch. 85) | 348 | 7 | **COMPLETE** | **PARTIAL** (no SADC) | UNVERIFIED | **PARTIAL** |

Notes: "PARTIAL" on calculations = duty rate retrieved but no SADC preferential rate from 6,731-record KB. "UNVERIFIED" on flags = no labelled test data to confirm correct CBCA/licence triggers for the category.

### 2E — Operations

| Capability | Status | Notes |
|---|---|---|
| Review queue (3 tiers) | **COMPLETE** | auto_approved / pending_warning / pending_review |
| Audit trail | **COMPLETE** | `classification_review_events` + `audit` middleware on key routes |
| User management | **COMPLETE** | `UserManagement.jsx` + `GET /api/admin/users` |
| Company/tenant management | **COMPLETE** | `CompanyDashboard.jsx` + `/api/company/*` |
| Super-admin dashboard | **COMPLETE** | KPIs: users, companies, BOEs, XML downloads, revenue |
| Customs KPI reporting | **PARTIAL** | `GET /api/reporting/customs` exists (super_admin only). No company-level customs dashboard. No review rate, AI→human change rate, or confidence distribution. |
| BOE history | **COMPLETE** | `BoeHistory.jsx` + `GET /api/boes` with search/filter |
| Worksheet history | **COMPLETE** | `Worksheet.jsx` list view |
| Activity history | **COMPLETE** | `ActivityCenter.jsx` + audit logs |
| Processing job queue | **PARTIAL** | Background async processing exists but produces incomplete calculations (VAT=0, no excise, no AI enrichment) |

### 2F — Security

| Area | Status | Notes |
|---|---|---|
| Authentication | **COMPLETE** | HttpOnly JWT cookie + Bearer header fallback |
| Authorization (roles) | **COMPLETE** | `requireRole` middleware |
| Tenant isolation — worksheets | **COMPLETE** | `company_id = req.user.company_id` on all worksheet queries |
| Tenant isolation — reviews | **COMPLETE** | Sprint 3.1 + Sprint 4 migrations |
| Tenant isolation — BOEs | **COMPLETE** | `company_id` enforced in `boes.js` |
| **`/api/customs/evaluate` auth** | **MISSING** | `evaluateRoutes.js` has NO `verifyToken`. Full decision engine publicly accessible. |
| `/api/invoice/extract` auth | **UNVERIFIED** | Intentionally unauthenticated (matches `/api/extract` behaviour). Consider if acceptable. |
| Upload security | **COMPLETE** | MIME type + extension + size limit; `securityValidator.js` |
| Rate limiting | **COMPLETE** | AI: 30/15min; extract: 20/15min; general: 200/15min |
| Secret management | **COMPLETE** | `.env` loaded first; JWT_SECRET enforced in production |
| OPENROUTER_API_KEY exposure | **COMPLETE** | Server-side only; never in frontend |

---

## 3. Workflow Trace — Professional Clearing Clerk

**Starting point:** "User receives a commercial invoice."

| Step | Action | Endpoint / File | Status | Notes |
|---|---|---|---|---|
| 1 | Upload invoice | `POST /api/invoice/extract` (or `/api/invoice/ingest`) | **COMPLETE** | Returns text + tables |
| 2 | Extract invoice data | `extractFromFile` → `parseInvoiceWithAI` | **COMPLETE** | Returns rows with description, qty, value, currency |
| 3 | Identify cargo lines | `InvoiceReviewGrid.jsx` | **COMPLETE** | User can edit/correct rows before classifying |
| 4 | Classify HS codes | `POST /api/process/classify-items` | **COMPLETE** | Returns hs_code, duty, excise, VAT, surtax, confidence, AI reasoning |
| 5 | See AI reasoning | `classification_reasoning`, `ai_reasoning` fields | **PARTIAL** | Fields present in API output; ReviewCenter shows `reasons` array but no dedicated AI explanation panel in the BOE flow |
| 6 | See alternative HS codes | `alternatives`, `static_candidates` in output | **PARTIAL** | Alternatives in API; no dedicated UI panel in BOE page |
| 7 | Review regulatory flags | `cbca_required`, `import_licence_required`, `regulatory_flags` | **COMPLETE** | CBCA + licence shown in classification output |
| 8 | Review duty/tax implications | Line-level duty, VAT, excise, surtax amounts | **COMPLETE** | All calculated and returned |
| 9 | Change HS code | `POST /api/customs/review/approve` with different `approvedHs` | **COMPLETE** | Reviewer override with notes enforcement |
| 10 | Record reason | `notes` field | **COMPLETE** | Required when HS code is changed |
| 11 | Approve classification | `POST /api/customs/review/approve` | **COMPLETE** | Updates review status to `approved` |
| 12 | Generate worksheet | `POST /api/worksheets/from-classification` | **COMPLETE** | Auto-fetches RBZ rate, calculates totals |
| 13 | Export Excel | `GET /api/worksheets/:id/export` | **COMPLETE** | 5-sheet xlsx |
| 14 | Generate XML | Client-side only (`generateASYCUDAXml` in `LunaraeBOE.jsx`) | **PARTIAL** | XML available from old BOE flow only; Worksheet page has no XML button |
| 15 | Prepare ASYCUDA | File download — no direct API submission | **PARTIAL** | File produced; clerk must upload manually to ASYCUDA World |
| 16 | Audit trail | `classification_review_events`, `audit` middleware | **COMPLETE** | Full decision history persisted |

**The workflow stops at step 14.** After approving a classification and generating a worksheet, the clearing clerk cannot generate XML from the worksheet. The XML generator lives in the legacy BOE page only and uses data from the old flow, not from the worksheet/classification system.

---

## 4. Cargo Category Assessment

| Category | HS Chapters | KB Records | Can Classify? | Calculations | CBCA / Licence | Vehicle Age Check | Status |
|---|---|---|---|---|---|---|---|
| General commercial goods | Multiple | 6,731 | Yes | Complete | Complete | N/A | **COMPLETE** |
| Hides (raw) | 41 | 38 | Partial | Partial (no SADC) | UNVERIFIED | N/A | **PARTIAL** |
| Leather articles | 42 | 22 | Partial | Partial (no SADC) | UNVERIFIED | N/A | **PARTIAL** |
| Vehicles / automobiles | 87 | 172 | Yes (172 records) | Partial (no SADC) | Complete (CBCA always) | Complete (SI 157/2024) | **PARTIAL** |
| Industrial machinery | 84 | 589 | Yes | Partial (no SADC) | UNVERIFIED | N/A | **PARTIAL** |
| Electrical goods | 85 | 348 | Yes | Partial (no SADC) | UNVERIFIED | N/A | **PARTIAL** |

**Notes:**
- "Partial classification" for hides/leather means the KB has enough records to return candidates, but accuracy is unverified without labelled test data.
- All cargo categories benefit from AI classification fallback when static confidence < 90%.
- SADC rates are only present for 68 enriched records in `tariffCodes.json`. The majority of classifications from the 6,731-record KB will not apply SADC preferential duty.
- Accuracy claims for any category are UNVERIFIED without a labelled ground-truth dataset.

---

## 5. ASYCUDA / XML Assessment

### What Exists

The function `generateASYCUDAXml()` in `src/pages/LunaraeBOE.jsx` (lines 566–724) generates XML client-side. It is called on "Generate BOE" and the result is:
1. Saved as `xml_data` in the `boes` table (via `POST /api/boes`)
2. Available as a download from `BoeHistory.jsx`

### XML Format

The XML uses a custom `<ASYCUDA>` root element with sections: `Property`, `Identification`, `Traders`, `Declarant`, `General_information`, `Transport`, `Valuation`, and per-line `<Item>` blocks. Tax lines use codes 101 (duty) and 102 (VAT at 14.5%).

### ASYCUDA World Compatibility

The format **resembles** ASYCUDA World's XML import format but has not been validated against the official ASYCUDA World XSD schema. Known gaps:

- Country of origin is **hardcoded** to `"ZA"` (South Africa) in all `<Country_of_origin_code>` elements regardless of actual origin
- `<Declarant_code>` uses `importer_tin` which is not collected or validated
- `<Location_of_goods>` is hardcoded to `LOC07`
- `<Kind_of_packages_code>` is hardcoded to `15`
- No `<Licence_number>` validation — uses `"REQD"` or `"OGIL"` string
- Extended customs procedure hardcoded to `4000`
- No SADC treatment codes in the XML

### Direct API Integration

**There is no direct ASYCUDA World API integration.** The system produces a file that the clearing clerk must upload manually to ASYCUDA World. This is correctly documented as "ASYCUDA preparation/export", not "integration."

### From Worksheet Page

**The Worksheet page has no XML export capability.** XML is only available from the legacy BOE flow. A clearing clerk who uses the modern invoice → classify-items → worksheet workflow cannot generate XML without switching to the old BOE page and re-entering data.

---

## 6. Export Assessment

| Format | Status | Location | Sheets / Content |
|---|---|---|---|
| Excel (.xlsx) | **COMPLETE** | `GET /api/worksheets/:id/export` → `excelExporter.js` | 5 sheets: Worksheet overview, Cargo Lines (17 cols), Tax Calculation, Classification Details, Financial Summary |
| XML (ASYCUDA) | **PARTIAL** | Client-side in `LunaraeBOE.jsx` only | Custom `<ASYCUDA>` format; not validated against ASYCUDA XSD |
| PDF | **MISSING** | Does not exist | No PDF library installed |
| Printable worksheet | **MISSING** | Browser print only; no print-optimised layout | — |
| Declaration summary | **MISSING** | No standalone declaration summary document | — |
| Classification report | **MISSING** | No per-consignment classification report export | — |
| Audit report | **MISSING** | Audit data exists in DB; no exportable report format | — |

---

## 7. Review Workflow Assessment

The review workflow is functional but the learning engine is disabled.

**How it currently works:**
1. `classifyItem` in `hybridClassifier.js` calls `customsDecisionEngine.evaluate()`
2. `evaluate()` calls `reviewClassification()` which runs the static classifier and persists to `classification_reviews`
3. If `staticConf * 100 < 90`, AI is called and composite confidence computed
4. Result routed to: `auto_approved` (≥ 0.95) / `pending_warning` (≥ 0.80) / `pending_review` (< 0.80)
5. Reviewer sees pending items in `ReviewCenter.jsx` (embedded in SuperAdmin)
6. Reviewer can override HS code + add notes; approval recorded in `classification_review_events` and `classification_feedback`

**What is broken:**

`reviewWorkflow.js:163`: `const learned = null` — the learning lookup is disabled. The functions `_refreshCache()`, `_findLearned()`, and `_applyLearning()` exist and are correct but never called. Historical approvals do not improve future classification.

**Note:** `customsDecisionEngine.evaluate()` calls `reviewClassification()` which PERSISTS a DB record on every classification. This means every `classify-items` call creates a `classification_reviews` row — even for auto-approved items. At scale this table will grow extremely fast (one row per cargo line per invoice).

---

## 8. Management Intelligence Assessment

### Available Now

| KPI | Available | Source |
|---|---|---|
| Total users | Yes | `GET /api/admin/dashboard` |
| Total companies | Yes | `GET /api/admin/dashboard` |
| BOEs generated (total) | Yes | `GET /api/admin/dashboard` |
| XML downloads | Yes | `GET /api/admin/dashboard` (from `system_logs`) |
| Estimated monthly revenue | Yes | Computed from plan prices |
| Classification stats (auto/pending/approved) | Yes | `GET /api/customs/review/stats` |
| Classification accuracy | Yes | Computed in `reviewStore.getStats()` |
| Invoice upload timeline | Yes | `GET /api/invoice/timeline/:id` |
| Top HS codes (from invoices) | Yes | `GET /api/invoice/analytics/hscodes` |
| Top suppliers | Yes | `GET /api/invoice/analytics/suppliers` |

### Missing — Cannot be built from current data

| KPI | Gap |
|---|---|
| Declarations processed per company | `boes` table has no line-item count; `worksheets` table separate |
| AI → human change rate | `classification_feedback` has `outcome='changed'` but no company dashboard exposes this |
| Average processing time per invoice | `processing_ms` returned by ingest but not stored in DB |
| Duty exposure by company / period | Would require joining worksheets + line_items (stored as JSON blob) |
| Confidence distribution across classifications | Not aggregated — would need query over `classification_reviews` |
| Cargo category breakdown | `classification_reviews.suggested_hs` prefix would enable this |
| Rejected classification rate per company | Available from `classification_feedback` but not exposed |

---

## 9. Security Assessment

### Confirmed Gaps

**SEC-001 (HIGH): `/api/customs/evaluate` is unauthenticated**
- File: `server/customs/evaluateRoutes.js:11`
- `router.post('/')` with no `verifyToken` middleware
- The full customs decision engine (tariff, CBCA, licence, surtax, review persist) is publicly callable
- Any unauthenticated user can call this endpoint and create rows in `classification_reviews`
- Fix: Add `verifyToken` to the route

**SEC-002 (LOW-MEDIUM): `/api/invoice/extract` is unauthenticated**
- File: `server/invoice/invoiceRoutes.js:110`
- Accepts file uploads without authentication
- Intentional design choice (mirrors `/api/extract`) but creates an unauthenticated file upload surface
- Risk: server-side file processing abuse; mitigated by size limits and file type filtering

**SEC-003 (LOW): Admin tariff rule VAT default = 15%**
- File: `server/customs/intelligence/tariffRoutes.js:78,86`
- `vat_rate ?? 15` — should be `14.5`
- Admin-created rules will apply incorrect VAT rate unless manually corrected

### Confirmed Good

- `company_id` is always read from `req.user`, never from request body, across all worksheet, review, and BOE routes
- JWT is HttpOnly cookie; no localStorage JWT remaining after Sprint 2.1
- Upload limits enforced at multer level + environment variable `MAX_UPLOAD_SIZE_MB`
- Rate limiting on all AI, extract, and payment endpoints
- `OPENROUTER_API_KEY` never sent to frontend

---

## 10. Performance Assessment

### Real Bottlenecks Identified

**PERF-001 (HIGH): Every classify-items call creates a DB row**
- `evaluate()` calls `reviewClassification()` which calls `reviewStore.insertReview()` on every item
- A 50-line invoice creates 50 `classification_reviews` rows, even for auto-approved items
- At scale this becomes a write-heavy table with no archiving strategy

**PERF-002 (MEDIUM): Double evaluation path**
- `hybridClassifier.classifyItem()` calls `customsDecisionEngine.evaluate()`
- `evaluate()` calls `reviewClassification()` which calls `classify()`
- But `aiClassifier.classify_ai()` also calls `classify()` directly for static candidates
- The static classifier is called at least twice per item when AI is invoked

**PERF-003 (MEDIUM): Background job queue loses calculation fidelity**
- `processJobAsync` in `processingRoutes.js:180` does not call the full per-item tax calculation
- VAT = 0, no excise, no AI enrichment for background jobs
- A 1,000-item invoice processed in background will have incorrect totals

**PERF-004 (LOW): Knowledge base loaded at module require time**
- Both `lunarae_knowledge_base.json` (6,731 records) and `tariffCodes.json` (68 records) loaded into memory at startup by `classifier.js` and `tariffEngine.js`
- Two separate `require()` calls in `aiClassifier.js` load the same files again (Node.js caches — not a real memory issue, but worth noting)

**PERF-005 (LOW): No pagination on `classification_review_events`**
- `getEvents(id, companyId)` returns all events for a review without a LIMIT clause

---

## 11. Database Gap Analysis

### Tables That Exist (confirmed from code)

| Table | Purpose |
|---|---|
| `users` | Auth + profile |
| `companies` | Tenant |
| `subscriptions` | Billing |
| `subscription_plans` | Plan config |
| `boes` | Legacy BOE records with xml_data |
| `worksheets` | New worksheet pipeline |
| `classification_reviews` | Review queue |
| `classification_review_events` | Append-only decision audit trail |
| `classification_feedback` | Human-approved ground truth |
| `exchange_rates` | RBZ rates |
| `learned_classifications` | DB-driven HS overrides (queried in `evaluate`) |
| `tariff_rules` | Admin-managed tariff overrides |
| `tariff_versions` | Version history for tariff rules |
| `licence_rules` | Admin-managed licence rules |
| `cbca_rules` | Admin-managed CBCA rules |
| `invoice_parse_corrections` | Supplier learning corrections |
| `processing_jobs` | Async background job queue |
| `audit_logs` | General audit middleware output |
| `system_logs` | XML download tracking |

### Missing / Needed

| Table | Purpose | Priority |
|---|---|---|
| Worksheet `line_items` as own table | Currently stored as JSON blob in `worksheets.line_items` — prevents SQL-level reporting on duty/confidence/HS per line | P2 |
| `declaration_documents` | Track XML files generated per worksheet for audit | P2 |
| Classification stats aggregation | Materialised view or summary table for dashboard KPIs (confidence distribution, AI→human rate) | P2 |
| `invoice_uploads` | Currently in `upload_timeline` table; confirm schema | P3 |

### Missing Indexes

| Table | Column | Impact |
|---|---|---|
| `classification_reviews` | `suggested_hs` prefix search | Cargo category analytics |
| `worksheets` | `invoice_number` | Invoice-based lookup |
| `boes` | `status` | Status filtering at scale |

---

## 12. API Gap Analysis

### Routes That Exist

`/api/auth/*`, `/api/company/*`, `/api/invite/*`, `/api/boes/*`, `/api/admin/*`, `/api/subscription/*`, `/api/payments/*`, `/api/customs/evaluate`, `/api/customs/review/*`, `/api/customs/shadow/*`, `/api/customs/intelligence/*`, `/api/process/classify-items`, `/api/process/queue`, `/api/process/jobs`, `/api/invoice/*`, `/api/worksheets/*`, `/api/intelligence/rbz/*`, `/api/reporting/*`, `/api/audit/*`, `/api/onboarding/*`

### Missing Routes

| Route | Purpose | Priority |
|---|---|---|
| `POST /api/worksheets/:id/xml` | Generate ASYCUDA XML from a completed worksheet server-side | P1 |
| `GET /api/customs/review/company-stats` | Per-company review KPI dashboard | P2 |
| `GET /api/worksheets/:id/pdf` | PDF export of worksheet | P2 |
| `POST /api/customs/evaluate` (with auth) | Same as existing but with `verifyToken` | P0 |
| `GET /api/reporting/classification-dashboard` | Classification confidence, AI→human rate, HS category breakdown | P2 |
| `POST /api/customs/review/classify` (bulk) | Batch classification for multiple descriptions | P3 |

---

## 13. Frontend Gap Analysis

### Pages That Exist

Landing, Login, Register, ForgotPassword, AcceptInvite, Dashboard, LunaraeBOE, Worksheet, BoeHistory, SuperAdmin (with embedded ReviewCenter), InvoiceAnalytics, CustomsIntelligence, ImportCostSimulator, CompanyDashboard, UserManagement, ActivityCenter, Checkout, PaymentHistory, ZimraBOEViewer

### Gaps

| Missing | Priority | Notes |
|---|---|---|
| XML export button on Worksheet page | **P0** | Clearing clerks cannot generate XML from the modern workflow |
| AI reasoning panel in BOE classification view | **P1** | AI alternatives and reasoning not shown to user in classify-items flow |
| Dedicated Review page (standalone, not in SuperAdmin) | **P1** | ReviewCenter embedded in SuperAdmin — company staff can't access if they lack super_admin role |
| Classification confidence summary before approving | **P1** | No visual showing which items are low-confidence / need review |
| Declaration summary / print view | **P2** | No printable declaration document |
| Company-level customs dashboard | **P2** | No company-facing KPIs (review rate, confidence trends, duty totals) |
| Vehicle age check UI input | **P2** | `checkVehicleAgeCompliance` exists but no year-of-manufacture input in BOE flow |
| PDF export from worksheet | **P2** | No PDF library installed |

---

## 14. Duplicate / Legacy Systems

| System | Primary | Legacy | Recommendation |
|---|---|---|---|
| Customs decision engine | `server/customs/customsDecisionEngine.js` (6,731 records) | `server/customs-engine/services/customsEngine.js` (68 records) | Keep both — legacy used for calculate/vehicle/restriction routes. Do NOT remove legacy engine yet. |
| BOE routes | `/api/customs/evaluate` → primary | `/api/customs/calculate` → redirected to primary | Legacy route still active with deprecation warning; clean up in Sprint 6 |
| HS classification | `server/customs/classifier.js` (6,731) | `server/customs-engine/services/tariffService.js` (68) | Keep both — legacy still used by `GET /api/customs/lookup/:hsCode` |
| **BOE workflow (frontend)** | New: invoice → classify-items → worksheet | Old: `LunaraeBOE.jsx` HS_KNOWLEDGE hash + client-side XML | **Critical:** These are entirely separate workflows saving to different tables. Must be unified in Sprint 5. |
| `/api/extract` vs `/api/invoice/extract` | `invoiceRoutes.js` (Phase 2, full pipeline) | `server/index.js` inline `/api/extract` (basic text only) | Legacy `/api/extract` still active; `LunaraeBOE.jsx` uses it. Consider migration path. |

---

## 15. Key Findings Summary

1. **BLOCKER:** Learning workflow disabled — `reviewWorkflow.js:163` hardcodes `const learned = null`; the feedback dataset grows but never feeds back into classifications.

2. **SECURITY:** `POST /api/customs/evaluate` has no authentication — full customs engine is publicly accessible.

3. **CRITICAL GAP:** No XML export from the Worksheet page — clearing clerks in the modern workflow cannot produce ASYCUDA-ready output.

4. **ARCHITECTURAL:** Two parallel BOE workflows exist and write to different tables (`boes` vs `worksheets`). The old workflow uses a 549-code inline hash; the new workflow uses the 6,731-record engine. A clerk gets different results from each.

5. **BUG:** Background job queue (`processJobAsync`) produces VAT = 0 and no excise for all items — large invoice async processing produces incorrect totals.

6. **BUG:** Admin tariff rule creation defaults VAT to 15% instead of 14.5%.

7. **BUG:** ASYCUDA XML hardcodes `Country_of_origin_code` to `ZA` for all items regardless of actual origin.

8. **PARTIAL:** SADC preferential rates exist only for 68 enriched records. Most classified items get no SADC rate, even when origin qualifies.

9. **MISSING:** No PDF export anywhere in the system.

10. **MISSING:** ReviewCenter is embedded in SuperAdmin. Company staff without `super_admin` role cannot access the review queue.

11. **PERFORMANCE:** `classification_reviews` grows by one row per cargo line per every classify-items call — including auto-approved items. Will become large quickly.

12. **UNVERIFIED:** AI classification accuracy for hides, leather, vehicles, industrial goods has no labelled ground-truth test data. Cannot claim accuracy figures.

13. **COMPLETE AND DO NOT TOUCH:** Worksheet CRUD, Excel export, RBZ rate service, hybrid classifier core, tenant isolation on review/worksheet routes, authentication infrastructure, payment system.
