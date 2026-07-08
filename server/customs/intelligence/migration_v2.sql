-- Phase 7.5 Migration — Safe to re-run (per-statement error handling in server/index.js)
-- Duplicate-column errors (errno 1060) are silently skipped by runSchema().

-- ─────────────────────────────────────────────────────────────────────────────
-- statutory_instruments enhancements
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE statutory_instruments ADD COLUMN version INT DEFAULT 1;
ALTER TABLE statutory_instruments ADD COLUMN supersedes_si BIGINT DEFAULT NULL;
ALTER TABLE statutory_instruments ADD COLUMN superseded_by BIGINT DEFAULT NULL;
ALTER TABLE statutory_instruments ADD COLUMN publication_date DATE DEFAULT NULL;
ALTER TABLE statutory_instruments ADD COLUMN gazette_number VARCHAR(100) DEFAULT NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- learned_classifications tracking columns
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE learned_classifications ADD COLUMN last_used_at TIMESTAMP NULL DEFAULT NULL;
ALTER TABLE learned_classifications ADD COLUMN times_applied INT DEFAULT 0;
ALTER TABLE learned_classifications ADD COLUMN rejection_count INT DEFAULT 0;

-- ─────────────────────────────────────────────────────────────────────────────
-- knowledge_documents versioning columns
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE knowledge_documents ADD COLUMN version_number INT DEFAULT 1;
ALTER TABLE knowledge_documents ADD COLUMN parent_document_id BIGINT DEFAULT NULL;
ALTER TABLE knowledge_documents ADD COLUMN is_current TINYINT(1) DEFAULT 1;

-- ─────────────────────────────────────────────────────────────────────────────
-- New tables (CREATE TABLE IF NOT EXISTS — safe to re-run)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tariff_versions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tariff_rule_id BIGINT NOT NULL,
  version_number INT NOT NULL DEFAULT 1,
  effective_from DATE,
  effective_to DATE NULL,
  duty_rate DECIMAL(10,4) DEFAULT 0,
  vat_rate DECIMAL(10,4) DEFAULT 15,
  surtax_rate DECIMAL(10,4) DEFAULT 0,
  cbca_required TINYINT(1) DEFAULT 0,
  licence_required TINYINT(1) DEFAULT 0,
  status VARCHAR(50) DEFAULT 'active',
  approved_by VARCHAR(255),
  change_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_tv_rule (tariff_rule_id),
  INDEX idx_tv_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS knowledge_timeline (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  category VARCHAR(100) NOT NULL,
  event_type VARCHAR(100) NOT NULL,
  event_title VARCHAR(500),
  event_detail LONGTEXT,
  entity_type VARCHAR(100),
  entity_id BIGINT,
  actor VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_kt_category (category),
  INDEX idx_kt_created (created_at),
  INDEX idx_kt_entity (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
