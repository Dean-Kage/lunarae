'use strict'
/**
 * 0014 — Email campaigns (feature announcements sent from Admin → Email Campaigns).
 *   campaign_sends  one row per (campaign, user): so nobody gets the same announcement twice
 *   email_optouts   people who pressed "Unsubscribe" — they get no more announcements
 * Welcome emails, password resets and invitations are not affected by email_optouts.
 * Additive only.
 */
const { revertCreated } = require('./runner')

const TABLES = [
  ['campaign_sends', `CREATE TABLE campaign_sends (
  campaign_key VARCHAR(64) NOT NULL,
  user_id INT NOT NULL,
  email VARCHAR(255) NULL,
  status VARCHAR(20) NOT NULL,
  error VARCHAR(255) NULL,
  sent_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (campaign_key, user_id),
  INDEX idx_cs_status (campaign_key, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
  ['email_optouts', `CREATE TABLE email_optouts (
  user_id INT NOT NULL PRIMARY KEY,
  email VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
]

module.exports = {
  id: '0014',
  name: 'email_campaigns',
  TABLE_NAMES: TABLES.map(([n]) => n),
  async up(ctx) { for (const [n, ddl] of TABLES) await ctx.createTable(n, ddl) },
  async verify(ctx) { const p = []; for (const [n] of TABLES) if (!(await ctx.hasTable(n))) p.push(`${n} missing`); return p },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
