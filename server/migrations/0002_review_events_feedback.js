'use strict'
/** 0002 — Review decision history + feedback tables (from manual 005_sprint4_review_feedback). */
const { revertCreated } = require('./runner')

const TABLES = {
  classification_review_events: `CREATE TABLE classification_review_events (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  classification_feedback: `CREATE TABLE classification_feedback (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
}

module.exports = {
  id: '0002',
  name: 'review_events_feedback',
  async up(ctx) { for (const [t, ddl] of Object.entries(TABLES)) await ctx.createTable(t, ddl) },
  async verify(ctx) { const p = []; for (const t of Object.keys(TABLES)) if (!(await ctx.hasTable(t))) p.push(`${t} missing`); return p },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
