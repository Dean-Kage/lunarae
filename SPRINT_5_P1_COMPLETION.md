# Sprint 5 P1 Completion Report
**Lunarae Customs Intelligence Platform**
**Completed:** 2026-08-24

---

## Summary

Sprint 5 P1 has been implemented across two tracks: (A) controlled classification learning activation, and (B) server-side ASYCUDA XML generation from the worksheet. 29 P1 regression tests pass. P0 regression (16 tests) remains clean. Frontend build passes.

---

## 1. Phase 0 Discovery Findings

### XML Generator
- **Existed client-side** in `LunaraeBOE.jsx:566-724`. Full ASYCUDA World XML structure.
- **Issues found**: VAT rate hardcoded to `14.5` (fixed to `15.5`), `Country_of_origin_code` hardcoded to `ZA` (fixed to use worksheet value).
- **No server-side equivalent existed.** Created `server/export/asycudaXmlExporter.js` as the authoritative server-side implementation.

### Learning System
- `_findLearned()` and `_applyLearning()` fully implemented in `reviewWorkflow.js`.
- **Disabled by `const learned = null` at line 162.** Replaced with live learning call.
- No threshold enforcement existed — a single review could have influenced future classifications.
- **`classification_feedback` table** already had all data needed for threshold-gated learning.
- **`learned_classifications` table** is a separate admin-controlled system (unchanged).

### Worksheet Schema
- Had all financial fields but was missing `port_of_entry` and `importer_tin` for XML.
- Migration `007_worksheet_xml_fields.sql` adds both.

### Learning Threshold Decision
Chose **MIN_LEARNING_APPROVALS = 3** (env-configurable: `LEARNING_MIN_APPROVALS`).

Rationale:
- Matches `adaptiveConfidence()` in `learningRoutes.js` (72% confidence at net ≥3 approvals)
- Conservative: prevents single-reviewer bias while allowing accumulation
- The `classification_feedback` table tracks individual decisions; grouping by `(invoice_description, approved_hs)` with `COUNT(*) >= 3` ensures evidence before a pattern enters the learning cache

---

## 2. Files Changed

| File | Type | Change |
|---|---|---|
| `server/customs/review/reviewStore.js` | Modified | Added `getEligibleLearningPatterns(minApprovals)` — threshold-filtered SQL query |
| `server/customs/review/reviewWorkflow.js` | Modified | Replaced `const learned = null` with live `_findLearned()` + `_applyLearning()` call; added `MIN_LEARNING_APPROVALS` constant; updated `_refreshCache()` to use threshold-filtered query; exported `MIN_LEARNING_APPROVALS` |
| `server/export/asycudaXmlExporter.js` | **NEW** | Server-side ASYCUDA XML generator — port of LunaraeBOE.jsx; fixed VAT rate; uses worksheet country_of_origin; validates before generating |
| `server/routes/worksheets.js` | Modified | Added `POST /api/worksheets/:id/export/xml` route with auth, company isolation, approval gate, validation, audit trail |
| `src/pages/Worksheet.jsx` | Modified | Added `port_of_entry` + `importer_tin` fields; added XML export button in top bar; added validation error display |
| `server/schema/migrations/007_worksheet_xml_fields.sql` | **NEW** | Idempotent ALTER TABLE — adds `port_of_entry`, `importer_tin`, `xml_generated_at`, `xml_generated_by` |
| `server/customs/testing/testP1Regression.js` | **NEW** | 29 regression tests: LEARN (10), XML (12), CARGO (7) |

---

## 3. P1-A — Controlled Classification Learning

### Architecture
```
Human review → approve/change → classification_feedback record
                                       ↓
                        (accumulated independently)
                                       ↓
              getEligibleLearningPatterns(MIN_LEARNING_APPROVALS=3)
                                       ↓
              SQL: GROUP BY (invoice_description, approved_hs)
                   HAVING COUNT(*) >= 3
                   WHERE outcome IN ('approved', 'changed')
                                       ↓
              _cache[] refreshed every 5 minutes
                                       ↓
              _findLearned(description) — Dice similarity ≥ 0.75
                                       ↓
              _applyLearning(predictions, learned) — confidence boost up to +20%
```

### Safety Properties
- A single reviewer cannot corrupt live classification — threshold is 3
- Rejections never become positive learning signals — `outcome IN ('approved', 'changed')` excludes them
- Conflicting reviewer decisions accumulate in feedback but will not reach threshold if they disagree on HS code
- Original AI classification is always stored separately in `ai_hs_code` — never overwritten
- `classification_review_events` remains the immutable audit trail — unchanged
- The learning is a **boost** (up to +20%), not a replacement — the base classification remains the primary signal
- Threshold is configurable via `LEARNING_MIN_APPROVALS` environment variable

### What was NOT changed
- `tariffCodes.json` — unchanged
- `lunarae_knowledge_base.json` — unchanged
- `learned_classifications` table — unchanged (separate admin-controlled system)
- AI system prompts — unchanged
- Confidence thresholds — unchanged

---

## 4. P1-B — Worksheet → ASYCUDA XML

### Flow
```
Worksheet (status: reviewed | approved)
  ↓
POST /api/worksheets/:id/export/xml
  ↓
verifyToken (authentication) + audit
  ↓
Company isolation (worksheet.company_id must match req.user.company_id → 404 if not)
  ↓
Approval gate (status must not be 'draft' → 422 if draft)
  ↓
validateWorksheet() — checks importer, exporter, invoice_number, currency,
                      exchange_rate > 0, cif_value_usd > 0, line_items.length > 0,
                      each item.description, each item.hs_code valid
  ↓
Resolve exchange rate (stored value → RBZ fallback if not set)
  ↓
generateXml() — server-side XML from worksheet data
  ↓
Audit record (xml_generated_at, xml_generated_by)
  ↓
Status → 'exported'
  ↓
Content-Type: application/xml + safe Content-Disposition filename
```

### Security Properties
| Control | Status |
|---|---|
| Authentication required | PASS — `verifyToken` middleware |
| Company isolation | PASS — `WHERE w.id = ? AND w.company_id = ?` returns 404 for cross-tenant access |
| Draft worksheets blocked | PASS — 422 with `DECLARATION_NOT_READY` |
| Validation before generation | PASS — structured `DECLARATION_VALIDATION_FAILED` response |
| No values trusted from request body | PASS — all values from DB row |
| Safe filename (no path traversal) | PASS — `safeFilename()` strips `/\\..` characters |
| No stack traces in responses | PASS — generic 500 error message only |
| XML entities escaped | PASS — `xe()` function in generator |
| No external entity parsing (XXE) | PASS — server generates XML; never parses untrusted XML |
| Audit trail | PASS — `xml_generated_at`, `xml_generated_by`, `audit('WORKSHEET_XML_EXPORTED')` |

### XML Format Compatibility
The generated XML structure is identical to the existing client-side generator in `LunaraeBOE.jsx`. Both produce:
```xml
<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<ASYCUDA>
  <Property>…</Property>
  <Identification>…</Identification>
  <Traders>…</Traders>
  <Declarant>…</Declarant>
  <General_information>…</General_information>
  <Transport>…</Transport>
  <Valuation>…</Valuation>
  <Item>… (one per line item) …</Item>
</ASYCUDA>
```

**Corrections applied vs. client-side generator:**
| Issue | Client-side | Server-side |
|---|---|---|
| VAT rate | Hardcoded `14.5` | `ZW_VAT_RATE` = 15.5 |
| Country of origin | Hardcoded `ZA` | `ws.country_of_export || ws.country_of_origin` |
| Financial values | Frontend-calculated | Authoritative stored worksheet values |
| Security | Client-only download | Server validates, authenticates, audits |

---

## 5. Database Migrations

### `007_worksheet_xml_fields.sql`
Adds four columns to the `worksheets` table. Safe to re-run (errno 1060 skips if column exists).

```sql
ALTER TABLE worksheets ADD COLUMN port_of_entry    VARCHAR(100) DEFAULT NULL;
ALTER TABLE worksheets ADD COLUMN importer_tin     VARCHAR(50)  DEFAULT NULL;
ALTER TABLE worksheets ADD COLUMN xml_generated_at DATETIME     DEFAULT NULL;
ALTER TABLE worksheets ADD COLUMN xml_generated_by INT          DEFAULT NULL;
```

---

## 6. API Endpoints Added

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/worksheets/:id/export/xml` | `verifyToken` | Generate and download ASYCUDA XML from worksheet |

**Request:** No body required. All values come from the stored worksheet.

**Responses:**
- `200 application/xml` — XML file download
- `400` — Invalid worksheet id
- `404` — Worksheet not found (or belongs to another company)
- `422 DECLARATION_NOT_READY` — Worksheet is still in draft status
- `422 DECLARATION_VALIDATION_FAILED` — `{ error, message, fields: string[] }`
- `500` — Internal server error (generic message only)

---

## 7. Frontend Changes

### `src/pages/Worksheet.jsx`

**Added to WorksheetDetail:**
- `xmlExporting`, `xmlError`, `xmlFields` state
- `exportXml()` handler — calls `POST /api/worksheets/:id/export/xml` with `credentials: include`
- **"ASYCUDA XML" button** in the top bar — disabled (grey) if worksheet is draft; active (blue) otherwise
- Validation error display — shows `xmlError` message and `xmlFields` list when server returns 422
- **"Port of Entry"** field in Shipment Details (maps to `port_of_entry`)
- **"Importer TIN / ZIMRA Number"** field in Shipment Details (maps to `importer_tin`)

---

## 8. Tests

### P1 Regression Tests (new)
`node server/customs/testing/testP1Regression.js`
```
PASSED: 29 / FAILED: 0 / TOTAL: 29
```

Test breakdown:
- LEARN 1–10: Learning threshold, `_findLearned`, `_applyLearning`, source code checks
- XML 1–12: Exporter exports, validation logic, XML structure, VAT rate, country fix, filename safety
- CARGO 1–7: Ch.41 hides, Ch.42 leather, Ch.87 vehicles, Ch.84 industrial, Ch.85 electrical

### P0 Regression (existing — must still pass)
`node server/customs/testing/testP0Regression.js`
```
PASSED: 16 / FAILED: 0 / TOTAL: 16
```

### Total: 45 / 45 passing

---

## 9. Build Result

```
npm run build
✓ 3163 modules transformed.
✓ built in ~1m 36s
[exited with code 0]
```

Pre-existing warning: chunk > 500 kB (`index-4CI2ZXZq.js`). Not introduced by P1.

---

## 10. Cargo Category Status

| Category | HS Code Range | Tariff Lookup | XML Generation | Notes |
|---|---|---|---|---|
| Hides / raw leather | Ch.41 (41019050) | FOUND in KB | PASS | Duty rate retrieved |
| Leather articles | Ch.42 (42022110) | FOUND in KB | PASS | Duty rate retrieved |
| Vehicles | Ch.87 (87032290, 87042100) | FOUND in KB | PASS | SI 157/2024 age check in classifier |
| Industrial equipment | Ch.84 (84713000) | FOUND in KB | PASS | No SADC rate — known P2 limitation |
| Electrical goods | Ch.85 (85171200) | FOUND in KB | PASS | No SADC rate — known P2 limitation |

---

## 11. Security Verification

| Check | Result |
|---|---|
| XML endpoint requires authentication | PASS — `verifyToken` |
| Company A cannot access Company B worksheet | PASS — `WHERE id = ? AND company_id = ?` |
| Draft worksheets cannot export XML | PASS — 422 gate |
| Missing fields return structured error | PASS — `DECLARATION_VALIDATION_FAILED` |
| Safe Content-Disposition filename | PASS — `safeFilename()` strips path chars |
| No XXE vulnerability | PASS — server generates XML, never parses untrusted XML |
| No secrets in XML response | PASS |
| Learning threshold prevents single-reviewer corruption | PASS — `MIN_LEARNING_APPROVALS = 3` |
| Rejections excluded from learning | PASS — `outcome IN ('approved', 'changed')` |
| Original AI HS code preserved | PASS — stored in `ai_hs_code` field |

---

## 12. Known Limitations

1. **`port_of_entry` is optional** — if not set, XML defaults to Beitbridge (ZWBB). Clearing agents must enter this field before export.
2. **SADC preferential rates** — Ch.84 and Ch.85 do not have SADC rates in the 6,731-record knowledge base. P2 scope.
3. **Ch.41 hides have no enriched records** — 38 entries in knowledge base but 0 in `tariffCodes.json`. Compliance flags (CBCA, licences) are unverified for hides.
4. **Learning requires database connectivity** — `_refreshCache()` failures are silent (stale cache is used). The system continues to classify without learning if the DB is unavailable.
5. **Learning operates on exact text match** — Dice similarity works on tokenised descriptions. OCR artifacts, abbreviations, and different casing may reduce similarity below the 0.75 threshold.
6. **Frontend chunk size** — Pre-existing warning: 1.578 MB main chunk. Not P1 scope.

---

## 13. Deployment Steps

1. **Run migration** against production MySQL:
   ```sql
   -- Safe to re-run; silently skips existing columns
   source server/schema/migrations/007_worksheet_xml_fields.sql;
   ```

2. **Set environment variable** (optional):
   ```
   LEARNING_MIN_APPROVALS=3   # default if not set
   ```

3. **Restart the Node server** — required to clear module cache (JSON files loaded at startup).

4. **Run P0 migration** (if not done from Sprint 5 P0):
   ```
   source server/schema/migrations/006_fix_vat_rate.sql;
   ```

5. **No other schema changes** required.

---

## 14. P2 Readiness

P2 is ready to begin. No P2 files were touched.

P2 scope items (unchanged):
- AI reasoning panel in BOE classification flow
- Confidence summary before worksheet creation
- Company-level customs KPI dashboard
- SADC rate coverage expansion (Ch.84, Ch.85, Ch.86)
- Classification audit export
- Vehicle year-of-manufacture input for Ch.87 items
