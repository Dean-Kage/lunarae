-- Large Invoice Processing Engine — database schema
-- Run once against lunarae_db (auto-applied by server/index.js on startup)

CREATE TABLE IF NOT EXISTS classification_cache (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  desc_hash   CHAR(64)     NOT NULL,
  desc_normalized VARCHAR(500) NOT NULL,
  hs_code     CHAR(10),
  duty_rate   DECIMAL(6,4),
  cbca_required    TINYINT(1) DEFAULT 0,
  licence_required TINYINT(1) DEFAULT 0,
  confidence  DECIMAL(5,2),
  source      ENUM('kb','engine','learned','ai') DEFAULT 'engine',
  hit_count   INT          DEFAULT 1,
  created_at  DATETIME     DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY  idx_desc_hash (desc_hash),
  INDEX       idx_hs_code   (hs_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS processing_jobs (
  id              VARCHAR(36)  NOT NULL PRIMARY KEY,
  company_id      INT          NOT NULL,
  user_id         INT          NOT NULL,
  status          ENUM('queued','processing','partial','done','failed') DEFAULT 'queued',
  total_items     INT          NOT NULL DEFAULT 0,
  processed_items INT          NOT NULL DEFAULT 0,
  failed_chunks   JSON,
  context_json    JSON,
  result_json     LONGTEXT,
  error_message   TEXT,
  created_at      DATETIME     DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_company (company_id),
  INDEX idx_status  (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
