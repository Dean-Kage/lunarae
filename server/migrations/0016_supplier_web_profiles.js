'use strict'
/**
 * 0016 — Supplier web profiles: the result of "Look up online" on a supplier (web search + AI summary).
 * One row per lookup, per company (tenant-owned). status: suggested → confirmed | rejected (by the user).
 * profile = the facts kept (each with the page it came from); sources = the pages the search returned.
 * Business information only — see server/suppliers/webLookup.js. Additive only.
 */
const { revertCreated } = require('./runner')

const TABLES = [
  ['supplier_web_profiles', `CREATE TABLE supplier_web_profiles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  supplier_id INT NOT NULL,
  query_name VARCHAR(255) NOT NULL,
  query_country VARCHAR(100) NULL,
  match_level VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'suggested',
  profile JSON NULL,
  sources JSON NULL,
  model VARCHAR(100) NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_by INT NULL,
  decided_at DATETIME NULL,
  INDEX idx_swp_supplier (company_id, supplier_id, created_at),
  INDEX idx_swp_company_day (company_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
]

module.exports = {
  id: '0016',
  name: 'supplier_web_profiles',
  TABLE_NAMES: TABLES.map(([n]) => n),
  async up(ctx) { for (const [n, ddl] of TABLES) await ctx.createTable(n, ddl) },
  async verify(ctx) { const p = []; for (const [n] of TABLES) if (!(await ctx.hasTable(n))) p.push(`${n} missing`); return p },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
