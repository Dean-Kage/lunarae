# Sprint 5 Implementation Plan
**Lunarae Customs Intelligence Platform**
**Prepared:** 2026-08-24

---

## Constraints (Non-Negotiable)

- DO NOT rebuild the worksheet system
- DO NOT rebuild Excel export
- DO NOT create another customs classifier
- DO NOT create another customs engine
- DO NOT duplicate payment systems
- DO NOT remove working functionality
- DO NOT modify production code without a corresponding feature being delivered
- DO NOT claim ASYCUDA integration without evidence
- DO NOT claim classification accuracy without labelled data

---

## Priority Levels

| Level | Definition |
|---|---|
| **P0** | Security / data integrity blocker. Must ship before any other new features. |
| **P1** | Blocks the primary clearing clerk workflow. Day-1 usability. |
| **P2** | Significant operational gap. Sprint 5 core scope. |
| **P3** | Enhancement / future sprint candidate. Low risk to defer. |

---

## P0 — Security & Correctness Fixes

### P0.1 — Authenticate `/api/customs/evaluate`

**Why needed:** The full customs decision engine (duty, CBCA, licence, surtax, DB writes) is publicly accessible without authentication. Any anonymous caller can evaluate commodities and write to `classification_reviews`.

**What exists:** `server/customs/evaluateRoutes.js` mounts `router.post('/')` with no middleware.

**What to add:** Add `verifyToken` middleware to the evaluate route.

**Files affected:**
- `server/customs/evaluateRoutes.js` — add `verifyToken` to the route

**Change:**
```js
// Before:
router.post('/', async (req, res) => {
// After:
router.post('/', verifyToken, async (req, res) => {
```

**DB changes:** None.

**API changes:** `POST /api/customs/evaluate` now returns 401 for unauthenticated requests.

**Frontend changes:** Any frontend caller must be authenticated. `LunaraeBOE.jsx` already passes `credentials: 'include'`, so no change needed there. Verify `ImportCostSimulator.jsx` also passes credentials.

**Testing:** Confirm unauthenticated POST to `/api/customs/evaluate` returns 401. Confirm authenticated POST still returns 200.

**Risk:** Low. One-line add.

---

### P0.2 — Fix Admin Tariff Rule VAT Default (15% → 14.5%)

**Why needed:** Admin-created tariff rules default to 15% VAT. All tariff rules created through the admin interface apply incorrect VAT, causing a silent calculation error that affects all items matched against those rules.

**What exists:** `server/customs/intelligence/tariffRoutes.js:78` — `vat_rate ?? 15`.

**What to add:** Change the default.

**Files affected:**
- `server/customs/intelligence/tariffRoutes.js` — change both the INSERT and UPDATE defaults

**Change:**
```js
// Before (line ~78):
[hs_code, description || null, duty_rate ?? 0, vat_rate ?? 15, surtax_rate ?? 0, ...]
// After:
[hs_code, description || null, duty_rate ?? 0, vat_rate ?? 14.5, surtax_rate ?? 0, ...]
```

Do the same for the UPDATE path if present.

**DB changes:** Existing records with `vat_rate = 15` created under the old default should be audited and corrected via a one-time migration. Add a migration script `server/schema/migrations/006_fix_vat_default.sql` that updates `tariff_rules SET vat_rate = 14.5 WHERE vat_rate = 15`.

**Testing:** Create a tariff rule without specifying VAT rate. Verify the saved record has `vat_rate = 14.5`.

**Risk:** Low. One-line change + optional migration.

---

### P0.3 — Fix Background Job VAT and Excise Calculations

**Why needed:** `processJobAsync` in `server/processing/processingRoutes.js` sets `vatRate = 0` and skips excise for all background-processed items. Any large invoice processed asynchronously produces a worksheet with incorrect (zero) VAT and excise figures.

**What exists:** The background path in `processJobAsync` manually loops items and uses hardcoded zero rates. The foreground path (`classify-items` synchronous) correctly calls the full tax pipeline.

**What to add:** Refactor `processJobAsync` to reuse the same per-item calculation function as the synchronous path. Extract the per-item calculation block from the synchronous flow into a shared helper, then call it from both paths.

**Files affected:**
- `server/processing/processingRoutes.js` — extract helper, update `processJobAsync`

**DB changes:** None.

**API changes:** None (background jobs already write to worksheets; result quality improves).

**Testing:** Submit a large invoice (> foreground threshold). Verify the resulting worksheet has non-zero VAT and excise totals.

**Risk:** Medium. Care needed to not break the synchronous path. Extract helper first, test synchronous path, then switch background path.

---

## P1 — Workflow Blockers

### P1.1 — XML Export from Worksheet Page

**Why needed:** The primary clearing workflow ends at "Export Excel" from the Worksheet page. There is no XML export from the modern workflow. The only XML generator lives in `LunaraeBOE.jsx` and uses legacy data, not worksheet data. A clearing clerk cannot produce ASYCUDA-ready output from a worksheet without switching to the old flow and re-entering data.

**What exists:**
- `generateASYCUDAXml()` in `src/pages/LunaraeBOE.jsx` — client-side XML generator, well-structured
- `worksheets` table with full shipment + line item data
- `GET /api/worksheets/:id/export` already serves Excel

**What to add:**

1. **Server-side XML generator** — `server/export/asycudaExporter.js`
   - Takes a worksheet record (same shape as the Excel exporter input)
   - Returns ASYCUDA XML string
   - Uses origin from `ws.country_of_origin` (not hardcoded `ZA`)
   - Keeps the same XML structure as the existing client-side generator
   - Marks `declarant_code`, `location_of_goods`, etc. as configurable via environment or company settings (placeholders for now, not hardcoded)

2. **Server route** — `GET /api/worksheets/:id/xml`
   - `verifyToken` + company-scoped query (same pattern as `/export`)
   - Returns XML as `application/xml` attachment

3. **Frontend button** — Add "Download ASYCUDA XML" button to the Worksheet detail page (`src/pages/Worksheet.jsx`) alongside the existing Excel export button

**Files affected:**
- `server/export/asycudaExporter.js` — new file
- `server/routes/worksheets.js` — add `GET /:id/xml` route
- `src/pages/Worksheet.jsx` — add XML download button

**DB changes:** Optionally add `xml_generated_at` timestamp to `worksheets` (P3 — can skip for now).

**API changes:** New `GET /api/worksheets/:id/xml` endpoint.

**Frontend changes:** One button addition to the Worksheet detail page.

**Testing:**
- Create a worksheet from a classified invoice
- Call `GET /api/worksheets/:id/xml`
- Verify origin field uses `ws.country_of_origin` not `ZA`
- Verify line items appear with correct HS codes from the approved classification
- Verify the XML is well-formed (parse with DOMParser)

**Dependencies:** None.

**Risk:** Medium. The XML structure is already proven in the client-side generator — this is a server-side port, not a new format.

---

### P1.2 — Enable the Learning Workflow

**Why needed:** The learning pipeline is permanently disabled. `reviewWorkflow.js:163` hardcodes `const learned = null`. Human approvals accumulate in `classification_feedback` (the ground truth dataset) but never influence future classifications. The system cannot improve from reviewer decisions.

**What exists:**
- `classification_feedback` — human ground truth, growing with every review decision
- `_findLearned(description, companyId)` — implemented, never called
- `_applyLearning(raw, learned)` — implemented, never called
- `_refreshCache()` — implemented, never called
- `reviewStore.getApprovedReviews()` — returns all approved classifications for learning

**What to add:**

Replace the hardcoded null with a real learned-classification lookup:

```js
// In reviewWorkflow.js, replace:
const learned = null;  // HARDCODED NULL — learning disabled

// With:
const learned = await _findLearned(description, companyId);
```

Also un-comment or re-wire the `_refreshCache()` call so the in-memory learned cache is populated at startup and refreshed periodically.

**Safeguards to keep:**
- Learning must only **boost confidence** for classifications where the human confirmed or changed to a specific HS code — it must not create new classifications
- The confidence boost from `_applyLearning` should be bounded (e.g., max +0.15) to prevent over-reliance on sparse training data
- Log when a learned classification is applied so it is auditable
- The learning should be company-scoped (per-company learning) OR cross-company (shared corpus) — decide based on business model. The current `_findLearned` appears to be cross-company (queries `classification_feedback` without company filter via `getApprovedReviews()`). This is a policy decision.

**Files affected:**
- `server/customs/review/reviewWorkflow.js` — remove hardcoded null, wire up `_findLearned`

**DB changes:** None (all tables already exist).

**API changes:** None (internal change — classification results will improve over time).

**Frontend changes:** None.

**Testing:**
1. Classify item X → gets HS code A with 75% confidence
2. Reviewer changes HS code to B, saves with reason
3. Wait for cache refresh (or force it via a test endpoint)
4. Classify the same item X again
5. Verify confidence for HS code B increases, or B is returned as first candidate

**Dependencies:** None.

**Risk:** Medium. The functions already exist and were designed for this purpose. The main risk is the cache refresh frequency — too frequent = DB load; too infrequent = stale learning. Start with a 30-minute cache TTL.

---

### P1.3 — Standalone Review Page for Company Staff

**Why needed:** `ReviewCenter.jsx` is embedded inside `SuperAdmin.jsx`. Company staff (clearing clerks, supervisors) who do not have `super_admin` role cannot access the review queue, even though they are the primary users who should be actioning it.

**What exists:**
- `ReviewCenter.jsx` — fully functional component with approve/change/reject/notes
- All review API endpoints are role-agnostic (any authenticated user can call them)
- `server/customs/review/reviewRoutes.js` — no super_admin requirement on review endpoints

**What to add:**

1. **Standalone page** — `src/pages/ReviewQueue.jsx`
   - Extract or import `ReviewCenter.jsx` into a standalone page
   - Show pending count badge in the nav
   - Accessible to any authenticated user (no super_admin required)

2. **Nav link** — Add "Review Queue" to `src/components/Nav.jsx` with a pending-count badge
   - Call `GET /api/customs/review/stats` on mount to get pending count
   - Show badge if `pending_review + pending_warning > 0`

3. **Protect from double-approval** — The API already guards this (status IN pending states), so no additional protection needed.

**Files affected:**
- `src/pages/ReviewQueue.jsx` — new page (extract from SuperAdmin)
- `src/components/Nav.jsx` — add nav link with badge
- `src/App.jsx` — add route for `/review`

**DB changes:** None.

**API changes:** None.

**Frontend changes:** New page + nav link.

**Testing:** Log in as a non-super_admin user. Navigate to `/review`. Verify pending items are shown and can be actioned.

**Risk:** Low. ReviewCenter already exists and works.

---

## P2 — Operational Gaps

### P2.1 — AI Reasoning Panel in BOE Classification Flow

**Why needed:** When a clearing clerk classifies cargo from an invoice, they see HS codes and confidence scores but not the AI reasoning, alternative candidates, or classification evidence. This information exists in the API response (`ai_reasoning`, `alternatives`, `classification_reasons`, `evidence`) but is not displayed.

**What exists:**
- `POST /api/process/classify-items` returns full reasoning fields
- `ReviewCenter.jsx` shows `reasons` array for review queue items
- `InvoiceReviewGrid.jsx` shows classification results in a table

**What to add:**

In `src/pages/LunaraeBOE.jsx` (or the equivalent classify-items result display):
- Expandable row per line item showing:
  - AI reasoning text (`ai_reasoning`)
  - Top 3 alternative HS codes with their confidence (`alternatives`)
  - Classification evidence (`evidence.classification_basis`, `evidence.missing_information`)
  - Regulatory flags detail (CBCA trigger reason, licence requirement source)
- Collapsed by default; click "Details" to expand

**Files affected:**
- `src/pages/LunaraeBOE.jsx` — add expandable reasoning section to classification results table

**DB changes:** None.

**API changes:** None (data already returned).

**Frontend changes:** Expandable row UI in the BOE classification results.

**Risk:** Low.

---

### P2.2 — Confidence Summary Before Worksheet Creation

**Why needed:** After classification, the clerk should see a summary of items that need review (low confidence / pending) before saving as a worksheet. Currently there is no visual prompt — a clerk can create a worksheet with unreviewed low-confidence items without realising it.

**What exists:**
- `review_required`, `confidence`, `review_status` fields in classify-items output
- Worksheet creation button in `LunaraeBOE.jsx`

**What to add:**

A pre-save summary panel showing:
- Count of items by confidence tier (auto-approved / warning / needs review)
- A list of items with confidence < 80% highlighted in amber/red
- A warning message if any items are below 80% confidence
- "Save Anyway" vs "Review First" options (both save — "Review First" navigates to the review queue after saving)

**Files affected:**
- `src/pages/LunaraeBOE.jsx` — add confidence summary modal/panel before worksheet save

**DB changes:** None.

**API changes:** None.

**Risk:** Low.

---

### P2.3 — Company-Level Customs KPI Dashboard

**Why needed:** There is no company-facing customs dashboard. Clearing companies cannot see their own classification performance, review rates, duty totals, or processing trends. The super-admin reporting exists but is not accessible to company staff.

**What exists:**
- `GET /api/customs/review/stats` — returns status counts + accuracy for a company
- `GET /api/worksheets` — list of worksheets with totals
- `GET /api/reporting/customs` — super-admin only; restricted

**What to add:**

1. **Company dashboard endpoint** — `GET /api/reporting/company-customs`
   - Accessible to company-role users (not super_admin only)
   - Returns: classification stats (auto-approved %, changed %, pending count), recent worksheet totals, top HS codes this month, average confidence, duty total this month in USD and ZWG

2. **Dashboard page** — `src/pages/CustomsDashboard.jsx` (or extend existing `Dashboard.jsx`)
   - Stat tiles: worksheets this month, total duty, avg confidence, pending reviews
   - Bar chart: classifications by status (auto / warning / review / approved / rejected)
   - Line/sparkline: worksheets over last 30 days

**Files affected:**
- `server/reporting/reportingRoutes.js` — add `GET /company-customs` with `verifyToken` (no super_admin check)
- `src/pages/CustomsDashboard.jsx` — new page
- `src/App.jsx` — add route

**DB changes:** None (all data already in existing tables).

**API changes:** New `GET /api/reporting/company-customs` endpoint.

**Risk:** Medium. Query joins `classification_reviews`, `worksheets`, and `users` — test for performance at scale.

---

### P2.4 — SADC Rate Coverage Expansion

**Why needed:** SADC preferential duty rates are available for only 68 enriched records. The 6,731-record knowledge base has no SADC column. Most classifications from the large KB cannot apply SADC rates even when the goods originate from a SADC member state.

**What exists:**
- `tariffCodes.json` — 68 records with `sadc`, `comesa`, `eac` rate fields
- `customsDecisionEngine.js` — SADC/COMESA resolution via `_resolveAgreement(country)` and `_applyAgreementRates(hs, country)` using the 68-record corpus
- `GET /api/customs/intelligence/tariff-rules` — admin can create enriched rules per HS code

**What to add:**

Two-phase approach:

**Phase A (Sprint 5):** Admin tool for adding SADC rates to tariff_rules.
- Extend the admin Tariff Rules form to include `sadc_rate`, `comesa_rate`, `eac_rate` fields
- These flow into the calculation engine's `_applyAgreementRates` lookup which already checks `tariff_rules` table (verify this)
- Target: key cargo categories — hides (Ch.41), leather (Ch.42), vehicles (Ch.87)

**Phase B (Sprint 6+):** Corpus enrichment from Zimbabwe Revenue Authority schedule.
- Parse the official Zimbabwe tariff schedule (not available in this sprint — no source confirmed)
- Do NOT fabricate rates

**Files affected (Phase A only):**
- `src/pages/SuperAdmin.jsx` (Tariff Intelligence tab) — add SADC/COMESA rate fields to the admin rule form
- `server/customs/intelligence/tariffRoutes.js` — include SADC/COMESA in INSERT/UPDATE

**DB changes:** Add `sadc_rate`, `comesa_rate`, `eac_rate` columns to `tariff_rules` (migration `007_sadc_rates.sql`).

**Risk:** Low for Phase A. Phase B requires a data source that does not currently exist.

---

### P2.5 — Classification Audit Export

**Why needed:** Clearing agents and their auditors need a record of all classification decisions for a consignment — what HS codes were suggested, what confidence scores were assigned, when reviews were approved, who changed what. This data exists in `classification_review_events` but cannot be exported.

**What exists:**
- `classification_review_events` — full immutable audit trail per review
- `classification_reviews` — all predictions, notes, reviewer, dates
- Excel Sheet 4 (Classification) — per-item classification summary but no event history

**What to add:**

1. **Audit endpoint** — `GET /api/customs/review/:id/audit`
   - Returns full event history for a review: original prediction, AI HS, alternatives, every reviewer action with timestamp and notes

2. **Worksheet audit download** — Add all events for all line items in a worksheet to the Excel export Sheet 4
   - Each item row expands to show sub-rows per event (or a new Sheet 6: Decision Log)

**Files affected:**
- `server/customs/review/reviewRoutes.js` — add `GET /:id/audit`
- `server/export/excelExporter.js` — add Sheet 6 (Decision Log) or extend Sheet 4

**DB changes:** None.

**Risk:** Low.

---

### P2.6 — Vehicle Year-of-Manufacture Input

**Why needed:** `checkVehicleAgeCompliance` in the customs engine checks SI 157/2024 vehicle age restrictions. The check uses `year_of_manufacture` from the item. The BOE flow does not currently collect year-of-manufacture for vehicle line items, so the check never triggers correctly.

**What exists:**
- `checkVehicleAgeCompliance(hs, year_of_manufacture)` — implemented in `customsEngine.js`
- Vehicle detection by HS prefix 87xx

**What to add:**

In the invoice review / classification form:
- When an item is classified as Ch.87 (HS code starts with `87`), show a "Year of Manufacture" input field
- Pass `year_of_manufacture` in the classify-items request body for that line item
- Surface the compliance result in the classification output

**Files affected:**
- `src/pages/LunaraeBOE.jsx` — conditional year-of-manufacture input for Ch.87 items
- `server/processing/processingRoutes.js` — pass `year_of_manufacture` to the classification engine

**DB changes:** None (the compliance flag is returned at classification time, not stored separately).

**Risk:** Low.

---

## P3 — Enhancements (Future Sprint)

### P3.1 — PDF Export

**Why needed:** Clearing agents need a printable, shareable declaration summary that doesn't require Excel. Currently, only Excel export exists.

**What to add:** Install `pdfkit` or `puppeteer`. Generate a single-page or two-page PDF from worksheet data.

**Files affected:** `server/export/pdfExporter.js` (new), `server/routes/worksheets.js` (new `GET /:id/pdf` route), `src/pages/Worksheet.jsx` (new PDF download button).

**Risk:** Medium. No PDF library currently installed.

---

### P3.2 — Worksheet Line Items as Separate Table

**Why needed:** `worksheets.line_items` is a JSON blob. SQL-level reporting on duty per cargo line, HS code frequency per company, or confidence distribution requires deserialising JSON in application code, not via SQL.

**What to add:** Migration to create `worksheet_line_items` table. Backfill from existing worksheets. Update `worksheets.js` to write line items to the new table.

**Risk:** High (requires careful migration and backward compatibility). Defer to Sprint 6.

---

### P3.3 — Legacy BOE Workflow Deprecation Path

**Why needed:** `LunaraeBOE.jsx` has two parallel flows: (1) the new invoice → classify-items → worksheet path, and (2) the old HS_KNOWLEDGE inline hash path. These are mixed in the same file, creating maintenance burden and user confusion.

**What to add:** After P1.1 (XML from Worksheet) is shipped, the old path's only remaining advantage (XML export) is gone. Plan a deprecation notice for the legacy HS_KNOWLEDGE hash path. Remove the inline hash in Sprint 6 after user validation.

**Risk:** Low after P1.1 ships.

---

### P3.4 — Processing Time Tracking

**Why needed:** Invoice processing time (`processing_ms`) is returned by the ingest endpoint but not stored in the DB. Cannot report average processing time per company or identify slow-processing invoices.

**What to add:** Add `processing_ms` column to `worksheets` or a new `invoice_uploads` table. Populate from the ingest response.

**Risk:** Low.

---

### P3.5 — ASYCUDA Country of Origin Fix

**Why needed:** The XML generator in `LunaraeBOE.jsx` hardcodes `<Country_of_origin_code>ZA</Country_of_origin_code>` for all items. This is incorrect for goods not originating from South Africa.

**What to add:** Pass `country_of_origin` per line item (defaulting to `ws.country_of_origin`). Allow override per cargo line. This will be resolved automatically by P1.1 (server-side XML from worksheet, which has `country_of_origin` from the worksheet record).

**Risk:** Resolved by P1.1 if origin is stored per-item in `line_items`.

---

## Implementation Sequence

```
Week 1: P0 fixes (P0.1, P0.2, P0.3) — security and correctness
Week 2: P1.1 — XML export from Worksheet
Week 2: P1.2 — Learning workflow activation
Week 3: P1.3 — Standalone Review Queue page
Week 3: P2.1, P2.2 — AI reasoning panel + confidence summary
Week 4: P2.3 — Company customs dashboard
Week 4: P2.5 — Classification audit export
Week 5: P2.4 Phase A — Admin SADC rate fields
Week 5: P2.6 — Vehicle year-of-manufacture input
Week 6+: P3 items
```

---

## Files Not to Touch

The following are **complete and working**. Do not modify them during Sprint 5 unless a specific P0/P1 item requires it, and only the minimum change needed:

- `server/customs/customsDecisionEngine.js` — primary engine
- `server/customs/classifier.js` — static classifier
- `server/customs/aiClassifier.js` — AI classifier
- `server/processing/hybridClassifier.js` — hybrid dispatch
- `server/export/excelExporter.js` — do not touch (only add Sheet 6 for P2.5 if approved)
- `server/routes/worksheets.js` — existing routes (only add `/:id/xml` for P1.1)
- `server/middleware/auth.js` — do not touch
- `server/intelligence/rbz/rbzService.js` — do not touch
- `server/payments/` — do not touch (separate system)
- `server/invoice/invoiceRoutes.js` — do not touch (Phase 2 complete)

---

## Risk Register

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Learning workflow produces wrong HS codes at low data volume | Medium | High | Add minimum approval count threshold before applying learned classification (e.g., ≥ 3 approvals for the same description) |
| R2 | XML from Worksheet diverges from ASYCUDA World's expected XSD | Medium | Medium | Treat as "ASYCUDA preparation" not "ASYCUDA integration." Document that the clerk must validate in ASYCUDA World before submission. |
| R3 | Background job refactor breaks synchronous classification | Medium | High | Extract shared helper first, run both paths in parallel (A/B comparison), switch background path only after verification |
| R4 | Company dashboard query slow at scale | Low | Medium | Add compound index on `classification_reviews (company_id, created_at)` and `worksheets (company_id, created_at)` before enabling the dashboard |
| R5 | Enabling evaluate auth breaks an existing frontend caller | Low | Medium | Grep all frontend files for `evaluate` before deploying. `LunaraeBOE.jsx` already passes credentials so it should be fine. |

---

## DB Migrations Required

| Migration | P Level | Purpose |
|---|---|---|
| `006_fix_vat_default.sql` | P0 | Update existing `tariff_rules` with `vat_rate = 15` to `14.5` |
| `007_sadc_rates.sql` | P2 | Add `sadc_rate`, `comesa_rate`, `eac_rate` columns to `tariff_rules` |

No schema changes to `classification_reviews`, `worksheets`, or `classification_feedback` are needed for P0–P1.

---

## Acceptance Criteria Summary

| Item | Done When |
|---|---|
| P0.1 | Unauthenticated POST to `/api/customs/evaluate` returns 401 |
| P0.2 | New tariff rule without explicit VAT defaults to 14.5% |
| P0.3 | Large invoice processed in background has correct VAT and excise totals |
| P1.1 | GET `/api/worksheets/:id/xml` returns valid XML; origin field uses worksheet's `country_of_origin` |
| P1.2 | Classifying same description twice (after a human approval) shows higher confidence or preferred HS |
| P1.3 | Non-super_admin company user can access `/review`, see pending queue, and approve items |
| P2.1 | Clerk can expand a classified line item and see AI reasoning + top alternatives |
| P2.2 | Saving a worksheet with items below 80% confidence shows a warning prompt |
| P2.3 | Company user can view a dashboard with their classification stats and duty totals |
| P2.5 | Clerk can download audit history for a worksheet showing all reviewer decisions |
| P2.6 | Ch.87 items show year-of-manufacture input; age compliance result shown in output |
