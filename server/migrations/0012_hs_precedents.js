'use strict'
/**
 * 0012 — Learning engine: HS classification precedents imported from past declarations
 * (ASYCUDA XML BOEs, Excel/CSV worksheets) supplied by clearing agents.
 *
 * Only what classification needs is kept: the goods description, the HS code, the country of
 * origin and where it came from. No importer, exporter, value or BOE-number data is stored.
 * Additive only.
 */
const { revertCreated } = require('./runner')

const T = (name, body) => [name, `CREATE TABLE ${name} (\n${body}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`]

const TABLES = [
  T('hs_precedent_batches', `  id INT AUTO_INCREMENT PRIMARY KEY,
  label VARCHAR(255) NULL,
  source_type VARCHAR(20) NOT NULL,
  files INT NOT NULL DEFAULT 0,
  rows_read INT NOT NULL DEFAULT 0,
  rows_added INT NOT NULL DEFAULT 0,
  rows_duplicate INT NOT NULL DEFAULT 0,
  rows_rejected INT NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  imported_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_hpb_status (status)`),
  T('hs_precedents', `  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NOT NULL,
  description VARCHAR(500) NOT NULL,
  desc_key CHAR(40) NOT NULL,
  hs_code VARCHAR(10) NOT NULL,
  in_tariff_book TINYINT(1) NOT NULL DEFAULT 1,
  origin_country CHAR(2) NULL,
  source_type VARCHAR(20) NOT NULL,
  occurrences INT NOT NULL DEFAULT 1,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_hsp_key_code (desc_key, hs_code),
  INDEX idx_hsp_batch (batch_id),
  INDEX idx_hsp_code (hs_code),
  INDEX idx_hsp_status (status)`),
]

module.exports = {
  id: '0012',
  name: 'hs_precedents',
  TABLE_NAMES: TABLES.map(([n]) => n),
  async up(ctx) { for (const [n, ddl] of TABLES) await ctx.createTable(n, ddl) },
  async verify(ctx) { const p = []; for (const [n] of TABLES) if (!(await ctx.hasTable(n))) p.push(`${n} missing`); return p },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
