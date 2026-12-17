'use strict'
/**
 * 0015 — Terms and Conditions acceptance: one row per (user, terms version) with when and from where.
 * Kept as its own table (not a users column) so there is a history when the terms change.
 * Additive only. Until this is applied, sign-in is never blocked (see server/terms/terms.js).
 */
const { revertCreated } = require('./runner')

const TABLES = [
  ['terms_acceptances', `CREATE TABLE terms_acceptances (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  terms_version VARCHAR(32) NOT NULL,
  accepted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  UNIQUE KEY uk_terms_user_version (user_id, terms_version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
]

module.exports = {
  id: '0015',
  name: 'terms_acceptance',
  TABLE_NAMES: TABLES.map(([n]) => n),
  async up(ctx) { for (const [n, ddl] of TABLES) await ctx.createTable(n, ddl) },
  async verify(ctx) { const p = []; for (const [n] of TABLES) if (!(await ctx.hasTable(n))) p.push(`${n} missing`); return p },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
