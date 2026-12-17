'use strict'
/**
 * 0017 — Platform settings changed by the super admin in Admin → System Settings
 * (announcement banner, sign-ups on/off, supplier "Look up online" on/off + daily limit).
 * platform_settings: current value per key (JSON). platform_settings_history: every change, who and when.
 * Secrets are NEVER stored here — they stay in server/.env. Additive only.
 */
const { revertCreated } = require('./runner')

const TABLES = [
  ['platform_settings', `CREATE TABLE platform_settings (
  setting_key VARCHAR(80) NOT NULL PRIMARY KEY,
  value TEXT NULL,
  updated_by INT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
  ['platform_settings_history', `CREATE TABLE platform_settings_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  setting_key VARCHAR(80) NOT NULL,
  old_value TEXT NULL,
  new_value TEXT NULL,
  changed_by INT NULL,
  changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_psh_when (changed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
]

module.exports = {
  id: '0017',
  name: 'platform_settings',
  TABLE_NAMES: TABLES.map(([n]) => n),
  async up(ctx) { for (const [n, ddl] of TABLES) await ctx.createTable(n, ddl) },
  async verify(ctx) { const p = []; for (const [n] of TABLES) if (!(await ctx.hasTable(n))) p.push(`${n} missing`); return p },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
