# Lunarae database migrations

Ordered, idempotent, ledger-tracked migrations. **Nothing here has been run against production.**

## Why this exists
The production export of 2026-11-21 (MariaDB 10.11, 38 tables) showed that several manual migrations were never applied:

| Missing in production | Effect | Fixed by |
|---|---|---|
| `subscription_plans`, `usage_tracking` tables | Plan lookups failed. The Free-plan 5-BOE limit was not enforced (the middleware failed open) | 0004, plus the middleware fix |
| `classification_reviews.company_id` | Company-scoped review queries failed ("unknown column") | 0001 |
| `payments.paynow_reference/poll_url`, `invoices.plan_id/billing_cycle` | Paynow/invoice code had to fall back | 0001 |
| `subscriptions.plan_id/starts_at/expires_at/payment_reference` | Subscription expiry could not be tracked | 0004 |
| `payment_events`, `tariff_codes`, `customs_rules`, `si_library` | Features relying on them failed or fell back | 0003, 0004 |

| Id | Migration | Creates (only if missing) |
|---|---|---|
| 0001 | core_column_reconcile | Columns and indexes from manual 001/003/004/007 |
| 0002 | review_events_feedback | `classification_review_events`, `classification_feedback` (already present in production, so nothing to do there) |
| 0003 | customs_engine_tables | `tariff_codes`, `customs_rules`, `si_library` |
| 0004 | subscriptions_usage | `subscription_plans`, `usage_tracking`, `payment_events`, plus `subscriptions` columns |
| 0005 | tenant_scope_columns | Nullable `company_id` on supplier profiles, corrections and uploads (prepares per-company analytics) |
| 0006 | whatsapp_logistics | 16 WhatsApp, shipment, notification and integration tables (all company-scoped) |
| 0007 | site_content | `site_content`: admin-managed public website content (SuperAdmin → Public Site) |
| 0012 | hs_precedents | `hs_precedent_batches`, `hs_precedents`: past-declaration description → HS code pairs for the learning engine (SuperAdmin → Learning Engine). Stores description, code and origin only |
| 0013 | welcome_outreach | `welcome_outreach`: one row per user — welcome email sent/failed, WhatsApp greeting marked as sent (sent by hand), and the welcome gift (a `subscriptions` row with `payment_reference = WELCOME_GIFT`, 30 days of Starter) |
| 0014 | email_campaigns | `campaign_sends` (one row per campaign + person, so nobody gets an announcement twice) and `email_optouts` (people who pressed Unsubscribe; announcements only — welcome, reset and invite emails unaffected) |
| 0015 | terms_acceptance | `terms_acceptances`: who agreed to which version of the Terms and Conditions, when and from where (IP, browser). Until applied, nobody is blocked from signing in |
| 0016 | supplier_web_profiles | `supplier_web_profiles`: results of “Look up online” for a supplier (per company; each fact with its source page; suggested → confirmed/rejected by the user) |
| 0017 | platform_settings | `platform_settings` + `platform_settings_history`: Admin → System Settings (announcement banner, sign-ups on/off, supplier lookup on/off + daily limit); every change kept with who/when. No secrets. |
| 0018 | duty_tracker | `duty_assessments`, `duty_assessment_reminders`, `duty_tracker_prefs`: duty payment tracker for ZIMRA Public Notice 72 of 2026 (pay within 7 days of assessment); reminder emails opt-in per company, each stage once |

## Commands (run from the app root)
```bash
node server/migrations/runner.js status     # read-only
node server/migrations/runner.js plan       # read-only: checks the live schema, prints what would change
# Write (only after a backup, in a maintenance window):
MIGRATE_CONFIRM_DB=<database name> node server/migrations/runner.js up --apply --backup /path/to/backup.sql
MIGRATE_CONFIRM_DB=<database name> node server/migrations/runner.js down 0005 --apply --backup /path/to/backup.sql
```
Writes are refused unless all three gates hold: `--apply` is given, `--backup` points to an existing non-empty file, and `MIGRATE_CONFIRM_DB` matches the connected database name.

## Safety properties (covered by `tests/security/migrations.test.js`, run against the production schema shape)
- Every step checks `information_schema` first, so a re-run does nothing. This also makes adopting an existing database safe.
- The ledger (`schema_migrations`) stores a checksum per migration. Editing an applied migration file blocks further runs.
- `down` reverts **only the objects that migration created**. Pre-existing tables are never dropped. Only the latest migration can be reverted.
- No statement touches `tariff_versions`/`tariff_rules` rates, and there is no `DROP`/`DELETE`/`TRUNCATE` during `up`.

## Deliberately excluded (need a human decision)
1. **`schema/migrations/006_fix_vat_rate.sql` must not be run.** It rewrites `tariff_versions` rows with `status='historical'` to 15.5%, falsifying past rates. If current tariff rows need 15.5%, create a new *current* version with an effective date, leaving history intact.
2. **ENUM widening from 001** (`companies.subscription_plan`, `payments.payment_method` adding `'paynow'`) needs the live column definition. Check it with `SHOW COLUMNS FROM payments LIKE 'payment_method'` before running the `MODIFY`.
3. **Plan seeding:** `subscription_plans` is created empty. The live prices are in `server/config/plans.js` (Free 0, Starter 49.99, Professional 149, Enterprise 499). Seed the table from that file only if the DB-driven plan path is enabled.
4. **Backfilling `company_id`** (0005) on existing learning rows.

## Production procedure
1. Take a full backup from cPanel (phpMyAdmin → Export → SQL) and download it.
2. Run `plan` and save its output with the release notes.
3. Run `up` in a quiet period, then `status`.
4. Restart the Node app and run the health checks in the release notes.
5. Rollback: run `down` for each applied id in reverse order, or restore the backup.
