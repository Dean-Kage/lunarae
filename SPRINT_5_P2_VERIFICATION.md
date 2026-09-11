# Sprint 5 P2 Verification Report
**Lunarae Customs Intelligence Platform**
**Date:** 2026-08-24

---

## 1. Test Results

### P2 Regression (new — 33 tests)
```
node server/customs/testing/testP2Regression.js

PASSED: 33 / FAILED: 0 / TOTAL: 33
```

Categories:
- SADC-1..8: SADC/COMESA duty regime output
- HS-1..8: Approved HS propagation pipeline
- CARGO-1..8: Extended cargo / regulatory coverage
- XML-1..5: ASYCUDA XML hardening / legacy generator isolation
- PERF-1..4: Hybrid classifier performance assertions

### P1 Regression (existing — 29 tests)
```
node server/customs/testing/testP1Regression.js

PASSED: 29 / FAILED: 0 / TOTAL: 29
```

### P0 Regression (existing — 16 tests)
```
node server/customs/testing/testP0Regression.js

PASSED: 16 / FAILED: 0 / TOTAL: 16
```

### Total: **78 / 78 passing**

---

## 2. Build

```
npm run build
✓ 3163 modules transformed.
✓ built in 53.49s
[exited with code 0]
```

Pre-existing warning: chunk > 500 kB (`index-DI_GhZhm.js` = 1,579.83 kB). Not introduced by P2.

---

## 3. Database

**No migration required for P2.**

All P2 changes use existing columns:
- `duty_regime` is computed on the fly in `evaluateImport()` — no column
- `classification_review_id` is stored in the `line_items` JSON blob — no new column
- `apply-review` reads from `classification_reviews` and writes to `worksheets.line_items` — no schema change

Previous migrations still applied:
- `007_worksheet_xml_fields.sql` — columns `port_of_entry`, `importer_tin`, `xml_generated_at`, `xml_generated_by` confirmed in production schema

---

## 4. P2-A — SADC Duty Regime

**Status: PASS**

| Control | Verified |
|---|---|
| `duty_regime.regime` exposed | SADC-2 ✓ |
| MFN when no country | SADC-3 ✓ |
| SADC for South Africa | SADC-4 ✓ |
| `preferential_eligible: true` when SADC < MFN | SADC-5 ✓ |
| MFN for non-member country | SADC-6 ✓ |
| `tariffEngine.duty.sadc_preferential` flag | SADC-7 ✓ |
| Ch.84 and Ch.85 HAVE SADC rates (P1 report error corrected) | SADC-8 ✓ |
| COO certificate documented as required | `coo_required: true` in output ✓ |
| COO not auto-verified | `coo_verified: false` always ✓ |

**P1 Report Correction:** The P1 verification report stated "SADC rates not available for Ch.84 and Ch.85." This was incorrect. All 68 enriched codes in `tariffCodes.json` have `duty_rates.sadc` populated, including Ch.84 (6 codes) and Ch.85 (7 codes). The P2 implementation confirmed this and SADC-8 captures it as a permanent regression guard.

---

## 5. P2-B — Approved HS Propagation

**Status: PASS**

| Control | Verified |
|---|---|
| `classification_review_id` in hybridClassifier output | HS-1 ✓ |
| `classification_review_id` in buildLineItem | HS-2 ✓ |
| `/apply-review` route exists | HS-3 ✓ |
| Worksheet company isolation | HS-4 ✓ |
| Review company isolation | HS-5 ✓ |
| Unapproved review rejected | HS-6 ✓ |
| `original_ai_hs` preserved on first change | HS-7 ✓ |
| Financial recalculation when HS changes | HS-8 ✓ |

### Data Flow (end-to-end)

```
POST /api/process/classify-items
  → buildLineItem()
      → cl.classification_review_id          ← NEW: review row ID in line item

POST /api/customs/review/approve
  → reviewStore.approve()                    ← sets classification_reviews.approved_hs

POST /api/worksheets/:id/apply-review
  { review_id, line_index }
  → verify worksheet company_id == user.company_id (404 on mismatch)
  → verify review company_id == user.company_id (404 on mismatch)
  → verify review.status = approved|auto_approved (422 otherwise)
  → item.original_ai_hs preserved (first change only)
  → item.hs_code = review.approved_hs
  → item.approved_hs = review.approved_hs
  → recalculate duty/VAT/excise/surtax if HS changed
  → persist updated line_items JSON
  → audit log: review_id, line_index, old_hs, new_hs, hs_changed
```

---

## 6. P2-C — Cargo/Regulatory Coverage

**Status: PASS**

| Cargo | HS Code | MFN | SADC | CBCA | Licence | VAT |
|---|---|---|---|---|---|---|
| Boneless beef | 02013000 | 40% | 0% | Yes (if > $1k) | Yes | Exempt |
| Frozen chicken | 02071200 | 40% | 5% | Yes | Yes | Exempt |
| Maize | 10059000 | 5% | 0% | Yes | Yes | Exempt |
| Beer | 22030000 | 60% | 25% | No | No | 15.5% |
| Passenger vehicle (petrol) | 87032319 | 40% | — | No | No | 15.5% |
| Solar panels | 85414090 | 0% | 0% | No | No | 15.5%/Exempt |
| Cigarettes | 24022000 | — | — | — | — | 15.5% |

Notes:
- All excise-bearing goods confirmed via `exciseService.getExcise()`
- Vehicle age compliance (`SI 157/2024`) returned by `evaluateImport()` for Ch.87 + `yearOfManufacture`
- CBCA threshold $1,000 FOB per `SI 35/2024`
- Surtax for chicken per `SI 50A/2025`

---

## 7. P2-D — ASYCUDA XML Hardening

**Status: PASS**

| Control | Verified |
|---|---|
| Server generator is authoritative | XML-1 ✓ |
| Legacy `generateASYCUDAXml()` preserved in LunaraeBOE.jsx | XML-2 ✓ |
| Server generator does not `require()` LunaraeBOE.jsx | XML-2 ✓ |
| VAT = 15.5% in generated XML | XML-3 ✓ |
| XML entity escaping | XML-4 ✓ |
| Safe filename | XML-5 ✓ |

**Legacy generator decision:**
The client-side `generateASYCUDAXml()` in `LunaraeBOE.jsx` is called on 6 sites within the BOE flow (lines 727, 832, 1339, 1577, 1767). Removing it would break the legacy BOE workflow. It has been preserved. The two generators serve different workflows (BOE vs Worksheet) and do not interfere.

**Mandatory field decision:**
`port_of_entry` and `importer_tin` remain optional. The server-side generator defaults to `ZWBB` (Beitbridge) when `port_of_entry` is missing. Making them mandatory would block exports for worksheets created before these fields existed. UI-level validation warnings are the appropriate enforcement mechanism.

---

## 8. P2-F — Performance / Cost

**Status: PASS (documented)**

| Check | Finding |
|---|---|
| `CONFIDENCE_THRESHOLD` | 90 (0-100 scale) — AI called only when static < 90% | PERF-1 ✓ |
| Cache checked before engine | Yes — cache lookup is first step | PERF-2 ✓ |
| AI conditional on `needsAI` | Yes — `if (needsAI)` guards AI call | PERF-3 ✓ |
| Cache only for confident results | `finalConf >= 60` | PERF-4 ✓ |

No performance regressions introduced. P2 changes are additive.

---

## 9. Security Findings

| Scenario | Result |
|---|---|
| Unauthenticated apply-review request | 401 from `verifyToken` |
| Company A applies review to Company B worksheet | 404 (company isolation on worksheet) |
| Company A applies Company B's review | 404 (company isolation on review) |
| Unapproved review applied to worksheet | 422 `REVIEW_NOT_APPROVED` |
| Reviewer identity from request body | NOT allowed — identity from `req.user.id` only |
| Invalid line_index | 400 `LINE_INDEX_OUT_OF_RANGE` |
| Missing exchange rate on XML export | 422 from existing gate |
| Draft worksheet XML export | 422 `DECLARATION_NOT_READY` (P1 gate preserved) |
| XML entity injection | Escaped via `xe()` function (P1 guard preserved) |
| Frontend financial values trusted | Never — recalculation uses tariff database |
| COO certificate auto-verified | Never — `coo_verified: false` is always documented |
| SADC rate applied without country | Never — requires explicit `country` parameter |

---

## 10. Known Limitations

1. **AI benchmark metrics not measured** — `OPENROUTER_API_KEY` not available locally. Static and performance metrics documented; AI accuracy requires a key.
2. **Learning cache not warmed** — `classification_feedback` empty in dev. Dice-based learning accuracy cannot be measured without production data.
3. **apply-review line_index required** — for worksheets created before P2, line items may lack `classification_review_id`. The `line_index` parameter allows explicit targeting regardless.
4. **Financial recalculation on HS change uses MFN rate** — the recalculation in `apply-review` uses `tariffService.getFullTariff(newHs, 'general')`. If the worksheet's country of origin triggers SADC rates, the recalculated values may not reflect the preferential rate. A full re-evaluate would be needed for precise SADC-adjusted figures.
5. **Legacy BOE XML generator has known issues** — VAT rate 14.5%, country hardcoded to ZA. These remain as-is because fixing them would require touching the legacy BOE flow (out of P2 scope). The server-side worksheet generator is correct.
6. **`port_of_entry` defaults to Beitbridge** — operators must populate this field for accurate port-of-entry in ASYCUDA XML.

---

## 11. Deployment Steps

```bash
# No database migration required for P2

# 1. Restart the Node.js server (clear module cache)
pm2 restart lunarae-api   # or equivalent

# 2. Verify health endpoint
curl http://localhost:4000/api/health

# 3. Confirm P2 regression tests pass in target environment
node server/customs/testing/testP2Regression.js

# 4. With OPENROUTER_API_KEY available, run AI benchmark (optional)
node server/customs/testing/accuracyRunner.js
```

---

## 12. P3 Readiness

P3 is ready to begin. No P3 files were touched in P2.

P3 scope items:
- PDF export (worksheet / declaration)
- Worksheet line items as own normalized table (currently JSON blob)
- Legacy BOE deprecation path
- Processing time tracking
- ASYCUDA country-of-origin fix in legacy BOE generator
- ASYCUDA World direct API (upload, not just download)
