-- ═══════════════════════════════════════════════════════════════════════════
--  Migration 003 — Sprint 3 Customs Intelligence AI Consolidation
--  Sprint 3 · 2026-08-24
--
--  Idempotent — safe to run multiple times.
--  Uses conditional PREPARE/EXECUTE pattern (MySQL 5.7+ compatible).
-- ═══════════════════════════════════════════════════════════════════════════

USE lunarae_db;

-- ── 3.0.1: classification_reviews — reasons column ────────────────────────────
SET @tbl = 'classification_reviews';
SET @db  = DATABASE();

SET @exists = (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = @db AND table_name = @tbl AND column_name = 'reasons');
SET @sql = IF(@exists = 0,
  'ALTER TABLE classification_reviews ADD COLUMN reasons TEXT NULL AFTER notes',
  'SELECT 1 /* reasons already exists */');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 3.0.1: classification_reviews — ai_hs_code column ────────────────────────
SET @exists = (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = @db AND table_name = @tbl AND column_name = 'ai_hs_code');
SET @sql = IF(@exists = 0,
  'ALTER TABLE classification_reviews ADD COLUMN ai_hs_code VARCHAR(20) NULL AFTER reasons',
  'SELECT 1 /* ai_hs_code already exists */');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 3.0.1: classification_reviews — reviewed_at column ───────────────────────
SET @exists = (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = @db AND table_name = @tbl AND column_name = 'reviewed_at');
SET @sql = IF(@exists = 0,
  'ALTER TABLE classification_reviews ADD COLUMN reviewed_at TIMESTAMP NULL AFTER reviewed_by',
  'SELECT 1 /* reviewed_at already exists */');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 3.3 (Step 12): worksheets — exchange_rate_source column ──────────────────
SET @tbl = 'worksheets';

SET @exists = (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = @db AND table_name = @tbl AND column_name = 'exchange_rate_source');
SET @sql = IF(@exists = 0,
  "ALTER TABLE worksheets ADD COLUMN exchange_rate_source VARCHAR(50) NULL DEFAULT 'manual' AFTER exchange_rate",
  'SELECT 1 /* exchange_rate_source already exists */');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── 3.3 (Step 12): worksheets — exchange_rate_date column ────────────────────
SET @exists = (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = @db AND table_name = @tbl AND column_name = 'exchange_rate_date');
SET @sql = IF(@exists = 0,
  'ALTER TABLE worksheets ADD COLUMN exchange_rate_date DATE NULL AFTER exchange_rate_source',
  'SELECT 1 /* exchange_rate_date already exists */');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ── Verify ────────────────────────────────────────────────────────────────────
SELECT 'Migration 003 complete — Sprint 3 columns applied' AS status;
