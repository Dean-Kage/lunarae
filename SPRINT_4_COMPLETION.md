# Sprint 4 Completion Report

**Status:** PARTIALLY VERIFIED — deployment prerequisites remain

## Delivered

- Additive explanation/evidence fields at the hybrid classification boundary.
- Correct public confidence normalization for static and AI-fallback outcomes.
- No automatic classifier changes from human approvals; approvals/rejections are stored as controlled feedback and append-only audit events.
- Server-enforced reviewer reasons for changed HS codes and rejections, using authenticated identity only.
- Review UI messaging and validation aligned to controlled feedback.
- 14.5% VAT fallback and Excel visibility for excise, AI/approved HS, review status, reviewer, and rationale.
- Sprint 4 cargo fixtures and benchmark/verification documentation.

## Database migration

Apply, in order:

```powershell
mysql -u root -p lunarae_db < server/schema/migrations/003_sprint3.sql
mysql -u root -p lunarae_db < server/schema/migrations/004_classification_review_tenant_isolation.sql
mysql -u root -p lunarae_db < server/schema/migrations/005_sprint4_review_feedback.sql
```

## Known limitations

- Live AI benchmark is blocked without `OPENROUTER_API_KEY`.
- The local database lacks migration 004, so review persistence could not be integration-tested.
- Five cargo cases are intentionally `UNVERIFIED`; they need authoritative HS labels.
- SADC preferential treatment remains dependent on verified primary-engine support; no rate was invented.
- Frontend build completion could not be observed within the execution window.

## Deployment steps

1. Back up the production database and apply migrations 003–005.
2. Set `OPENROUTER_API_KEY` in the server environment only.
3. Run the syntax checks, `npm run build`, and both classification test scripts.
4. Exercise approve, HS-change, rejection, worksheet creation, and export with two companies.
5. Monitor provider failures; HTTP 529 is provider-side and should result in safe static fallback, not a user-facing crash.

## Recommended next sprint

Use a curated, versioned Zimbabwe tariff ground-truth dataset to address the measured static accuracy regression and validate AI/hybrid quality before raising auto-approval thresholds.
