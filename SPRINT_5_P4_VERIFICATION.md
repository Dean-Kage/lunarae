# Sprint 5 P4 Verification Report
## Tax & XML Calculation Consistency

**Date:** 2026-08-25  
**Scope:** Sprint 5 P4 — Fix divergences between `evaluateImport`, `apply-review`, and ASYCUDA XML generation  
**Status:** ✅ ALL FIXES APPLIED — 144/144 TESTS PASS

---

## 1. Executive Summary

Three calculation divergences were identified and fixed. All fixes bring the divergent code paths into alignment with the authoritative `buildLineItem()` formula established in P0.

| Finding | File | Status |
|---------|------|--------|
| P4-1: `evaluateImport()` included surtax in VAT base | `customsEngine.js` | ✅ Fixed |
| P4-2 (extended): `apply-review` excise used CIF-only base | `worksheets.js` | ✅ Fixed |
| P4-3: XML `<Duty_tax_Base>` for VAT omitted excise | `asycudaXmlExporter.js` | ✅ Fixed |

**Authoritative rule** (P0 buildLineItem comment, confirmed by P0_COMPLETION.md and P0-3-D regression test):
```
duty    = CIF × dutyRate
excise  = (CIF + duty) × exciseRate     ← CIF+duty base
vatBase = CIF + duty + excise            ← surtax NOT included
surtax  = CIF × surtaxRate              ← parallel tax; in totalTaxes, not vatBase
```

---

## 2. Pre-Modification Baseline Comparison

### VAT base formula across code paths — BEFORE P4

| Code path | Formula used | Correct? |
|-----------|-------------|----------|
| `buildLineItem()` in `processingRoutes.js` | `CIF + duty + excise` | ✅ Authoritative |
| `evaluateImport()` in `customsEngine.js` | `CIF + duty + surtax + excise` | ❌ Includes surtax |
| `apply-review` recalc in `worksheets.js` | `CIF + duty + (CIF×exciseRate)` | ❌ Wrong excise base |
| XML `<Duty_tax_Base>` in `asycudaXmlExporter.js` | `(CIF + duty) × rbz` | ❌ Missing excise |

### Concrete divergence example — clothing (61091000), CIF = 1000

| Tax component | buildLineItem | evaluateImport (before) | Δ |
|--------------|--------------|-------------------------|---|
| duty (40%)   | 400           | 400                     | 0 |
| surtax (30%) | 300           | 300                     | 0 |
| excise       | 0             | 0                       | 0 |
| **vatBase**  | **1400**      | **1700** (incl. surtax) | **+300** |
| VAT (15.5%)  | 217.00        | 263.50                  | +46.50 |

### Concrete divergence example — beer (22030000), CIF = 500

| Tax component | buildLineItem | apply-review (before) | Δ |
|--------------|--------------|----------------------|---|
| duty          | D             | D (same)             | 0 |
| excise base   | CIF + duty    | CIF only             | −D |
| excise amount | (CIF+D)×0.4  | CIF×0.4              | varies |
| vatBase       | CIF+D+excise  | CIF+D+(CIF×0.4)      | varies |

### Concrete divergence example — beer, XML, CIF = 1000, duty = 250, excise = 500

| XML element | Before (asycudaXmlExporter) | After (P4 fix) | Δ |
|------------|---------------------------|----------------|---|
| `<Duty_tax_Base>` for code 102 | (1000+250)×rbz | 1750×rbz (vat_base_usd) | +500×rbz |
| `<Duty_tax_amount>` for code 102 | 271.25×rbz (correct) | 271.25×rbz | 0 |
| base × rate = amount? | 1250 × 0.155 = 193.75 ≠ 271.25 | 1750 × 0.155 = 271.25 ✓ | — |

---

## 3. Fixes Applied

### Fix 1 — `customsEngine.evaluateImport()` VAT base (P4-1)

**File:** `server/customs-engine/services/customsEngine.js`, line 92–94

**Before:**
```js
// -- VAT base = CIF + duty + surtax + excise
const vatBase = _round(cif + dutyAmt + surtaxAmt + exciseAmt);
```

**After:**
```js
// -- VAT base = CIF + duty + excise (authoritative rule — matches buildLineItem)
// Surtax is a parallel tax on CIF; it does not feed into the VAT base.
const vatBase = _round(cif + dutyAmt + exciseAmt);
```

`totalTaxes` continues to include `surtaxAmt` — only the VAT base was changed.

---

### Fix 2 — `apply-review` excise base in `worksheets.js` (scope expansion)

**File:** `server/routes/worksheets.js`, line 561–562

**Before:**
```js
const duty    = +(cif * newDutyRate).toFixed(2)
const excise  = +(cif * newExcRate).toFixed(2)   // wrong: CIF-only base
const vatBase = cif + duty + excise
```

**After:**
```js
const duty    = +(cif * newDutyRate).toFixed(2)
// Excise base = CIF + duty (per exciseService.calculateExcise — matches buildLineItem)
const excise  = +((cif + duty) * newExcRate).toFixed(2)
const vatBase = cif + duty + excise
```

This was discovered during P4 investigation. It is within scope as a third formula divergence in the tax calculation path. The fix brings `apply-review` into alignment with `evaluateImport` and `buildLineItem`.

---

### Fix 3 — XML `<Duty_tax_Base>` for VAT code 102 (P4-2)

**File:** `server/export/asycudaXmlExporter.js`, item loop (~line 193–195, 237)

**Variable added in item loop:**
```js
// VAT base from stored authoritative field (CIF + duty + excise).
// Falls back to (CIF + duty) for line items created before vat_base_usd was added.
const vatBaseUsd = nn(item.vat_base_usd) || (cif + dutyUsd);
```

**XML line changed:**
```xml
<!-- Before: -->
<Duty_tax_Base>${n((cif + dutyUsd) * rbz)}</Duty_tax_Base>

<!-- After: -->
<Duty_tax_Base>${n(vatBaseUsd * rbz)}</Duty_tax_Base>
```

The fix reads the stored `vat_base_usd` field that `buildLineItem` persists in `line_items` JSON. This avoids re-deriving the formula in the XML generator and ensures the XML base always matches the worksheet's authoritative stored value.

**Backward compatibility:** The `|| (cif + dutyUsd)` fallback handles line items created before `vat_base_usd` was introduced (pre-P0 data).

---

### Test updates — existing test files

Two existing test cases referenced the old (incorrect) behaviour and were updated to match the authoritative formula:

**`server/customs-engine/tests/testVAT.js` — VAT-24:**
- Expected VAT base: `1700` (CIF+duty+surtax) → `1400` (CIF+duty)
- Expected VAT: `263.50` → `217.00`
- Added assertion for `result.vat.base`

**`server/customs-engine/tests/testDuty.js` — DUTY-18:**
- Test name updated to clarify authoritative rule
- `expectedVATBase` formula: removed `result.surtax.amount` from the sum

---

## 4. New Regression Test Suite

**File:** `server/customs/testing/testP4Regression.js`

17 deterministic regression tests across 4 test groups:

| Group | Tests | Subject |
|-------|-------|---------|
| TEST 1 — Plain goods | P4-1A, P4-1B | Laptops (84713000) — no surtax, no excise |
| TEST 2 — Surtax goods | P4-2A, P4-2B, P4-2C | Clothing (61091000) — surtax excluded from vatBase |
| TEST 3 — Excise goods | P4-3A, P4-3B, P4-3C | Beer (22030000) — excise on CIF+duty base |
| Combined edge case | P4-4A, P4-4B | Cigarettes (24022000) — surtax+excise together |
| Apply-review consistency | P4-5A, P4-5B | Beer + chicken via tariffService |
| XML Duty_tax_Base | P4-6A, P4-6B | vat_base_usd used; excise goods verified |
| XML VAT reconciliation | P4-7A, P4-7B | base × rate = amount (within 0.01 rounding) |
| XML backward compat | P4-8A | Missing vat_base_usd falls back to CIF+duty |

---

## 5. Test Results — All Suites

### Pre-fix baseline (recorded before fixes)

All existing tests passed before P4 fixes except the two tests (VAT-24, DUTY-18) that had been written to match the old (wrong) formula.

### Post-fix results

| Suite | Tests | Result |
|-------|-------|--------|
| `testVAT.js` | 25 | ✅ 25/25 PASS |
| `testDuty.js` | 24 | ✅ 24/24 PASS |
| `testP0Regression.js` | 16 | ✅ 16/16 PASS |
| `testP1Regression.js` | 29 | ✅ 29/29 PASS |
| `testP2Regression.js` | 33 | ✅ 33/33 PASS |
| `testP4Regression.js` | 17 | ✅ 17/17 PASS |
| **Total** | **144** | ✅ **144/144 PASS** |

---

## 6. Security Properties Preserved

All security constraints from the P4 task specification were maintained throughout:

| Property | Preserved |
|----------|-----------|
| `verifyToken` middleware on all authenticated routes | ✅ Untouched |
| `company_id` always sourced from `req.user` (never request body) | ✅ Untouched |
| Authenticated review routes with company isolation | ✅ Untouched |
| Worksheet ownership checks | ✅ Untouched |
| Export authorization guard | ✅ Untouched |
| JWT production guard | ✅ Untouched |
| Upload limits | ✅ Untouched |

---

## 7. Out-of-Scope Items (Not Modified)

Per task constraints, the following were not touched:

- AI classification and confidence logic
- Review workflow and learning threshold
- Authentication and payment systems
- Frontend routing and architecture
- Subscription logic
- SADC/COMESA trade regime logic
- Country-code resolution (fixed in P3 Integration Verification, not re-touched)
- All other customs rules not in the tax calculation path

---

## 8. Deferred Findings

No new unrelated findings were discovered during P4 investigation that require deferral.

---

## 9. Build

`npm run build` (Vite 5.4.21) — run post-fix: **✅ exit code 0, built in 3m 39s**

```
✓ 3163 modules transformed.
dist/index.html                         1.42 kB  │ gzip:   0.75 kB
dist/assets/index-eNgF7WhP.css         23.12 kB  │ gzip:   5.58 kB
dist/assets/InvoiceAnalytics-xfb2wBlX.js  12.88 kB
dist/assets/LunaraeBOE-qDRS09KV.js   114.86 kB
dist/assets/SuperAdmin-C-k6QOud.js   281.19 kB
dist/assets/index-CNoA_yzL.js      1,579.78 kB  │ gzip: 451.41 kB
✓ built in 3m 39s
PWA v1.3.0 — 14 entries precached (2335.37 KiB)
```

> **Note:** The 1,579 kB chunk warning on `index-CNoA_yzL.js` is pre-existing and unrelated to P4. It requires a separate code-splitting effort and is documented as a deferred finding.

---

## 10. Files Modified

| File | Change | Sprint |
|------|--------|--------|
| `server/customs-engine/services/customsEngine.js` | Remove surtax from vatBase in evaluateImport | P4 Fix 1 |
| `server/routes/worksheets.js` | Excise base in apply-review: CIF → CIF+duty | P4 Fix 2 |
| `server/export/asycudaXmlExporter.js` | XML VAT base uses stored vat_base_usd | P4 Fix 3 |
| `server/customs-engine/tests/testVAT.js` | VAT-24 updated for authoritative formula | P4 test update |
| `server/customs-engine/tests/testDuty.js` | DUTY-18 updated for authoritative formula | P4 test update |
| `server/customs/testing/testP4Regression.js` | **NEW** — 17-test P4 regression suite | P4 |
| `server/customs/tariffEngine.js` | Docstring: "e.g. 14.5" → "e.g. 15.5" | Integration Verification |
| `server/export/asycudaXmlExporter.js` | COUNTRY_CODES map + resolveCountryCode helper | Integration Verification |

---

*Report generated by Lunarae development team — Sprint 5 P4 Completion*
