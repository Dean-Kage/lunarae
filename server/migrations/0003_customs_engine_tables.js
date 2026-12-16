'use strict'
/**
 * 0003 — Customs-engine reference tables (from customs-engine/migrations 001–003).
 * Only creates tables that are missing; never alters or reseeds existing data.
 * Note: tariff_codes.vat_rate default is 15.5 (confirmed current rate). This only
 * applies to rows inserted without a VAT value; historical rows are untouched.
 */
const { revertCreated } = require('./runner')

const TABLES = {
  tariff_codes: `CREATE TABLE tariff_codes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  hs_code VARCHAR(12) NOT NULL UNIQUE,
  description TEXT NOT NULL,
  chapter TINYINT NOT NULL,
  heading VARCHAR(4) NOT NULL,
  unit VARCHAR(10) NULL,
  duty_rate_general DECIMAL(6,2) NOT NULL DEFAULT 0,
  duty_rate_sadc DECIMAL(6,2) NULL,
  duty_rate_comesa DECIMAL(6,2) NULL,
  duty_rate_epa DECIMAL(6,2) NULL,
  vat_rate DECIMAL(5,2) NOT NULL DEFAULT 15.5,
  excise_rate DECIMAL(6,2) NOT NULL DEFAULT 0,
  surtax_rate DECIMAL(6,2) NOT NULL DEFAULT 0,
  cbca_required TINYINT(1) NOT NULL DEFAULT 0,
  cbca_always TINYINT(1) NOT NULL DEFAULT 0,
  cbca_fob_threshold DECIMAL(12,2) NOT NULL DEFAULT 1000,
  import_licence_required TINYINT(1) NOT NULL DEFAULT 0,
  export_licence_required TINYINT(1) NOT NULL DEFAULT 0,
  authority VARCHAR(255) NULL,
  licence_type VARCHAR(255) NULL,
  prohibited TINYINT(1) NOT NULL DEFAULT 0,
  restricted TINYINT(1) NOT NULL DEFAULT 0,
  restriction_reason TEXT NULL,
  si_reference VARCHAR(500) NULL,
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_chapter (chapter),
  INDEX idx_heading (heading),
  INDEX idx_cbca (cbca_required, cbca_always),
  INDEX idx_licence (import_licence_required, export_licence_required),
  INDEX idx_restricted (prohibited, restricted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  customs_rules: `CREATE TABLE customs_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  rule_type VARCHAR(50) NOT NULL,
  rule_name VARCHAR(255) NOT NULL,
  rule_json JSON NOT NULL,
  si_reference VARCHAR(100) NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  effective_date DATE NOT NULL,
  expiry_date DATE NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_type (rule_type),
  INDEX idx_si (si_reference),
  INDEX idx_active_date (active, effective_date, expiry_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  si_library: `CREATE TABLE si_library (
  id INT AUTO_INCREMENT PRIMARY KEY,
  si_number VARCHAR(50) NOT NULL UNIQUE,
  title VARCHAR(500) NOT NULL,
  description TEXT NULL,
  category VARCHAR(100) NULL,
  effective_date DATE NOT NULL,
  expiry_date DATE NULL,
  status ENUM('active','repealed','suspended','pending') NOT NULL DEFAULT 'active',
  document_path VARCHAR(500) NULL,
  key_provisions JSON NULL,
  amends VARCHAR(50) NULL,
  amended_by VARCHAR(50) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_status (status),
  INDEX idx_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
}

module.exports = {
  id: '0003',
  name: 'customs_engine_tables',
  async up(ctx) { for (const [t, ddl] of Object.entries(TABLES)) await ctx.createTable(t, ddl) },
  async verify(ctx) { const p = []; for (const t of Object.keys(TABLES)) if (!(await ctx.hasTable(t))) p.push(`${t} missing`); return p },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
