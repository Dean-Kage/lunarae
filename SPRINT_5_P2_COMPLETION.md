# Sprint 5 P2 Completion Report
**Lunarae Customs Intelligence Platform**
**Date:** 2026-08-24

---

## Executive Summary

Sprint 5 P2 is complete. Six objectives were delivered across SADC preferential rate transparency, approved HS propagation, regulatory cargo coverage, ASYCUDA XML hardening, classification benchmarking, and hybrid classifier performance auditing. All 78 regression tests pass (P0 + P1 + P2). Build exits clean at 0. No database migrations required. No architectural constraints violated.

---

## What Changed

### P2-A — SADC Duty Regime (explicit output)

`customsEngine.evaluateImport()` now returns a `duty_regime` object on every import evaluation. Callers can see exactly which trade agreement was applied, what the standard MFN rate is, whether a preferential rate is available, and that a Certificate of Origin is required — but cannot be auto-verified.

**New output block:**
```json
{
  "duty_regime": {
    "regime": "SADC",
    "standard_duty_rate": 40,
    "preferential_duty_rate": 0,
    "applied_duty_rate": 0,
    "origin_country": "ZA",
    "preferential_eligible": true,
    "preferential_reason": "South Africa is a SADC member; SADC rate (0%) is below MFN rate (40%)",
    "coo_required": true,
    "coo_verified": false
  }
}
```

`tariffEngine.lookupTariff()` now also returns `duty.sadc_preferential` and `duty.comesa_preferential` convenience booleans.

**P1 Report Correction:** The prior verification report incorrectly stated Ch.84 and Ch.85 lacked SADC rates. All 68 enriched codes in `tariffCodes.json` have SADC rates, including Ch.84 (6 codes) and Ch.85 (7 codes). SADC-8 is now a permanent regression guard.

### P2-B — Approved HS Propagation (gap closed)

Previously, when a reviewer approved a corrected HS code, that approval was stored in `classification_reviews` but never written back to the worksheet's `line_items` JSON. The gap is now closed by a three-part fix:

1. `hybridClassifier.js` — passes `classification_review_id` from engine result to classifier output
2. `processingRoutes.js` — includes `classification_review_id` in each line item built by `buildLineItem()`
3. `POST /api/worksheets/:id/apply-review` — new endpoint that takes `{ review_id, line_index }`, verifies company isolation on BOTH the worksheet and the review, applies the approved HS code, recalculates financials, preserves `original_ai_hs` on first change only, and writes an audit event

### P2-C — Cargo/Regulatory Coverage

33 P2 regression tests added (on top of 45 existing). CARGO-1..8 covers beef, chicken/surtax, maize, beer/excise, vehicles/SI-157-2024, solar panels, cigarettes/excise, and VAT regression guard.

### P2-D — ASYCUDA XML Hardening

Legacy `generateASYCUDAXml()` in `LunaraeBOE.jsx` is preserved (6 active call sites in BOE flow — removal would break it). Server-side `asycudaXmlExporter.js` is confirmed authoritative for worksheet exports and does not import the legacy generator. XML-1..5 tests guard this isolation, entity escaping, VAT 15.5%, and safe filename.

### P2-E — Classification Benchmark

`SPRINT_5_P2_CLASSIFICATION_BENCHMARK.md` documents the hybrid classifier architecture, AI cost avoidance logic, and performance analysis. AI accuracy metrics are explicitly NOT MEASURED (no `OPENROUTER_API_KEY` in local dev) — not fabricated. Run instructions provided for production environment.

### P2-F — Performance Audit

`CONFIDENCE_THRESHOLD = 90`. AI is called only when static confidence is below 90%. Cache is checked before the engine. Results are cached only at confidence ≥ 60. Learning cache boosts (up to +20% from Dice similarity) can push items over the threshold, directly reducing AI costs. No unnecessary AI calls introduced by P2.

---

## Files Changed

| File | Change |
|---|---|
| `server/customs-engine/services/customsEngine.js` | Added `duty_regime` metadata block to `evaluateImport()` return |
| `server/customs/tariffEngine.js` | Added `duty.sadc_preferential` and `duty.comesa_preferential` flags |
| `server/processing/hybridClassifier.js` | Pass `classification_review_id` from engine result to output |
| `server/processing/processingRoutes.js` | Include `classification_review_id` in `buildLineItem()` output |
| `server/routes/worksheets.js` | Add `POST /:id/apply-review` route |

## Files Created

| File | Purpose |
|---|---|
| `server/customs/testing/testP2Regression.js` | 33 regression tests |
| `SPRINT_5_P2_IMPLEMENTATION_PLAN.md` | Discovery findings + architecture decisions |
| `SPRINT_5_P2_VERIFICATION.md` | Full test results + security findings |
| `SPRINT_5_P2_COMPLETION.md` | This file |
| `SPRINT_5_P2_CLASSIFICATION_BENCHMARK.md` | Benchmark status + performance analysis |

---

## Migrations

**None.** No database schema changes required for P2.

- `duty_regime` is a computed output field — no column
- `classification_review_id` is stored in the `line_items` JSON blob — no column
- `apply-review` reads from and writes to existing columns on existing tables

---

## Test Results

| Suite | Tests | Result |
|---|---|---|
| P0 Regression | 16 | 16/16 PASS |
| P1 Regression | 29 | 29/29 PASS |
| P2 Regression | 33 | 33/33 PASS |
| **Total** | **78** | **78/78 PASS** |

---

## Build

```
npm run build → exit code 0 (53.49s, 3163 modules)
```

Pre-existing chunk size warning retained (1,579.83 kB). Not introduced by P2. No new warnings.

---

## Security Status

All 13 security controls from the P2 spec are satisfied:

1. Company A cannot access Company B's worksheets ✓ (company_id from req.user, not body)
2. Company A cannot use Company B's reviews ✓ (review company_id verified separately)
3. Reviewer identity from authenticated session only ✓ (req.user.id)
4. Unapproved reviews blocked from worksheet application ✓ (422 REVIEW_NOT_APPROVED)
5. Financial values never trusted from frontend ✓ (recalculated from tariff DB)
6. SADC rate never applied without country ✓ (requires explicit country parameter)
7. COO never auto-verified ✓ (coo_verified: false always)
8. XML not generated from raw invoice / unreviewed AI output ✓ (P1 gate preserved)
9. XML entity injection prevented ✓ (xe() escaping preserved)
10. AI calls remain server-side ✓ (no change to AI routing)
11. OPENROUTER_API_KEY never sent to frontend ✓ (server-only)
12. tariffCodes.json / system prompts / static rules not user-modifiable ✓ (no new write paths)
13. Learning gate enforces MIN_LEARNING_APPROVALS = 3 ✓ (P1 gate preserved)

---

## AI Benchmark Status

| Metric | Status |
|---|---|
| Static classifier accuracy | NOT MEASURED (training data not present locally) |
| AI top-1 accuracy | NOT MEASURED (OPENROUTER_API_KEY not set) |
| AI call rate | NOT MEASURED |
| Hybrid confidence improvement | NOT MEASURED |

Run `node server/customs/testing/accuracyRunner.js` in a production-mirrored environment with the API key to collect these metrics. Do not fabricate them.

---

## Known Limitations

1. Financial recalculation in `apply-review` uses MFN rate (`'general'`). A worksheet with SADC origin may show MFN-calculated totals after an HS change. A full re-evaluate via the customs engine would be needed for SADC-adjusted post-correction figures.
2. Legacy BOE XML generator retains known issues (VAT 14.5%, ZA hardcoded). These are isolated to the BOE flow and do not affect worksheet/ASYCUDA exports.
3. AI accuracy metrics require `OPENROUTER_API_KEY` — see above.
4. `port_of_entry` defaults to ZWBB (Beitbridge) when not populated. UI-level warnings should prompt operators to set this field.

---

## Deployment Steps

```bash
# 1. No migration to run

# 2. Restart API server
pm2 restart lunarae-api

# 3. Verify regression tests in target environment
node server/customs/testing/testP2Regression.js

# 4. Optional: run AI benchmark with API key
OPENROUTER_API_KEY=<key> node server/customs/testing/accuracyRunner.js
```

---

## Sprint 5 Status

| Sprint | Status |
|---|---|
| P0 (VAT 15.5, auth gates) | Complete |
| P1 (XML hardening, learning control) | Complete |
| P2 (SADC regime, HS propagation, cargo coverage) | **Complete** |
| P3 | Not started — awaiting instruction |

**P3 scope (not started, do not begin until instructed):**
- PDF export for worksheet / declaration
- Worksheet line items as normalized table (currently JSON blob)
- Legacy BOE deprecation path
- Processing time tracking
- ASYCUDA country-of-origin field fix in legacy BOE generator
- ASYCUDA World direct upload API
