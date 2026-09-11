# Sprint 4 Implementation Plan

**Date:** 2026-08-24  
**Status:** Audit complete — implementation pending

## 1. Existing functionality

- `server/processing/hybridClassifier.js` is the primary classification boundary. It uses the decision engine, invokes `aiClassifier.js` below the 90% public-confidence threshold, and preserves static fallback/caching.
- `server/customs/aiClassifier.js` calls OpenRouter server-side, validates selected HS codes against the corpus, returns concise `reasoning`, alternatives, missing information and classification basis, and degrades safely when an API key or the provider is unavailable.
- `server/customs/review/` provides classification review persistence and routes. Sprint 3.1 added authentication and company-scoped access for new records.
- `server/routes/worksheets.js`, `src/pages/Worksheet.jsx`, and `server/export/excelExporter.js` implement worksheet creation and a five-sheet Excel export.
- `src/components/review/ReviewCenter.jsx` and `ClassificationReviewModal.jsx` provide existing reviewer-facing interfaces.
- Customs calculation is orchestrated by `customsDecisionEngine.js` and uses the primary corpus/engines for tariff, licence, CBCA, and surtax. `processingRoutes.js` produces invoice line-item results.
- Existing benchmark material includes static accuracy reports and `server/customs/testing/aiClassifier.test.js`.

## 2. Already complete

- Internal confidence values use `[0,1]`; public API/cache confidence uses `[0,100]`.
- The previous static/AI threshold and review-tier scale mismatches were remediated in Sprint 3.1.
- AI failures do not fail classification requests and do not expose API secrets.
- Review endpoints require authenticated users and derive company identity from the server-side identity.
- `classification_reviews.company_id` has an idempotent migration (`004_classification_review_tenant_isolation.sql`).
- Invoice-to-worksheet creation, approved-HS propagation, and RBZ rate metadata support are present.

## 3. Sprint 4 gaps to close

1. Normalize the complete explanation/evidence contract at the hybrid boundary so its concise rationale, factors, alternatives, static candidates, AI provenance, and regulatory impact are consistently available to review and worksheet consumers without breaking current fields.
2. Extend review persistence/actions to retain original recommendation, approved/rejected outcome, reviewer reason, and immutable audit events; ensure all reviewer identity is server-derived and tenant-scoped.
3. Add a controlled human-feedback dataset. It records approved decisions as evaluation/training signals only; it must not silently retrain or override production classification.
4. Upgrade Review Center and per-item review UX to show recommendation, rationale, alternatives, financial/regulatory effects, review status, and change/reject reason requirements.
5. Trace calculation/export paths, correct only verified omissions (including the documented 14.5% VAT fallback and Excel excise/audit-field visibility), and document unsupported SADC scenarios rather than inventing rates.
6. Ensure worksheet and Excel output preserve AI vs approved HS, review metadata, explanation, financial fields, and RBZ metadata.
7. Replace the limited benchmark reporting with reproducible static/AI/hybrid metrics. Live AI results remain blocked when `OPENROUTER_API_KEY` is absent.
8. Add clearly labelled cargo-category cases for hides, vehicles, industrial equipment, electrical goods, and general commercial goods. Cases without authoritative ground truth are `UNVERIFIED`.

## 4. Expected files to change

| Area | Expected files |
|---|---|
| Classification result contract | `server/customs/aiClassifier.js`, `server/processing/hybridClassifier.js`, `server/processing/processingRoutes.js` |
| Review workflow and feedback | `server/customs/review/reviewRoutes.js`, `reviewStore.js`, `reviewWorkflow.js`, new migration(s) |
| Review UX | `src/components/review/ReviewCenter.jsx`, `ClassificationReviewModal.jsx` |
| Worksheets and export | `server/routes/worksheets.js`, `server/export/excelExporter.js`, `src/pages/Worksheet.jsx` only if data display needs it |
| Benchmarks/tests | `server/customs/testing/aiClassifier.test.js` and new Sprint 4 test fixture/report files |
| Documentation | Sprint 4 plan, benchmark, verification, and completion reports |

## 5. Database changes required

- Add a company-scoped, append-only classification feedback/audit table containing: company, sanitized invoice description, original AI HS, approved HS, original confidence, reviewer ID, reviewer reason, outcome, and timestamps.
- Add only missing review columns necessary for original/recommended/approved values and audit linkage after confirming current schema. Migrations must be idempotent and non-destructive.
- Do not backfill tenant ownership where it cannot be established safely.

## 6. Tests required

- Node syntax checks for every changed server-side JavaScript file.
- Existing decision-engine and AI classifier test suites.
- Unit tests for result normalization, confidence scale, static fallback, review approval/change/rejection, and feedback persistence.
- Tenant-isolation tests for read and write review/worksheet/export paths.
- Calculation regression checks for CIF, duty, excise, surtax, VAT fallback, CBCA, licence flags, SADC handling, and RBZ metadata.
- Worksheet-to-Excel tests for review/audit data.
- Static benchmark and cargo-category cases; live AI metrics only if the environment has `OPENROUTER_API_KEY`.
- Frontend production build.

## 7. Risks and controls

| Risk | Control |
|---|---|
| AI provider overload/unavailability (including HTTP 529) | Preserve bounded timeout and safe static fallback; benchmark reports `BLOCKED`/fallback rather than invented AI results. |
| Confidence-scale regression | Normalize only at public boundaries and test `[0,1]` internal vs `[0,100]` public values. |
| Cross-company data exposure | Company ID always comes from authenticated server identity; queries and mutations remain tenant-filtered. |
| Incorrect regulatory calculation | Trace current rules and change only verified defects; mark unsupported rules explicitly. |
| Polluting the classifier with human decisions | Persist feedback as controlled data only; no automatic production-learning behaviour. |
| API compatibility break | Preserve existing properties and make all new response fields additive. |

## 8. Explicitly out of scope / must not be rebuilt

- The 6,731-record primary customs corpus and the primary decision engine.
- The retired 68-record legacy engine or its classification logic.
- Payment, authentication, JWT, and password-reset architecture.
- Existing worksheet creation/export capability; Sprint 4 extends it only where audit information is missing.
- A new UI framework or wholesale application redesign.
- Automatic classifier retraining or automatic adoption of reviewer decisions.

## 9. Execution sequence

1. Classification explanation/evidence normalization.
2. Review data, server actions, audit history, and learning-signal migration.
3. Review Center and modal improvements.
4. Calculation, worksheet, and Excel integration audit/fixes.
5. Benchmark and cargo-category validation.
6. Security regression testing, build, and final Sprint 4 documentation.
