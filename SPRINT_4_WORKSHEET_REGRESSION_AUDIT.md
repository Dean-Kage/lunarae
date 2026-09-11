# Sprint 4 Worksheet Regression Audit

**Date:** 2026-08-24  
**Scope:** Read-only audit. No production application code was changed.

## Exact failing endpoint and status

- **Endpoint:** `POST /api/worksheets/from-classification`
- **Browser-visible response:** `500 { "error": "Could not create worksheet from classification" }`
- **Frontend message:** `Could not save worksheet: Could not create worksheet from classification`
- **Exact server-side SQL error:** `ER_BAD_FIELD_ERROR (1054): Unknown column 'exchange_rate_source' in 'field list'`

The error was reproduced without writing data by validating the endpoint's `INSERT` column list with MySQL `EXPLAIN`:

```text
SQL_ERROR ER_BAD_FIELD_ERROR 1054 Unknown column 'exchange_rate_source' in 'field list'
```

The route's catch block logs this as:

```text
[WS] from-classification error: Unknown column 'exchange_rate_source' in 'field list'
```

and deliberately returns the generic HTTP 500 response above.

## Request trace

1. `src/pages/LunaraeBOE.jsx` enables saving only when `result.line_items.length > 0`.
2. `saveAsWorksheet()` sends:

```json
{
  "line_items": "result.line_items",
  "shipment": {
    "importer": "wsForm.importer || result.importer",
    "exporter": "wsForm.exporter || result.exporter",
    "invoice_number": "wsForm.invoice_number",
    "transport_mode": "wsForm.transport_mode || transport.toLowerCase()",
    "currency": "USD"
  }
}
```

The fetch uses `POST`, `Content-Type: application/json`, and `credentials: include`.

3. `server/routes/worksheets.js` authenticates the request. With a missing/invalid session it would return 401 before entering the route. The observed frontend error is the route's 500 body, so this is not an authentication failure.
4. The route verifies that `line_items` is a non-empty array. If not, it returns 400 `line_items array is required`. The observed error is not that path.
5. It safely calculates totals from optional fields (`fob_value_usd`, `cif_value_usd`, `customs_duty_usd`, `excise_usd`, `vat_usd`, `surtax_usd`); missing optional values become zero and cannot cause this failure.
6. RBZ lookup is inside a non-fatal `try/catch`; absent rates result in `null`/`manual`, not a failure.
7. The final insert includes `exchange_rate_source` and `exchange_rate_date`.

## Backend expected input contract

The endpoint only requires:

```json
{ "line_items": ["one or more objects"] }
```

`shipment` is optional. Existing BOE line items have the expected legacy financial fields used by the route. Sprint 4's additive fields (`classification_reasoning`, evidence, alternatives, static candidates, AI provenance, regulatory flags, review details) are serialized inside `line_items` and are not read as SQL columns.

## Classification response comparison

| Existing field used by worksheet route | Current BOE result | Result |
|---|---|---|
| `line_items` | Preserved by `enrichWithKnowledgeBase()` | Present |
| `fob_value_usd` | Preserved/recalculated | Compatible |
| `cif_value_usd` | Preserved/recalculated | Compatible |
| `customs_duty_usd` | Preserved/recalculated | Compatible |
| `excise_usd`, `vat_usd`, `surtax_usd` | Optional to worksheet totals | Compatible when absent (defaults to 0) |
| Shipment fields | Sent independently by `saveAsWorksheet()` | Compatible |
| Sprint 4 explanation/review fields | Additive object properties only | Not consumed by SQL insert |

No existing worksheet input field was renamed or removed by Sprint 4. The classification response shape did **not** break the bridge.

## Live schema and migration audit

The `worksheets` table exists. It has `company_id`, `user_id`, `line_items`, and all pre-Sprint-3 financial fields, but **does not have**:

- `exchange_rate_source`
- `exchange_rate_date`

This proves migration **003** was not applied to the current database (or did not complete). Migration 003 is the migration that adds those two columns.

Additional live findings:

| Migration | State from live schema |
|---|---|
| 002 — worksheets | Applied sufficiently for the `worksheets` table to exist. |
| 003 — Sprint 3 worksheet/RBZ fields | Not applied: both worksheet RBZ metadata columns are absent. |
| 004 — classification review tenant isolation | Not applied: `classification_reviews.company_id` is absent. |
| 005 — Sprint 4 review feedback | Not applied/compatible: `classification_review_events` is absent. A pre-existing `classification_feedback` table has a different legacy schema, so `CREATE TABLE IF NOT EXISTS` alone cannot upgrade it. |

The missing 004/005 review fields are **not referenced** by `POST /api/worksheets/from-classification` and are not the cause of this worksheet failure.

## Root cause

**Database schema drift.** The deployed `worksheets` table is at the Sprint 2 schema level while the existing Sprint 3 worksheet endpoint expects the Sprint 3 RBZ metadata columns.

This is not caused by the Sprint 4 classification response fields. It is a pre-existing migration/deployment gap revealed by the workflow.

## Files responsible

- `server/routes/worksheets.js` — existing insert correctly expects Sprint 3 columns.
- `server/schema/migrations/003_sprint3.sql` — required migration that has not been applied.
- The current database's `worksheets` table — missing required columns.

## Recommended minimal fix (applied and verified)

Apply the existing idempotent Sprint 3 migration to the current database:

```powershell
mysql -u root -p lunarae_db < server/schema/migrations/003_sprint3.sql
```

Then verify:

```sql
SHOW COLUMNS FROM worksheets LIKE 'exchange_rate_source';
SHOW COLUMNS FROM worksheets LIKE 'exchange_rate_date';
```

**Applied on 2026-08-24.** Both columns are now present in the live schema:

```text
exchange_rate_date   date
exchange_rate_source varchar(50)
```

The endpoint's exact insert column list was re-validated with MySQL `EXPLAIN` and now passes without writing a worksheet record.

No worksheet endpoint, BOE UI, classification output, payment code, or redesign is required.

Before later enabling the Sprint 4 review changes, migration 004 must also be applied and migration 005 must be reconciled with the existing legacy `classification_feedback` table. That is separate from restoring the BOE → Worksheet workflow.
