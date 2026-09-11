# Sprint 5 P0 Completion Report
**Lunarae Customs Intelligence Platform**
**Completed:** 2026-08-24

---

## Summary

All three P0 issues identified in the Sprint 5 Discovery Audit have been resolved. The frontend build passes. 65 automated tests pass (16 P0 regression, 25 VAT, 24 duty). P1 has NOT been started.

---

## 1. Files Changed

| File | Change |
|---|---|
| `server/constants.js` | **NEW** — Central `ZW_VAT_RATE = 15.5` constant |
| `server/customs/evaluateRoutes.js` | Added `verifyToken` + `aiLimiter` + `companyId` thread-through |
| `server/customs/customsDecisionEngine.js` | Added `companyId` to `evaluate()` parameters; passed to `reviewClassification()` |
| `server/processing/processingRoutes.js` | Extracted `buildLineItem()` helper; both sync and background paths use it; VAT fallback → `ZW_VAT_RATE` |
| `server/customs/intelligence/tariffRoutes.js` | Admin default `vat_rate ?? 15` → `vat_rate ?? ZW_VAT_RATE` (both INSERT and VERSION rows) |
| `server/customs-engine/services/customsEngine.js` | VAT fallback `14.5` → `ZW_VAT_RATE` |
| `server/customs-engine/services/validationService.js` | VAT fallback `14.5` → `ZW_VAT_RATE` |
| `server/customs-engine/services/tariffService.js` | VAT fallback `|| 14.5` → `|| ZW_VAT_RATE` |
| `server/customs-engine/routes/customs.js` | Health endpoint: `'14.5%'` → `'15.5%'` |
| `server/customs-engine/database/tariffCodes.json` | `_meta.vat_rate` 14.5 → 15.5; 44 standard-rate entries 14.5 → 15.5 (24 exempt entries unchanged) |
| `data/lunarae_knowledge_base.json` | All 6,731 standard-rate entries: `vat_rate 0.145` → `0.155` |
| `server/customs-engine/tests/testVAT.js` | `STANDARD_VAT` 14.5 → 15.5; VAT-24 expected VAT calculation updated; test descriptions updated |
| `server/customs-engine/tests/testDuty.js` | DUTY-14 assertion and description updated to 15.5% |
| `server/schema/migrations/006_fix_vat_rate.sql` | **NEW** — Corrects existing `tariff_rules` / `tariff_versions` rows with 15% or 14.5% to 15.5% |
| `server/customs/testing/testP0Regression.js` | **NEW** — 16 regression tests covering all three P0 fixes |

---

## 2. P0-1 — Evaluate Endpoint Security Fix

**SEC-001 (HIGH): `POST /api/customs/evaluate` was publicly accessible without authentication.**

### What was wrong
`server/customs/evaluateRoutes.js` registered `router.post('/', async (req, res) => {` with no middleware. Any unauthenticated client could call the full customs decision engine, trigger AI classification, and write rows to `classification_reviews`.

### Fix applied
```js
// Before:
router.post('/', async (req, res) => {

// After:
router.post('/', verifyToken, aiLimiter, async (req, res) => {
```

Additionally:
- `verifyToken` (HttpOnly cookie + Bearer fallback) is now enforced
- `aiLimiter` (30 requests per 15 min) is applied — the endpoint can trigger OpenRouter AI calls
- `companyId` is extracted from `req.user.company_id` (the authenticated user's tenant ID) and passed into `evaluate()` → `reviewClassification()` so that all classification review rows created via this endpoint are correctly tenant-scoped

### Security properties
- Unauthenticated request → 401 `{"error":"Authentication required"}`
- Valid token, expired token → 401 `{"error":"Invalid or expired token — please log in again"}`
- Rate limit exceeded → 429 (aiLimiter message)
- Frontend callers (`LunaraeBOE.jsx`) already use `credentials: 'include'` — no frontend changes required

---

## 3. P0-2 — VAT Fallback Fix

**Correct Zimbabwe VAT rate for this system: 15.5%**

The audit identified a 15% default in `tariffRoutes.js` (admin-created tariff rules) and a 14.5% fallback throughout the calculation path. Both are now corrected.

### Central constant created
`server/constants.js` exports `ZW_VAT_RATE = 15.5`. All calculation paths reference this constant instead of inline magic numbers.

### Code fallbacks updated
| File | Before | After |
|---|---|---|
| `tariffRoutes.js` (admin default) | `vat_rate ?? 15` | `vat_rate ?? ZW_VAT_RATE` |
| `processingRoutes.js` | `(cl.tariff.vat.rate ?? 14.5) / 100` | `(cl.tariff.vat.rate ?? ZW_VAT_RATE) / 100` |
| `customsEngine.js` (legacy) | `tariff ? tariff.vat_rate : 14.5` | `tariff ? tariff.vat_rate : ZW_VAT_RATE` |
| `validationService.js` (legacy) | `isKnown ? tariff.vat_rate : 14.5` | `isKnown ? tariff.vat_rate : ZW_VAT_RATE` |
| `tariffService.js` (legacy) | `tariffDB._meta.vat_rate \|\| 14.5` | `tariffDB._meta.vat_rate \|\| ZW_VAT_RATE` |

### Data files updated
| Source | Records updated |
|---|---|
| `tariffCodes.json` `_meta` | `vat_rate: 14.5` → `15.5` |
| `tariffCodes.json` standard-rate codes | 44 entries: `vat_rate: 14.5` → `15.5` |
| `tariffCodes.json` exempt codes | 24 entries: `vat_rate: 0` — **unchanged** |
| `lunarae_knowledge_base.json` | 6,731 entries: `vat_rate: 0.145` → `0.155` |

### Database migration required
`server/schema/migrations/006_fix_vat_rate.sql` must be applied to production to correct any `tariff_rules` and `tariff_versions` rows created before this fix. It is idempotent and non-destructive. VAT-exempt rows (`vat_rate = 0`) are not touched.

---

## 4. P0-3 — Background Job Calculation Consistency

**Background `processJobAsync` was producing VAT = 0, no excise, no surtax, incorrect VAT base for all items.**

### What was wrong
The synchronous `classify-items` handler had a complete 17-field line item builder with excise, VAT, surtax, and all AI enrichment fields. The background `processJobAsync` had a separate inline block that only computed: `fob`, `cif`, `duty`, then hardcoded `vat_usd: 0` and `total_duty_usd = duty only`. This meant any large invoice processed via the job queue produced incorrect tax totals in the resulting worksheet.

### Fix applied
Extracted the complete per-item calculation into a single shared `buildLineItem(item, cl, context)` helper at the top of `processingRoutes.js`. Both paths now call it:

```js
// Synchronous path — unchanged externally:
const line_items = items.map((item, i) =>
  buildLineItem(item, classified[i] || {}, { freightShare, insuranceShare })
);

// Background path — now uses the same function:
r.value.forEach((cl, ii) => {
  allItems.push(buildLineItem(chunk[ii], cl, { freightShare, insuranceShare }));
});
```

### What `buildLineItem` now produces for both paths
- CIF calculation (FOB × (1 + freight + insurance))
- Customs duty (CIF × duty_rate)
- Excise duty (from `exciseService.calculateExcise`)
- VAT at 15.5% (or tariff-provided rate) on CIF + duty + excise base
- Surtax on CIF
- `total_duty_usd` = duty + excise + VAT + surtax
- All AI enrichment fields (`ai_hs_code`, `ai_reasoning`, `alternatives`, etc.)
- All compliance flags (`cbca_required`, `import_licence_required`, `compliance_status`)
- Review fields (`review_required`, `review_status`, `_source`)

The background and synchronous paths now produce identical output for the same input.

---

## 5. Tests Executed

### P0 Regression Tests (new)
`node server/customs/testing/testP0Regression.js`
```
PASSED: 16 / FAILED: 0 / TOTAL: 16
```

### VAT Test Suite (existing — updated for 15.5%)
`node server/customs-engine/tests/testVAT.js`
```
PASSED: 25 / FAILED: 0 / TOTAL: 25
```

### Duty Test Suite (existing — updated for 15.5%)
`node server/customs-engine/tests/testDuty.js`
```
PASSED: 24 / FAILED: 0 / TOTAL: 24
```

### Total: 65 / 65 passing

---

## 6. Build Result

```
npm run build
✓ 3163 modules transformed.
✓ built in 1m 36s
[exited with code 0]
```

Pre-existing warning (pre-dates Sprint 5): large chunk > 500 kB (`index-4CI2ZXZq.js` = 1,577.87 kB). Not introduced by P0 changes.

---

## 7. Security Verification

| Check | Result |
|---|---|
| `POST /api/customs/evaluate` requires auth | PASS — `verifyToken` on route |
| Rate limiting on evaluate | PASS — `aiLimiter` 30/15min applied |
| `company_id` from `req.user` only | PASS — `req.user.company_id` used; no `company_id` from body |
| Stack traces not exposed to client | PASS — `e.message` only; no stack in error responses |
| OpenRouter API key not in responses | PASS — server-side only; not in any response body |
| VAT-exempt goods remain at 0% | PASS — 24 tariffCodes.json exempt entries untouched |
| Existing auth routes unmodified | PASS — `server/middleware/auth.js` not touched |
| Tenant isolation on worksheets/reviews | PASS — not modified; existing guards intact |

---

## 8. Remaining Warnings

1. **Frontend chunk size** — `index-4CI2ZXZq.js` is 1.578 MB minified. Pre-existing warning; not P0 scope.
2. **`reviewWorkflow.js` learning disabled** — `const learned = null` hardcoded. This is P1 scope (learning activation). Not changed in P0.
3. **ASYCUDA country-of-origin hardcoded to `ZA`** — In `LunaraeBOE.jsx` client-side XML generator. P1/P2 scope.
4. **`/api/invoice/extract` unauthenticated** — Intentional design for the extract endpoint; carries file upload risk mitigated by size/type limits. P2 review.

---

## 9. Deployment / Migration Requirements

Before deploying P0 to production:

1. **Run migration `006_fix_vat_rate.sql`** against the production MySQL database to correct any admin-created tariff rules with incorrect VAT defaults (15% or 14.5%). The migration is idempotent.

2. **Restart the Node server** — required for Node's module cache to pick up updated JSON data files (`tariffCodes.json`, `lunarae_knowledge_base.json`). These are loaded with `require()` at startup.

3. **No other schema changes** required for P0.

---

## 10. P1 Status

**P1 has NOT been implemented.**

No changes were made to:
- `server/customs/review/reviewWorkflow.js` (learning workflow)
- `server/routes/worksheets.js` (XML export)
- `src/pages/ReviewQueue.jsx` (standalone review page)
- `src/pages/LunaraeBOE.jsx`
- Any other P1 scope files

P1 is ready to begin on explicit instruction.
