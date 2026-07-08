-- ═══════════════════════════════════════════════════════════════════════════
-- Lunarae Intelligence Platform — Master Installer v3.0.0
-- ═══════════════════════════════════════════════════════════════════════════
-- Safe to re-run at any time.
-- • CREATE TABLE IF NOT EXISTS  — tables are never dropped or overwritten
-- • ALTER TABLE at end          — silently skipped (errno 1060) when column
--                                 already exists, handled by runSqlFile()
-- • ON DUPLICATE KEY UPDATE     — idempotent version record
-- ═══════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTION 1  AI Classification Tables
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS learned_classifications (
  id                  BIGINT        AUTO_INCREMENT PRIMARY KEY,
  description_pattern VARCHAR(500)  NOT NULL,
  hs_code             VARCHAR(20),
  confidence          DECIMAL(5,2)  DEFAULT 55.00,
  approval_count      INT           DEFAULT 1,
  rejection_count     INT           DEFAULT 0,
  times_applied       INT           DEFAULT 0,
  last_used_at        TIMESTAMP     NULL DEFAULT NULL,
  created_by          VARCHAR(255)  DEFAULT NULL,
  approved_by         VARCHAR(255)  DEFAULT NULL,
  status              VARCHAR(50)   DEFAULT 'active',
  notes               TEXT,
  created_at          TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FULLTEXT KEY ft_lc_pattern  (description_pattern),
  INDEX idx_lc_hs             (hs_code),
  INDEX idx_lc_status         (status),
  INDEX idx_lc_confidence     (confidence)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS classification_feedback (
  id          BIGINT        AUTO_INCREMENT PRIMARY KEY,
  old_hs      VARCHAR(20),
  new_hs      VARCHAR(20),
  old_duty    DECIMAL(10,4),
  new_duty    DECIMAL(10,4),
  reason      TEXT,
  reviewer    VARCHAR(255),
  approved    TINYINT(1)    DEFAULT 0,
  review_date DATE,
  company_id  BIGINT,
  boe_id      BIGINT,
  line_item   VARCHAR(100),
  created_at  TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_cf_boe      (boe_id),
  INDEX idx_cf_company  (company_id),
  INDEX idx_cf_reviewer (reviewer),
  INDEX idx_cf_old_hs   (old_hs),
  INDEX idx_cf_new_hs   (new_hs)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS classification_training (
  id                     BIGINT        AUTO_INCREMENT PRIMARY KEY,
  description            TEXT          NOT NULL,
  normalized_description TEXT,
  correct_hs             VARCHAR(20),
  source                 VARCHAR(255),
  created_by             VARCHAR(255),
  weight                 DECIMAL(5,2)  DEFAULT 1.00,
  times_used             INT           DEFAULT 0,
  accuracy               DECIMAL(5,2)  DEFAULT 0.00,
  created_at             TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  FULLTEXT KEY ft_ct_desc  (description),
  INDEX idx_ct_hs          (correct_hs),
  INDEX idx_ct_source      (source)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS classification_patterns (
  id               BIGINT        AUTO_INCREMENT PRIMARY KEY,
  pattern_text     TEXT          NOT NULL,
  pattern_type     VARCHAR(50)   DEFAULT 'contains',
  hs_code          VARCHAR(20),
  priority         INT           DEFAULT 0,
  confidence_boost DECIMAL(5,2)  DEFAULT 0.00,
  active           TINYINT(1)    DEFAULT 1,
  notes            TEXT,
  created_at       TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_cp_hs       (hs_code),
  INDEX idx_cp_priority (priority),
  INDEX idx_cp_active   (active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTION 2  Statutory Instruments
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS statutory_instruments (
  id               BIGINT        AUTO_INCREMENT PRIMARY KEY,
  si_number        VARCHAR(100)  NOT NULL,
  title            VARCHAR(500),
  gazette_number   VARCHAR(100),
  publication_date DATE,
  effective_date   DATE,
  expiry_date      DATE          DEFAULT NULL,
  version          INT           DEFAULT 1,
  supersedes_si    BIGINT        DEFAULT NULL,
  superseded_by    BIGINT        DEFAULT NULL,
  status           VARCHAR(50)   DEFAULT 'draft',
  summary          LONGTEXT,
  source_document  TEXT,
  created_at       TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_si_status       (status),
  INDEX idx_si_supersedes   (supersedes_si),
  INDEX idx_si_supersededby (superseded_by),
  INDEX idx_si_effective    (effective_date),
  INDEX idx_si_number       (si_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS si_hs_changes (
  id               BIGINT        AUTO_INCREMENT PRIMARY KEY,
  si_id            BIGINT        NOT NULL,
  hs_code          VARCHAR(20),
  old_duty         DECIMAL(10,4),
  new_duty         DECIMAL(10,4),
  cbca_required    TINYINT(1)    DEFAULT 0,
  licence_required TINYINT(1)    DEFAULT 0,
  notes            TEXT,
  INDEX idx_sihsc_si (si_id),
  INDEX idx_sihsc_hs (hs_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTION 3  Tariff Engine
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS tariff_rules (
  id               BIGINT         AUTO_INCREMENT PRIMARY KEY,
  hs_code          VARCHAR(20)    NOT NULL,
  description      TEXT,
  duty_rate        DECIMAL(10,4)  DEFAULT 0,
  vat_rate         DECIMAL(10,4)  DEFAULT 15,
  surtax_rate      DECIMAL(10,4)  DEFAULT 0,
  rebate_rate      DECIMAL(10,4)  DEFAULT 0,
  excise_rate      DECIMAL(10,4)  DEFAULT 0,
  currency         VARCHAR(10)    DEFAULT 'USD',
  effective_from   DATE           DEFAULT NULL,
  effective_to     DATE           DEFAULT NULL,
  version_number   INT            DEFAULT 1,
  cbca_required    TINYINT(1)     DEFAULT 0,
  licence_required TINYINT(1)     DEFAULT 0,
  status           VARCHAR(50)    DEFAULT 'active',
  created_at       TIMESTAMP      DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_tr_hs        (hs_code),
  INDEX idx_tr_status        (status),
  INDEX idx_tr_effective     (effective_from, effective_to)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tariff_history (
  id             BIGINT        AUTO_INCREMENT PRIMARY KEY,
  tariff_rule_id BIGINT        NOT NULL,
  hs_code        VARCHAR(20),
  changed_by     VARCHAR(255),
  change_reason  TEXT,
  field_changed  VARCHAR(100),
  old_value      TEXT,
  new_value      TEXT,
  changed_at     TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_th_rule       (tariff_rule_id),
  INDEX idx_th_hs         (hs_code),
  INDEX idx_th_changed_at (changed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tariff_versions (
  id               BIGINT         AUTO_INCREMENT PRIMARY KEY,
  tariff_rule_id   BIGINT         NOT NULL,
  version_number   INT            NOT NULL DEFAULT 1,
  hs_code          VARCHAR(20),
  duty_rate        DECIMAL(10,4)  DEFAULT 0,
  vat_rate         DECIMAL(10,4)  DEFAULT 15,
  surtax_rate      DECIMAL(10,4)  DEFAULT 0,
  rebate_rate      DECIMAL(10,4)  DEFAULT 0,
  excise_rate      DECIMAL(10,4)  DEFAULT 0,
  cbca_required    TINYINT(1)     DEFAULT 0,
  licence_required TINYINT(1)     DEFAULT 0,
  effective_from   DATE,
  effective_to     DATE           DEFAULT NULL,
  status           VARCHAR(50)    DEFAULT 'active',
  approved_by      VARCHAR(255),
  change_reason    TEXT,
  created_at       TIMESTAMP      DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_tv_rule      (tariff_rule_id),
  INDEX idx_tv_status    (status),
  INDEX idx_tv_effective (effective_from, effective_to)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTION 4  Compliance Rules
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS licence_rules (
  id                BIGINT        AUTO_INCREMENT PRIMARY KEY,
  hs_code           VARCHAR(20),
  licence_name      VARCHAR(255),
  issuing_authority VARCHAR(255),
  requirements      TEXT,
  required          TINYINT(1)    DEFAULT 1,
  effective_from    DATE          DEFAULT NULL,
  effective_to      DATE          DEFAULT NULL,
  notes             TEXT,
  status            VARCHAR(50)   DEFAULT 'active',
  created_at        TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_lr_hs     (hs_code),
  INDEX idx_lr_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS cbca_rules (
  id             BIGINT        AUTO_INCREMENT PRIMARY KEY,
  hs_code        VARCHAR(20),
  description    TEXT,
  cbca_required  TINYINT(1)    DEFAULT 1,
  trigger_value  TEXT,
  effective_date DATE,
  status         VARCHAR(50)   DEFAULT 'active',
  created_at     TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_cr_hs     (hs_code),
  INDEX idx_cr_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTION 5  Knowledge Base
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id                 BIGINT        AUTO_INCREMENT PRIMARY KEY,
  title              VARCHAR(500),
  document_type      VARCHAR(100),
  document_hash      VARCHAR(64)   DEFAULT NULL,
  document_hash_algo VARCHAR(20)   DEFAULT 'sha256',
  file_path          TEXT,
  uploaded_by        VARCHAR(255),
  file_size          INT           DEFAULT 0,
  chunk_count        INT           DEFAULT 0,
  version_number     INT           DEFAULT 1,
  parent_document_id BIGINT        DEFAULT NULL,
  is_current         TINYINT(1)    DEFAULT 1,
  created_at         TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_kd_type    (document_type),
  INDEX idx_kd_parent  (parent_document_id),
  INDEX idx_kd_current (is_current),
  INDEX idx_kd_hash    (document_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id          BIGINT        AUTO_INCREMENT PRIMARY KEY,
  document_id BIGINT        NOT NULL,
  chunk_text  LONGTEXT,
  chunk_type  VARCHAR(100),
  chunk_index INT           DEFAULT 0,
  keywords    TEXT          DEFAULT NULL,
  source_page INT           DEFAULT NULL,
  FULLTEXT KEY ft_kc_text (chunk_text),
  INDEX idx_kc_doc (document_id),
  INDEX idx_kc_idx (chunk_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS knowledge_embeddings (
  id              BIGINT        AUTO_INCREMENT PRIMARY KEY,
  chunk_id        BIGINT        NOT NULL,
  embedding_model VARCHAR(100)  DEFAULT NULL,
  embedding       LONGTEXT      DEFAULT NULL,
  created_at      TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ke_chunk (chunk_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTION 6  Platform Metadata
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS knowledge_timeline (
  id           BIGINT        AUTO_INCREMENT PRIMARY KEY,
  category     VARCHAR(100)  NOT NULL,
  event_type   VARCHAR(100)  NOT NULL,
  event_title  VARCHAR(500),
  event_detail LONGTEXT,
  entity_type  VARCHAR(100),
  entity_id    BIGINT,
  actor        VARCHAR(255),
  created_at   TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_kt_category (category),
  INDEX idx_kt_created  (created_at),
  INDEX idx_kt_entity   (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS system_versions (
  id           BIGINT        AUTO_INCREMENT PRIMARY KEY,
  module       VARCHAR(100)  NOT NULL,
  version      VARCHAR(50)   NOT NULL,
  installed_at TIMESTAMP     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  notes        TEXT,
  UNIQUE KEY uk_sv_module (module)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTION 7  Backward-compatible ALTER TABLE
-- Each statement is silently skipped (errno 1060) when the column already
-- exists — handled by runSqlFile() in installer.js.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE learned_classifications ADD COLUMN created_by  VARCHAR(255) DEFAULT NULL;
ALTER TABLE learned_classifications ADD COLUMN approved_by VARCHAR(255) DEFAULT NULL;

ALTER TABLE tariff_rules ADD COLUMN rebate_rate    DECIMAL(10,4) DEFAULT 0;
ALTER TABLE tariff_rules ADD COLUMN excise_rate    DECIMAL(10,4) DEFAULT 0;
ALTER TABLE tariff_rules ADD COLUMN currency       VARCHAR(10)   DEFAULT 'USD';
ALTER TABLE tariff_rules ADD COLUMN effective_from DATE          DEFAULT NULL;
ALTER TABLE tariff_rules ADD COLUMN effective_to   DATE          DEFAULT NULL;
ALTER TABLE tariff_rules ADD COLUMN version_number INT           DEFAULT 1;

ALTER TABLE tariff_versions ADD COLUMN hs_code      VARCHAR(20)   DEFAULT NULL;
ALTER TABLE tariff_versions ADD COLUMN rebate_rate  DECIMAL(10,4) DEFAULT 0;
ALTER TABLE tariff_versions ADD COLUMN excise_rate  DECIMAL(10,4) DEFAULT 0;

ALTER TABLE knowledge_documents ADD COLUMN document_hash      VARCHAR(64) DEFAULT NULL;
ALTER TABLE knowledge_documents ADD COLUMN document_hash_algo VARCHAR(20) DEFAULT 'sha256';

ALTER TABLE knowledge_chunks ADD COLUMN keywords    TEXT DEFAULT NULL;
ALTER TABLE knowledge_chunks ADD COLUMN source_page INT  DEFAULT NULL;

ALTER TABLE licence_rules ADD COLUMN requirements  TEXT DEFAULT NULL;
ALTER TABLE licence_rules ADD COLUMN effective_from DATE DEFAULT NULL;
ALTER TABLE licence_rules ADD COLUMN effective_to   DATE DEFAULT NULL;

ALTER TABLE cbca_rules ADD COLUMN trigger_value TEXT DEFAULT NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTION 8  Record Installation
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO system_versions (module, version, notes)
VALUES ('intelligence', '3.0.0', 'Master installer — 16 tables, production-grade, backward-compatible')
ON DUPLICATE KEY UPDATE version = '3.0.0', installed_at = CURRENT_TIMESTAMP, notes = VALUES(notes);

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTION 9  Invoice Parsing Learning
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS invoice_parse_corrections (
  id               BIGINT        AUTO_INCREMENT PRIMARY KEY,
  filename         VARCHAR(500),
  file_hash        VARCHAR(64),
  layout           VARCHAR(50),
  supplier_name    VARCHAR(255),
  original_rows    LONGTEXT,
  corrected_rows   LONGTEXT,
  original_text    LONGTEXT,
  created_by       INT,
  created_at       TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ipc_supplier  (supplier_name),
  INDEX idx_ipc_created   (created_at),
  INDEX idx_ipc_layout    (layout)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
