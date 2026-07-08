-- Phase 7 Intelligence Schema v2
-- No FK constraints — application-level enforcement only.
-- Bulk-import-friendly for government tariff books and SI PDFs.

-- Phase 7A: AI Learning / Classification Memory
CREATE TABLE IF NOT EXISTS learned_classifications (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  description_pattern VARCHAR(500),
  hs_code VARCHAR(20),
  confidence DECIMAL(5,2),
  approval_count INT DEFAULT 1,
  rejection_count INT DEFAULT 0,
  approved_by VARCHAR(255),
  notes TEXT,
  status VARCHAR(50) DEFAULT 'active',
  last_used_at TIMESTAMP NULL DEFAULT NULL,
  times_applied INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_lc_status (status),
  INDEX idx_lc_hs (hs_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Phase 7B: Statutory Instruments
CREATE TABLE IF NOT EXISTS statutory_instruments (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  si_number VARCHAR(100),
  title VARCHAR(500),
  effective_date DATE,
  expiry_date DATE NULL,
  publication_date DATE NULL,
  gazette_number VARCHAR(100),
  version INT DEFAULT 1,
  supersedes_si BIGINT DEFAULT NULL,
  superseded_by BIGINT DEFAULT NULL,
  status VARCHAR(50) DEFAULT 'draft',
  source_document TEXT,
  summary LONGTEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_si_status (status),
  INDEX idx_si_supersedes (supersedes_si),
  INDEX idx_si_supersededby (superseded_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS si_hs_changes (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  si_id BIGINT NOT NULL,
  hs_code VARCHAR(20),
  old_duty DECIMAL(10,4),
  new_duty DECIMAL(10,4),
  cbca_required TINYINT(1) DEFAULT 0,
  licence_required TINYINT(1) DEFAULT 0,
  notes TEXT,
  INDEX idx_sihsc_si (si_id),
  INDEX idx_sihsc_hs (hs_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Phase 7C: Tariff Rules
CREATE TABLE IF NOT EXISTS tariff_rules (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  hs_code VARCHAR(20) NOT NULL,
  description TEXT,
  duty_rate DECIMAL(10,4) DEFAULT 0,
  vat_rate DECIMAL(10,4) DEFAULT 15,
  surtax_rate DECIMAL(10,4) DEFAULT 0,
  cbca_required TINYINT(1) DEFAULT 0,
  licence_required TINYINT(1) DEFAULT 0,
  status VARCHAR(50) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY idx_tr_hs (hs_code),
  INDEX idx_tr_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Phase 7C: Versioned Tariff History (never overwritten)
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
  INDEX idx_tv_status (status),
  INDEX idx_tv_effective (effective_from, effective_to)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Phase 7D: Licence Rules
CREATE TABLE IF NOT EXISTS licence_rules (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  hs_code VARCHAR(20),
  licence_name VARCHAR(255),
  issuing_authority VARCHAR(255),
  required TINYINT(1) DEFAULT 1,
  notes TEXT,
  status VARCHAR(50) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_lr_hs (hs_code),
  INDEX idx_lr_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Phase 7E: CBCA Rules
CREATE TABLE IF NOT EXISTS cbca_rules (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  hs_code VARCHAR(20),
  description TEXT,
  cbca_required TINYINT(1) DEFAULT 1,
  effective_date DATE,
  status VARCHAR(50) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_cr_hs (hs_code),
  INDEX idx_cr_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Phase 7F: Knowledge Base
CREATE TABLE IF NOT EXISTS knowledge_documents (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(500),
  document_type VARCHAR(100),
  file_path TEXT,
  uploaded_by VARCHAR(255),
  file_size INT DEFAULT 0,
  chunk_count INT DEFAULT 0,
  version_number INT DEFAULT 1,
  parent_document_id BIGINT DEFAULT NULL,
  is_current TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_kd_type (document_type),
  INDEX idx_kd_parent (parent_document_id),
  INDEX idx_kd_current (is_current)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  document_id BIGINT NOT NULL,
  chunk_text LONGTEXT,
  chunk_type VARCHAR(100),
  chunk_index INT DEFAULT 0,
  FULLTEXT KEY ft_chunk_text (chunk_text),
  INDEX idx_kc_doc (document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Phase 7 Timeline: Every intelligence event logged here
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
