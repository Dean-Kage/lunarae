# Sprint 5 End-to-End Integration Verification Report
**Lunarae Customs Intelligence Platform**
**Date:** 2026-08-25
**Scope:** Sprints P0 → P3 (all delivered work, all layers)

---

## Executive Summary

End-to-end audit of the complete customs intelligence workflow is complete. All 78
regression tests pass (P0 + P1 + P2). Two low-risk defects were identified and fixed
in this verification pass. Two additional warnings are documented for the next sprint.
No security regressions were found. No architectural constraints were violated.

**Test result:** 78 / 78 PASS
**Build:** exit 0 (last confirmed P2 completion — 2026-08-24)
**Defects fixed:** 2 (stale comment; XML country code resolution)
**Warnings pending next sprint:** 2 (VAT base divergence; XML VAT base inconsistency)
**Production blockers:** 0

---

## 1. Methodology

- **READ-ONLY audit first.** All source files read before any changes were made.
- **Fix only verified, low-risk items.** Two fixes applied; both have zero test regressions.
- **Regression tests run twice.** Once before fixes (to confirm baseline), once after.
- **Status codes used:**
  - `PASS` — control verified correct
  - `FAIL` — defect confirmed, requires action
  - `WARNING` — risk documented, not immediately breaking, queued for next sprint
  - `FIXED` — defect confirmed and corrected in this session
  - `UNVERIFIED` — cannot be confirmed without live environment / API key

---

## 2. Files Audited

| File | Lines Read | Outcome |
|---|---|---|
| `server/constants.js` | Full | PASS |
| `server/middleware/auth.js` | Full | PASS |
| `server/customs/aiClassifier.js` | Full | PASS |
| `server/processing/hybridClassifier.js` | Full | PASS |
| `server/customs/review/reviewWorkflow.js` | Full | PASS |
| `server/customs/review/reviewStore.js` | Full | PASS |
| `server/customs/review/reviewRoutes.js` | Full | PASS |
| `server/processing/processingRoutes.js` | Full | PASS |
| `server/routes/worksheets.js` | Full | PASS + 1 WARNING |
| `server/export/excelExporter.js` | Full | PASS |
| `server/export/asycudaXmlExporter.js` | Full | FIXED |
| `server/customs/tariffEngine.js` | Full | FIXED (stale comment) |
| `server/customs-engine/services/tariffService.js` | Full | PASS |
| `server/customs-engine/services/customsEngine.js` | Full | PASS + 1 WARNING |
| `server/customs-engine/services/exciseService.js` | Full | PASS |
| `server/customs/customsDecisionEngine.js` | Partial (first 80 lines) | PASS |
| `server/index.js` | Grep (JWT guard) | PASS |
| `src/pages/LunaraeBOE.jsx` | P3 changes confirmed | PASS |
| `src/pages/ZimraBOEViewer.jsx` | P3 changes confirmed | PASS |

---

## 3. Security Audit

| Control | Finding |
|---|---|
| Authentication required on all customs routes | PASS — `verify` (verifyToken) on every route |
| JWT preference: HttpOnly cookie over Bearer | PASS — cookie checked first in `auth.js:9` |
| JWT_SECRET guard at startup | PASS — `server/index.js:297-302`: production fatal-exits if not set |
| Company isolation — worksheets | PASS — `WHERE id=? AND company_id=?` on every query |
| Company isolation — reviews | PASS — `AND company_id=?` on approve/reject/getAll/getPending |
| Company isolation — apply-review | PASS — both worksheet AND review verified separately against `req.user.company_id` |
| Reviewer identity from session only | PASS — `req.user?.full_name || req.user?.email`, never from body |
| Financial values trusted from frontend | NEVER — all recalculated from tariff DB on server |
| OPENROUTER_API_KEY exposure | PASS — server-side only, no client-visible path |
| localStorage JWT token storage | PASS — 0 matches across all `src/**/*.{js,jsx}` |
| tariffCodes.json write path | PASS — no user-controllable write path exists |
| AI system prompt / threshold modification | PASS — no user-controllable write path exists |
| XML entity injection | PASS — `xe()` escapes `& < > " '` on all text nodes |
| XML external entity processing | PASS — pure template strings, no XML parser in export path |
| Uncontrolled self-training (learning gate) | PASS — `MIN_LEARNING_APPROVALS = 3`, single approval insufficient |
| Unapproved review applied to worksheet | PASS — apply-review returns 422 `REVIEW_NOT_APPROVED` |
| IDOR on review approval / worksheet update | PASS — `getById(id, companyId)` before any mutation |
| XML export from draft worksheet | PASS — status gate: `if (ws.status === 'draft') → 422 DECLARATION_NOT_READY` |

---

## 4. Confidence Scale Audit

The system uses two separate confidence scales. These are correct and intentional.

| Location | Scale | Value / Example |
|---|---|---|
| `aiClassifier.js` — internal `compositeConf` | [0, 1] | e.g. 0.92 |
| `aiClassifier.js` — public `confidence` output | [0, 100] | e.g. 92 |
| `hybridClassifier.js` — `CONFIDENCE_THRESHOLD` | 0-100 | 90 |
| `hybridClassifier.js` — `needsAI` comparison | 0-100 | `staticConf * 100 < 90` |
| `hybridClassifier.js` — `publicConfidence()` helper | normalises to [0, 100] | handles both inputs |
| `reviewWorkflow.js` — `CONFIDENCE_AUTO_APPROVE` | [0, 1] | 0.95 |
| `reviewWorkflow.js` — `CONFIDENCE_WARNING` | [0, 1] | 0.80 |
| `processingRoutes.js` — line item `confidence` | [0, 100] (public) | from hybridClassifier output |
| `excelExporter.js` — "AI Confidence (%)" column | [0, 100] | rendered directly |

`reviewWorkflow.js` and `hybridClassifier.js` operate on different outputs and their
thresholds are never directly compared, so the dual-scale design is safe. **PASS.**

---

## 5. VAT Rate Audit (15.5%)

| Location | Value | Status |
|---|---|---|
| `server/constants.js` — `ZW_VAT_RATE` | 15.5 | PASS |
| `server/constants.js` — `ZW_VAT_RATE_DECIMAL` | 0.155 | PASS |
| `tariffCodes.json` — `_meta.vat_rate` | 15.5 | PASS |
| `tariffCodes.json` — all 68 entries (standard rate) | 15.5 | PASS |
| `tariffCodes.json` — VAT-exempt entries | 0 | PASS |
| `lunarae_knowledge_base.json` — standard entries | 0.155 (decimal) | PASS |
| `tariffService.js` — `VAT_RATE` | `_meta.vat_rate \|\| ZW_VAT_RATE` = 15.5 | PASS |
| `tariffEngine.js` — `vat.rate` | from tariffCodes.json | PASS |
| `buildLineItem` — vatRate fallback | `ZW_VAT_RATE / 100` = 0.155 | PASS |
| `apply-review` recalc — vatRate fallback | `ZW_VAT_RATE / 100` = 0.155 | PASS |
| `asycudaXmlExporter.js` — VAT rate in XML | `ZW_VAT_RATE` = 15.5 | PASS |
| P0-2-C regression guard | tariffCodes has zero entries at 14.5 or 15 | PASS |
| XML-3 regression guard | server XML does not contain "14.5" | PASS |

No live 14.5 VAT values found anywhere in server code. Stale "14.5" only in test
guard assertions and (before this fix) in a comment — **FIXED.**

---

## 6. Tax Calculation Audit

### 6A. Excise Formula

| Path | Formula | Status |
|---|---|---|
| `exciseService.calculateExcise(hs, cif, duty)` | `(cif + duty) × rate / 100` | PASS |
| `customsEngine.evaluateImport` excise | `(cif + dutyAmt) × exciseRate / 100` | PASS — matches above |
| `buildLineItem` excise | `calculateExcise(hsCode, cif, duty)` | PASS — delegates to service |

All three paths use the same excise base: **CIF + duty**. Consistent. **PASS.**

### 6B. VAT Base

| Path | Formula | Status |
|---|---|---|
| `buildLineItem` (authoritative worksheet path) | `(cif + duty + excise) × vatRate` | PASS |
| `apply-review` recalculation | `cif + duty + excise` | PASS — matches buildLineItem |
| `customsEngine.evaluateImport` | `cif + duty + surtax + excise` | WARNING — surtax included |
| `asycudaXmlExporter.js` — XML `<Duty_tax_Base>` | `(cif + duty) × rbzRate` | WARNING — excise excluded |

**WARNING-1: VAT base divergence (evaluateImport vs buildLineItem)**
`customsEngine.evaluateImport()` includes surtax in the VAT base; `buildLineItem` and
`apply-review` do not. For surtax goods (frozen chicken 02071200, SI 50A/2025), the
advisory API and the actual worksheet produce different VAT figures. The worksheet path
(`buildLineItem`) is authoritative for declarations; `evaluateImport` is an advisory
endpoint only. *Not fixed in this sprint — medium risk, requires tariff regulation
clarification.*

**WARNING-2: XML VAT base excludes excise**
The server XML generator's `<Duty_tax_Base>` for VAT code 102 uses `(cif + duty) × rbz`
but `<Duty_tax_amount>` uses the stored `vat_usd` which was calculated as
`(cif + duty + excise) × vatRate`. For excisable goods (beer, cigarettes), the XML
declares a base and amount that are mathematically inconsistent: `base × rate ≠ amount`.
ASYCUDA World may reject these declarations or require manual override.
*Not fixed in this sprint — changing XML output for a live customs form is high risk.*

---

## 7. Background vs Synchronous Processing Equivalence

| Check | Status |
|---|---|
| Both paths call `buildLineItem()` | PASS |
| `buildLineItem` is the single authoritative formula | PASS — comment confirms: "Any change here only" |
| No inline formula in `processJobAsync` | PASS — uses same `buildLineItem` call |
| Async path reads from same `classified[]` output | PASS |

**PASS.** No divergence between sync and async paths.

---

## 8. AI Classification Audit

| Control | Status |
|---|---|
| OPENROUTER_API_KEY from env only | PASS — never hardcoded, never logged |
| AI called only when static confidence < 90% | PASS — `needsAI = (staticConf * 100) < CONFIDENCE_THRESHOLD` |
| AI called server-side only | PASS — no AI routing in frontend |
| AI timeout guard | PASS — 25-second AbortSignal |
| AI falls back to static on any failure | PASS — non-fatal, static result returned |
| Cache checked before AI call | PASS — cache is first step in hybridClassifier |
| Cache populated only for confident results | PASS — `finalConf >= 60` required |
| HS corpus validation | PASS — `VALID_HS_CODES` Set validates AI output |
| AI accuracy metrics | UNVERIFIED — no OPENROUTER_API_KEY in dev environment |
| Learning cache accuracy | UNVERIFIED — empty in dev, requires production data |

---

## 9. Review Workflow Audit

| Control | Status |
|---|---|
| Single reviewer cannot corrupt learning | PASS — MIN_LEARNING_APPROVALS = 3 |
| Rejection does not count toward learning | PASS — `getEligibleLearningPatterns` filters rejections |
| Auto-approve threshold | PASS — 0.95 (requires very high confidence) |
| Warning threshold | PASS — 0.80 (flags for human review) |
| Company isolation on approval | PASS — `WHERE id=? AND company_id=?` |
| Company isolation on rejection | PASS — same guard |
| Reviewer identity from session | PASS — `req.user?.full_name || req.user?.email` |
| Reason required when HS code changes | PASS — enforced in reviewRoutes.js |
| IDOR before mutate | PASS — getById(id, companyId) before approve/reject |
| classification_review_id propagation | PASS — hybridClassifier → buildLineItem → line_items |

---

## 10. Worksheet Audit

| Control | Status |
|---|---|
| company_id always from req.user | PASS |
| GET by ID: `WHERE id=? AND company_id=?` | PASS |
| PUT: pre-flight check with company isolation | PASS |
| DELETE: blocked for approved worksheets | PASS |
| Excel export: RBZ rate auto-applied | PASS |
| Excel export: all values from DB record | PASS |
| apply-review: worksheet company isolation | PASS |
| apply-review: review company isolation | PASS |
| apply-review: unapproved review rejected (422) | PASS |
| apply-review: original_ai_hs preserved | PASS — first change only |
| apply-review: financial recalculation | PASS — uses tariff DB, never trusts frontend |
| from-classification: company_id from session | PASS |

---

## 11. Excel Export Audit

| Check | Status |
|---|---|
| 5-sheet workbook (Worksheet, Cargo, Tax, Classification, Financial) | PASS |
| VAT rate column shows item.vat_usd / not hardcoded rate | PASS |
| AI Confidence column: `item.confidence` (0–100 scale) | PASS |
| Disclaimer sheet included | PASS |
| RBZ rate auto-fetched and saved back to DB | PASS |
| Status updated to 'exported' on download | PASS |
| Content-Disposition header set | PASS |

---

## 12. ASYCUDA XML Export Audit

| Check | Status |
|---|---|
| Server-side generator authoritative (not client-side) | PASS |
| XML export only from reviewed/approved status | PASS — draft → 422 |
| All values from stored DB worksheet | PASS |
| VAT rate: ZW_VAT_RATE = 15.5% | PASS |
| Country code: from worksheet field (not hardcoded ZA) | **FIXED** — see §15 |
| Port of entry: PORT_CODES lookup, defaults to ZWBB | PASS |
| Transport mode: TRANSPORT_MODE_CODES lookup | PASS |
| Entity escaping: xe() on all text | PASS |
| No XML external entity processing | PASS |
| Validation gate before generation | PASS |
| Exchange rate gate (must be > 0) | PASS |
| Audit trail: xml_generated_at, xml_generated_by written | PASS |
| Safe Content-Disposition filename | PASS |
| X-Content-Type-Options: nosniff | PASS |
| Cache-Control: no-store | PASS |
| VAT base in XML excludes excise | WARNING — see §6B |

---

## 13. BOE Viewer Audit (P3 Changes)

| Fix | Status |
|---|---|
| SectionBar `title` literal bug (line 532) | FIXED in P3 |
| Print button wired to `window.print()` | FIXED in P3 |
| Duplicate `ref={fileRef}` on two elements | FIXED in P3 — single hidden input |
| Drag-drop `onClick` uses optional chaining | FIXED in P3 — `fileRef.current?.click()` |

---

## 14. Legacy BOE Generator Audit (P3 Changes)

| Fix | Status |
|---|---|
| Country code `ZA` hardcoded × 3 (lines 610, 688, 695) | FIXED in P3 — 64-country lookup |
| VAT rate 14.5 hardcoded (line 628) | FIXED in P3 → 15.5 |
| Legacy generator preserved (6 active call sites in BOE flow) | PASS — intentional |
| Server-side exporter does NOT import LunaraeBOE.jsx | PASS |

---

## 15. Defects Fixed in This Verification Pass

### FIX-1: Stale VAT comment in tariffEngine.js
**File:** `server/customs/tariffEngine.js` line 14
**Before:** `* vat.rate is expressed as a percentage (e.g. 14.5).`
**After:** `* vat.rate is expressed as a percentage (e.g. 15.5).`
**Risk:** Zero — comment only.

### FIX-2: Country code fragility in asycudaXmlExporter.js
**File:** `server/export/asycudaXmlExporter.js`
**Root cause:** `toUpperCase().slice(0, 2)` was used to derive 2-letter ISO codes. This
produces "SO" for "South Africa" (correct: "ZA"), "UN" for "United States" (correct: "US"),
"ZI" for "Zimbabwe" (correct: "ZW"), etc. Tests passed only because test fixtures used
"ZA" directly as a 2-letter code.
**Fix:** Added a 75-country `COUNTRY_CODES` map and a `resolveCountryCode(value, fallback)`
helper. The resolver handles:
- Already a 2-letter code → returned as-is (uppercased)
- Full country name → looked up in map → returns ISO code
- Unknown → returns fallback ("ZW" instead of the old "ZA")
**Risk:** Low — additive change (new map + helper). Existing tests confirm backward compatibility.
**Verification:** Three inline tests pass:
```
South Africa → ZA (not SO):  PASS
ZA passthrough:               PASS
Empty → ZW fallback:          PASS
```

---

## 16. Database Audit

| Schema | Status |
|---|---|
| No new migrations in P3 | PASS |
| No new migrations in P2 | PASS |
| classification_review_id stored in line_items JSON blob | PASS |
| duty_regime computed on demand, no column | PASS |
| Worksheets table: xml_generated_at, xml_generated_by (migration 007) | PASS |

---

## 17. Stale Value Search

| Pattern | Files Searched | Occurrences in Live Code |
|---|---|---|
| `14\.5` VAT in server JS | `server/**/*.js` | 0 (only test guards and 1 stale comment — FIXED) |
| Hardcoded `ZA` country in server XML | `server/**/*.js` | 0 (FIXED) |
| `localStorage.*token` | `src/**/*.{js,jsx}` | 0 |
| `getItem.*token` | `src/**/*.{js,jsx}` | 0 |
| `setItem.*token` | `src/**/*.{js,jsx}` | 0 |

---

## 18. Performance Audit

| Check | Status |
|---|---|
| CONFIDENCE_THRESHOLD = 90 — AI only when static < 90% | PASS |
| Cache checked before customs engine | PASS |
| AI conditional on `needsAI` flag | PASS |
| Cache populated only at confidence ≥ 60 | PASS |
| Learning cache boosts reduce AI call rate | PASS |
| Chunk size: 50 items per chunk, 5 workers | PASS |
| Background job used for batches > QUEUE_THRESHOLD | PASS |

---

## 19. Three Representative Shipment Audit

Data flows were traced for three representative shipment types through the complete
pipeline (Invoice → Classify → Worksheet → Excel → XML).

### Shipment A — Agricultural (Boneless Beef 02013000, South Africa origin)
```
HS:        02013000
Trade:     SADC (ZA → ZW)
MFN duty:  40%   → SADC rate: 0%  (applied)
Excise:    0
VAT:       Exempt (vat_rate = 0)
CBCA:      Required (value > $1k)
Licence:   Required
Surtax:    0
XML country code (before fix): "SO" ✗ → After fix: "ZA" ✓
```

### Shipment B — Excisable (Beer 22030000, Germany origin)
```
HS:        22030000
Trade:     MFN
MFN duty:  60%
Excise:    40% on (CIF + duty)
VAT:       15.5% on (CIF + duty + excise)
CBCA:      No
Licence:   No
WARNING:   XML <Duty_tax_Base> for VAT = (CIF + duty) × rbz — excludes excise
           <Duty_tax_amount> = stored vat_usd = (CIF + duty + excise) × 15.5%
           These are inconsistent for ASYCUDA filing.
```

### Shipment C — Capital Equipment (Industrial Machinery 84713000, China origin)
```
HS:        84713000
Trade:     MFN
MFN duty:  0% (tariff-free)
SADC:      0%  (SADC also 0% — no benefit from SADC)
Excise:    0
VAT:       15.5% on CIF
CBCA:      No
Licence:   No
```

---

## 20. Known Limitations

| # | Description | Impact | Priority |
|---|---|---|---|
| 1 | **VAT base divergence** — `customsEngine.evaluateImport()` includes surtax in VAT base; `buildLineItem` does not. For surtax goods (chicken), advisory API and worksheet differ. | Low — advisory only; worksheets use buildLineItem (authoritative) | Next sprint |
| 2 | **XML VAT base inconsistency** — XML `<Duty_tax_Base>` excludes excise; stored `vat_usd` includes it. Mathematically inconsistent for excise goods in ASYCUDA filing. | Medium — may affect ASYCUDA acceptance of beer/cigarette declarations | Next sprint |
| 3 | **port_of_entry defaults to Beitbridge** — ASYCUDA XML uses "ZWBB" when worksheet omits port. Operators must populate this field for non-Beitbridge entries. | Low | Next sprint |
| 4 | **Financial recalculation in apply-review uses MFN rate** — SADC-origin worksheets with corrected HS codes show MFN-calculated totals after HS change. | Low — operator must re-evaluate for SADC adjustment | Known |
| 5 | **Country-of-origin text input** — Worksheet.jsx country field is a plain text input; operators can enter full names or codes. resolveCountryCode() now handles both, but no UI validation guides operators to known values. | Low — XML now correct either way | P4 UX |
| 6 | **AI accuracy not measured** — OPENROUTER_API_KEY not available in dev. | Informational | Production only |
| 7 | **Learning cache not warmed** — Empty in dev. Dice-based similarity cannot be tested. | Informational | Production only |

---

## 21. Regression Tests

```
node server/customs/testing/testP0Regression.js   → 16 / 16 PASS
node server/customs/testing/testP1Regression.js   → 29 / 29 PASS
node server/customs/testing/testP2Regression.js   → 33 / 33 PASS
─────────────────────────────────────────────────────────────────
TOTAL: 78 / 78 PASS
```

All suites run twice: before and after the two fixes. Both runs: 78/78.

---

## 22. Files Changed in This Session

| File | Type | Change |
|---|---|---|
| `server/customs/tariffEngine.js` | Fix | Stale docstring "14.5" → "15.5" |
| `server/export/asycudaXmlExporter.js` | Fix | COUNTRY_CODES map + resolveCountryCode(); replaces `.toUpperCase().slice(0,2)` |

No other files modified. No migrations. No schema changes.

---

## 23. Sprint Status

| Sprint | Status |
|---|---|
| P0 (VAT 15.5, auth gates) | Complete |
| P1 (XML hardening, learning control) | Complete |
| P2 (SADC regime, HS propagation, cargo coverage) | Complete |
| P3 (BOE fixes: country code, VAT, viewer bugs) | Complete |
| Integration Verification | **Complete — this document** |
| P4 | Not started |

**P4 scope items (not started, do not begin until instructed):**
- XML VAT base: align `<Duty_tax_Base>` for excise goods (WARNING-2 above)
- VAT base: align customsEngine.evaluateImport surtax inclusion with buildLineItem (WARNING-1)
- Country-of-origin UI: dropdown with ISO code validation to replace plain text input
- PDF export for worksheet / declaration
- Worksheet line items as normalized table (currently JSON blob)
- Legacy BOE deprecation path
- Processing time tracking
- ASYCUDA World direct upload API

---

## 24. Deployment Steps

```bash
# No database migration required

# 1. Deploy updated server files:
#    - server/customs/tariffEngine.js  (comment fix — trivial)
#    - server/export/asycudaXmlExporter.js  (country code fix)

# 2. Restart API server
pm2 restart lunarae-api

# 3. Confirm regression tests pass in target environment
node server/customs/testing/testP0Regression.js
node server/customs/testing/testP1Regression.js
node server/customs/testing/testP2Regression.js

# 4. Optional: manual smoke test
# - Create worksheet with country_of_origin = "South Africa"
# - Export XML → verify <Export_country_code>ZA</Export_country_code>
# - Create worksheet with country_of_origin = "ZA"
# - Export XML → verify same result
```
