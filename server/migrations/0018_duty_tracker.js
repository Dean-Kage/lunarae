'use strict'
/**
 * 0018 — Duty payment tracker (ZIMRA Public Notice 72 of 2026, Payment After Assessment).
 *  duty_assessments: one row per assessed declaration the company must pay (tenant-owned).
 *  duty_assessment_reminders: which reminder emails went out (one per assessment per stage, never twice).
 *  duty_tracker_prefs: per company, email reminders on/off (off until the company turns them on).
 * Additive only.
 */
const { revertCreated } = require('./runner')

const TABLES = [
  ['duty_assessments', `CREATE TABLE duty_assessments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  boe_id INT NULL,
  client_name VARCHAR(255) NULL,
  declaration_ref VARCHAR(60) NULL,
  assessment_ref VARCHAR(60) NULL,
  station VARCHAR(100) NULL,
  assessment_date DATE NOT NULL,
  amount DECIMAL(15,2) NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'ZWG',
  paid_on DATE NULL,
  payment_ref VARCHAR(80) NULL,
  station_informed_on DATE NULL,
  notes VARCHAR(500) NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  INDEX idx_da_company_open (company_id, deleted_at, paid_on, assessment_date),
  INDEX idx_da_boe (company_id, boe_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
  ['duty_assessment_reminders', `CREATE TABLE duty_assessment_reminders (
  assessment_id INT NOT NULL,
  stage VARCHAR(20) NOT NULL,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  recipients INT NOT NULL DEFAULT 0,
  PRIMARY KEY (assessment_id, stage)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
  ['duty_tracker_prefs', `CREATE TABLE duty_tracker_prefs (
  company_id INT NOT NULL PRIMARY KEY,
  email_reminders TINYINT(1) NOT NULL DEFAULT 0,
  updated_by INT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
]

module.exports = {
  id: '0018',
  name: 'duty_tracker',
  TABLE_NAMES: TABLES.map(([n]) => n),
  async up(ctx) { for (const [n, ddl] of TABLES) await ctx.createTable(n, ddl) },
  async verify(ctx) { const p = []; for (const [n] of TABLES) if (!(await ctx.hasTable(n))) p.push(`${n} missing`); return p },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
