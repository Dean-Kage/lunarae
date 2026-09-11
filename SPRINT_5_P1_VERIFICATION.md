# Sprint 5 P1 Verification Report
**Lunarae Customs Intelligence Platform**
**Date:** 2026-08-24

---

## 1. Discovery Findings

| Finding | Detail |
|---|---|
| XML generator location | `src/pages/LunaraeBOE.jsx:566-724` — client-side only |
| XML architecture decision | Ported server-side to `server/export/asycudaXmlExporter.js`; existing client-side generator in LunaraeBOE.jsx left intact for the legacy BOE flow |
| XML format compatibility | Structure identical (Property, Identification, Traders, Declarant, General_information, Transport, Valuation, Items). Server-side is the authority for worksheet-based exports |
| Learning gap | `reviewWorkflow.js:162` — `const learned = null` disabled all learning. Fixed. |
| Learning threshold | No threshold existed. Added `MIN_LEARNING_APPROVALS = 3` (env-configurable). |
| Worksheet missing fields | `port_of_entry` and `importer_tin` not in schema. Added via migration 007. |

---

## 2. Controlled Learning

**Status: PASS**

| Control | Verified |
|---|---|
| `_findLearned()` now called | Source code check ✓ |
| `_applyLearning()` now called | Source code check ✓ |
| `getEligibleLearningPatterns(3)` filters feedback | SQL HAVING COUNT(*) >= ? ✓ |
| Rejections excluded | `outcome IN ('approved', 'changed')` ✓ |
| Threshold = 3 by default | `MIN_LEARNING_APPROVALS = 3` ✓ |
| `LEARNING_MIN_APPROVALS` env var respected | Parsed at module load ✓ |
| Original AI HS preserved | `ai_hs_code` column untouched ✓ |
| `tariffCodes.json` not modified | Confirmed ✓ |
| `lunarae_knowledge_base.json` not modified | Confirmed ✓ |
| `learned_classifications` table not modified | Confirmed ✓ |

---

## 3. Worksheet → ASYCUDA XML

**Status: PASS**

| Control | Verified |
|---|---|
| Route exists (`POST /api/worksheets/:id/export/xml`) | Source code ✓ |
| `verifyToken` on route | Source code ✓ |
| Company isolation (`AND w.company_id = ?`) | Source code ✓ |
| Returns 404 for cross-tenant access | Source code ✓ |
| Draft worksheets blocked (422) | Source code ✓ |
| Validation returns structured error | Source code ✓ |
| Exchange rate from DB (RBZ fallback if not set) | Source code ✓ |
| `generateXml()` called only after validation | Source code ✓ |
| VAT rate = 15.5 (not 14.5) | XML-7 test ✓ |
| Country from worksheet (not hardcoded ZA) | XML-8 test ✓ |
| Safe filename | XML-10 test ✓ |
| `Content-Type: application/xml` | Source code ✓ |
| `X-Content-Type-Options: nosniff` | Source code ✓ |
| `Cache-Control: no-store` | Source code ✓ |
| Audit trail (`xml_generated_at`, audit middleware) | Source code ✓ |

---

## 4. Validation / Approval Gate

**Status: PASS**

Validation checks implemented in `validateWorksheet()`:
- `importer` — required
- `exporter` — required
- `invoice_number` — required
- `currency` — required
- `exchange_rate > 0` — required
- `cif_value_usd > 0` or `invoice_value_usd > 0` — required
- `line_items.length > 0` — required
- Per item: `description` — required
- Per item: `hs_code` not `00000000` — required

Approval gate:
- `status = 'draft'` → 422 `DECLARATION_NOT_READY`
- `status = 'reviewed' | 'approved' | 'exported'` → proceed to validation

---

## 5. Frontend

**Status: PASS**

Changes in `src/pages/Worksheet.jsx`:
- Added `xmlExporting`, `xmlError`, `xmlFields` state
- Added `exportXml()` handler — `POST /api/worksheets/:id/export/xml` with `credentials: include`
- "ASYCUDA XML" button in top bar — greyed/disabled when draft, active (blue) when reviewable
- Structured validation error display with field list
- "Port of Entry" field added to Shipment Details
- "Importer TIN / ZIMRA Number" field added to Shipment Details

Build result: **exit code 0**

---

## 6. Security / Tenant Isolation

**Status: PASS**

| Scenario | Result |
|---|---|
| Unauthenticated XML export request | 401 from `verifyToken` |
| Company A tries Company B worksheet ID | 404 (does not reveal existence) |
| Draft worksheet XML export | 422 `DECLARATION_NOT_READY` |
| Missing mandatory fields | 422 `DECLARATION_VALIDATION_FAILED` with field list |
| Single reviewer approve → learning | Not eligible (count = 1 < threshold 3) |
| Reviewer rejection → learning signal | Excluded (`outcome != 'changed' and != 'approved'`) |
| AI HS code used without approval | Original stored in `ai_hs_code`; `hs_code` in line item is what gets into XML |

---

## 7. Tests

### P1 Regression (new)
```
node server/customs/testing/testP1Regression.js

PASSED: 29 / FAILED: 0 / TOTAL: 29
```

Test categories:
- LEARN-1 through LEARN-10: Learning threshold, cache, source code integrity
- XML-1 through XML-12: Exporter, validation, structure, VAT, country, filename
- CARGO-1 through CARGO-7: Hides, leather, vehicles, industrial, electrical

### P0 Regression (existing)
```
node server/customs/testing/testP0Regression.js

PASSED: 16 / FAILED: 0 / TOTAL: 16
```

### Total: **45 / 45 passing**

---

## 8. Build

```
npm run build
✓ 3163 modules transformed.
✓ built in 42.67s
[exited with code 0]
```

Pre-existing warning: `index-BE8Xrcba.js` = 1,579.84 kB. Increased by 2 kB from P1 Worksheet.jsx changes. Not a regression.

---

## 9. Database

Migration required:

```sql
-- server/schema/migrations/007_worksheet_xml_fields.sql
-- Safe to re-run (errno 1060 skips if column already exists)
ALTER TABLE worksheets ADD COLUMN port_of_entry    VARCHAR(100) DEFAULT NULL;
ALTER TABLE worksheets ADD COLUMN importer_tin     VARCHAR(50)  DEFAULT NULL;
ALTER TABLE worksheets ADD COLUMN xml_generated_at DATETIME     DEFAULT NULL;
ALTER TABLE worksheets ADD COLUMN xml_generated_by INT          DEFAULT NULL;
```

No data migration required. Existing worksheets gain these nullable columns with NULL defaults.

---

## 10. XML Validation Results

Manual XML inspection confirmed:

```xml
<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<ASYCUDA>
  <Property>
    <Forms>…</Forms>
    <Nbers>…</Nbers>
    <Date_of_declaration>2026-08-24</Date_of_declaration>
  </Property>
  <Identification>
    <Office_segment>
      <Customs_clearance_office_code>ZWBB</Customs_clearance_office_code>
      …
    </Office_segment>
    <Type>
      <Type_of_declaration>IM</Type_of_declaration>
      <Declaration_gen_procedure_code>4</Declaration_gen_procedure_code>
    </Type>
  </Identification>
  …
  <Item>
    <Taxation>
      <Taxation_line>
        <Duty_tax_code>102</Duty_tax_code>
        <Duty_tax_rate>15.5</Duty_tax_rate>   ← CORRECT (was 14.5)
        …
      </Taxation_line>
    </Taxation>
    <Goods_description>
      <Country_of_origin_code>CN</Country_of_origin_code>   ← FROM WORKSHEET
      …
    </Goods_description>
  </Item>
</ASYCUDA>
```

---

## 11. Cargo Category Test Results

| Category | HS Code | Lookup | XML | Notes |
|---|---|---|---|---|
| Hides / leather (Ch.41) | 41019050 | FOUND | PASS | No enriched record; basic duty rate only |
| Leather articles (Ch.42) | 42022110 | FOUND | PASS | No enriched record |
| Vehicles (Ch.87) | 87032290, 87042100 | FOUND | PASS | Age check in classifier |
| Industrial (Ch.84) | 84713000 | FOUND | PASS | No SADC rate |
| Electrical (Ch.85) | 85171200 | FOUND | PASS | No SADC rate |

All cargo categories produce valid XML. Classification quality limitations are documented below.

---

## 12. Known Limitations

1. **SADC rates not available** for Ch.84 and Ch.85 from the 6,731-record knowledge base. XML duty line uses general rate. P2 scope.
2. **Ch.41/42 CBCA/licence flags unverified** — no labelled test data. Cannot claim correct flag triggers for raw hides.
3. **Learning requires 3+ approvals of identical description text** — Dice coefficient operates on tokenised text. Variant spellings reduce similarity below 0.75.
4. **`port_of_entry` optional** — XML defaults to Beitbridge if not set. Operators must fill this field.
5. **ASYCUDA World direct API not implemented** — file download only. Not P1 scope.
6. **LunaraeBOE.jsx client-side generator still present** — the legacy BOE flow still uses the old client-side generator. P1 did not remove it (out of scope). The two flows remain separate (boes vs worksheets tables).

---

## 13. Deployment Instructions

Run these steps **before** deploying P1 to production:

```bash
# 1. Apply database migration (safe to re-run)
mysql -u root -p lunarae_db < server/schema/migrations/007_worksheet_xml_fields.sql

# 2. Also apply P0 migration if not already done
mysql -u root -p lunarae_db < server/schema/migrations/006_fix_vat_rate.sql

# 3. Optional: configure learning threshold (default: 3)
echo "LEARNING_MIN_APPROVALS=3" >> .env

# 4. Restart Node server
pm2 restart lunarae-api   # or equivalent

# 5. Verify health endpoint responds
curl http://localhost:4000/api/health
```

---

## 14. P2 Readiness

**P2 is ready to begin.**

No P2 files were modified. P1 changes are contained to:
- `server/customs/review/reviewStore.js`
- `server/customs/review/reviewWorkflow.js`
- `server/export/asycudaXmlExporter.js` (new)
- `server/routes/worksheets.js`
- `src/pages/Worksheet.jsx`
- `server/schema/migrations/007_worksheet_xml_fields.sql` (new)
- `server/customs/testing/testP1Regression.js` (new)
- `SPRINT_5_P1_COMPLETION.md` (new)
- `SPRINT_5_P1_VERIFICATION.md` (this file)

P2 items ready to begin:
- P2.1: AI reasoning panel in BOE classification flow
- P2.2: Confidence summary before worksheet creation
- P2.3: Company-level customs KPI dashboard
- P2.4: SADC rate coverage expansion
- P2.5: Classification audit export
- P2.6: Vehicle year-of-manufacture input
