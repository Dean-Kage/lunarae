-- Sprint 4: append-only reviewer decision history and controlled feedback data.
-- These tables record human ground truth; they must not drive automatic classifier changes.

CREATE TABLE IF NOT EXISTS classification_review_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  review_id INT NOT NULL,
  company_id INT NOT NULL,
  event_type ENUM('approved','changed','rejected') NOT NULL,
  original_hs VARCHAR(20) NULL,
  approved_hs VARCHAR(20) NULL,
  reviewer_id INT NULL,
  reviewer_name VARCHAR(100) NULL,
  reviewer_reason TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_cre_review (review_id),
  INDEX idx_cre_company (company_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS classification_feedback (
  id INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  review_id INT NOT NULL,
  invoice_description TEXT NOT NULL,
  original_ai_hs VARCHAR(20) NULL,
  approved_hs VARCHAR(20) NULL,
  original_confidence DECIMAL(5,2) NULL,
  reviewer_id INT NULL,
  reviewer_reason TEXT NULL,
  outcome ENUM('approved','changed','rejected') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_cf_review_outcome (review_id, outcome),
  INDEX idx_cf_company (company_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
