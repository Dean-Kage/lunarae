-- ═══════════════════════════════════════════════════════════════════════════
--  Migration 004 — Classification Review Tenant Isolation
--  Sprint 3.1 · 2026-08-24
--
--  Adds company_id to classification_reviews so that each review record is
--  scoped to a specific tenant. Queries in reviewStore.js filter by company_id
--  from req.user — never from the request body.
--
--  Idempotent — safe to run multiple times.
--  Uses conditional PREPARE/EXECUTE pattern (MySQL 5.7+ compatible).
--  Does NOT drop any rows or existing data.
-- ═══════════════════════════════════════════════════════════════════════════

USE lunarae_db;

SET @tbl = 'classification_reviews';
SET @db  = DATABASE();

-- ── 1. Add company_id column ──────────────────────────────────────────────────
SET @exists = (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = @db AND table_name = @tbl AND column_name = 'company_id');
SET @sql = IF(@exists = 0,
  'ALTER TABLE classification_reviews ADD COLUMN company_id INT NULL AFTER id',
  'SELECT 1 /* company_id already exists */');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 2. Add index on company_id (speeds up tenant-filtered queries) ────────────
SET @idx_exists = (SELECT COUNT(*) FROM information_schema.statistics
                   WHERE table_schema = @db AND table_name = @tbl AND index_name = 'idx_cr_company');
SET @sql = IF(@idx_exists = 0,
  'ALTER TABLE classification_reviews ADD INDEX idx_cr_company (company_id)',
  'SELECT 1 /* idx_cr_company already exists */');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 3. Backfill: classification_reviews has no direct foreign key to invoices
--     or users, so existing rows cannot be reliably assigned to a company.
--     They are left with company_id = NULL. The application treats NULL rows
--     as legacy/orphaned data; new rows always have company_id set.
--     This SELECT shows how many orphaned rows exist after the migration:
SELECT
  COUNT(*)  AS total_reviews,
  SUM(CASE WHEN company_id IS NULL THEN 1 ELSE 0 END) AS orphaned_no_company,
  SUM(CASE WHEN company_id IS NOT NULL THEN 1 ELSE 0 END) AS tenant_scoped
FROM classification_reviews;

-- ── 4. Optional FK (uncomment if a `companies` table exists in this schema):
-- ALTER TABLE classification_reviews
--   ADD CONSTRAINT fk_cr_company
--   FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL;

SELECT 'Migration 004 complete — company_id column and index added to classification_reviews' AS status;
