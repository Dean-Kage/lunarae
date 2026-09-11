# Sprint 5 P2 — Implementation Plan
**Lunarae Customs Intelligence Platform**
**Date:** 2026-08-24

---

## Discovery Findings (Phase 1)

### P2-A: SADC Preferential Rates — Discovery

| Finding | Detail |
|---|---|
| SADC rates in tariffCodes.json | ALL 68 enriched codes have `duty_rates.sadc` and `duty_rates.comesa` |
| Ch.84 SADC coverage | 6 codes: 84073200, 84433200, 84713000, 84715000, 84716000, 84798990 — SADC rates 5–10% |
| Ch.85 SADC coverage | 7 codes: 85044090, 85176200, 85252010, 85285200, 85361010, 85414090/10 — SADC 0–20% |
| P1 report claim | "Ch.84 and Ch.85 do not have SADC rates" — **this was incorrect** |
| Engine already applies SADC | `customsEngine._resolveAgreement()` + `tariffService.getDutyRate(hs, 'sadc')` — live |
| Missing | Explicit `duty_regime` metadata in output — callers couldn't see WHICH rate was used |
| COO condition | SADC applied silently on country match — no COO certificate requirement enforced |

### P2-B: Approved HS Propagation — Discovery

| Finding | Detail |
|---|---|
| reviewStore.approve() | Updates `classification_reviews.approved_hs` + audit events + feedback |
| Worksheet line items | Stored as JSON in `worksheets.line_items` — NOT updated when review is approved |
| review_id passthrough | `customsDecisionEngine.evaluate()` returns `reviewStatus.id` |
| hybridClassifier | Did NOT pass `classification_review_id` through to result |
| buildLineItem | Did NOT include `classification_review_id` in line item output |
| apply-review endpoint | Did NOT exist — gap confirmed |

### P2-C: Cargo Coverage — Discovery

Existing P1 tests covered hides, leather, vehicles, industrial, electrical.

Additional categories with full regulatory data: beef, chicken, maize, beer, solar panels, cigarettes.

### P2-D: XML Generator — Discovery

| Finding | Detail |
|---|---|
| Legacy generator location | `src/pages/LunaraeBOE.jsx:566–724` — `generateASYCUDAXml()` |
| Legacy usage | ~6 call sites in LunaraeBOE.jsx (lines 727, 832, 1339, 1577, 1767) |
| Decision | **DO NOT REMOVE** — BOE flow depends on it |
| Server generator | `server/export/asycudaXmlExporter.js` — authoritative for worksheet flow |
| Isolation | Server generator does not import or require LunaraeBOE.jsx |

### P2-E / P2-F: Benchmark / Performance — Discovery

| Finding | Detail |
|---|---|
| CONFIDENCE_THRESHOLD | 90 (0-100 scale) — AI called when static confidence < 90% |
| Cache | Checked before engine; entries stored for confidence >= 60 |
| Learning cache | 5-minute TTL; populated from threshold-filtered feedback |
| AI key absence | Existing benchmark handles key absence gracefully via static_fallback |

---

## Architecture Decisions

### P2-A: SADC Output

**Decision:** Extend `customsEngine.evaluateImport()` to return an explicit `duty_regime` block.

```js
duty_regime: {
  regime: "MFN" | "SADC" | "COMESA",
  standard_duty_rate,      // MFN rate always
  preferential_duty_rate,  // SADC/COMESA rate or null
  applied_duty_rate,       // what was actually used
  origin_country,
  preferential_eligible,   // true only when preferential < MFN
  preferential_reason,     // plain-English explanation
  coo_required,            // true for SADC/COMESA
  coo_verified: false,     // manual compliance step — never automated
}
```

Also extend `tariffEngine.lookupTariff()` to add `duty.sadc_preferential` and `duty.comesa_preferential` boolean convenience flags.

**What was NOT done:**
- No automatic COO certificate validation (cannot be done programmatically)
- No change to how SADC rate is applied to the calculation (already correct)
- No new customs engine created

### P2-B: Approved HS Propagation

**Three-step pipeline fix:**

1. `hybridClassifier.classifyItem()` — add `classification_review_id: engineResult.reviewStatus?.id || null`
2. `processingRoutes.buildLineItem()` — include `classification_review_id: cl.classification_review_id || null`
3. New `POST /api/worksheets/:id/apply-review` endpoint in `worksheets.js`

**Security model for apply-review:**
- `verifyToken` required
- Worksheet `company_id` must match `req.user.company_id` (404 on mismatch)
- Review `company_id` must match `req.user.company_id` (404 on mismatch) — prevents cross-company reviewer attack
- Review must be in `approved` or `auto_approved` status
- `original_ai_hs` preserved on first HS change (not overwritten on subsequent changes)
- Financial values recalculated via `tariffService.getFullTariff()` when HS changes
- Reviewer identity from `req.user.id` — NOT from request body

### P2-D: XML Hardening

**Decision:** Legacy generator remains in `LunaraeBOE.jsx`. It is isolated:
- `asycudaXmlExporter.js` contains no `require()` of LunaraeBOE.jsx
- Worksheet XML exports exclusively use the server-side generator
- BOE flow exclusively uses the client-side generator

**Mandate fields:** `port_of_entry` and `importer_tin` remain optional. Making them mandatory would block existing worksheets that were created before these fields existed. Operators should be prompted to fill them via UI validation warnings.

---

## Files Modified

| File | Type | Change |
|---|---|---|
| `server/customs-engine/services/customsEngine.js` | Modified | Added `duty_regime` object to `evaluateImport()` output |
| `server/customs/tariffEngine.js` | Modified | Added `duty.sadc_preferential` and `duty.comesa_preferential` flags |
| `server/processing/hybridClassifier.js` | Modified | Pass `classification_review_id` from engineResult to result |
| `server/processing/processingRoutes.js` | Modified | Include `classification_review_id` in `buildLineItem()` |
| `server/routes/worksheets.js` | Modified | Add `POST /:id/apply-review` route |

## Files Created

| File | Type | Purpose |
|---|---|---|
| `server/customs/testing/testP2Regression.js` | NEW | 33 regression tests (SADC-8, HS-8, CARGO-8, XML-5, PERF-4) |
| `SPRINT_5_P2_IMPLEMENTATION_PLAN.md` | NEW | This file |
| `SPRINT_5_P2_VERIFICATION.md` | NEW | Test results + security findings |
| `SPRINT_5_P2_COMPLETION.md` | NEW | Executive summary |
| `SPRINT_5_P2_CLASSIFICATION_BENCHMARK.md` | NEW | Benchmark status + findings |

## No Schema Migrations

No database schema changes are required for P2:
- `duty_regime` is a computed output field — no column needed
- `classification_review_id` is stored in the `line_items` JSON blob — no column needed
- `apply-review` reads from and writes to existing columns

---

## Constraints Respected

- No second customs engine created
- No duplicate classification engine
- No second XML generator
- Legacy LunaraeBOE.jsx generator preserved (BOE flow depends on it)
- Tenant isolation preserved on every new endpoint
- No values trusted from frontend for financial calculations
- COO certificate requirement documented but not fabricated
- All AI calls remain server-side
