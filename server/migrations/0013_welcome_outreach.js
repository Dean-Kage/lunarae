'use strict'
/**
 * 0013 — Welcome outreach: one row per user recording the welcome email, the WhatsApp
 * greeting (sent by hand from the admin's own WhatsApp, then marked here) and the welcome gift.
 * The gift itself is an ordinary subscriptions row (plan 'starter', payment_reference
 * 'WELCOME_GIFT', expires_at = +30 days); this table only records it. Additive only.
 */
const { revertCreated } = require('./runner')

const TABLES = [
  ['welcome_outreach', `CREATE TABLE welcome_outreach (
  user_id INT NOT NULL PRIMARY KEY,
  company_id INT NULL,
  email_sent_at DATETIME NULL,
  email_status VARCHAR(20) NULL,
  email_error VARCHAR(255) NULL,
  whatsapp_marked_at DATETIME NULL,
  whatsapp_marked_by INT NULL,
  gift_subscription_id INT NULL,
  gift_expires_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_wo_company (company_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
]

module.exports = {
  id: '0013',
  name: 'welcome_outreach',
  TABLE_NAMES: TABLES.map(([n]) => n),
  async up(ctx) { for (const [n, ddl] of TABLES) await ctx.createTable(n, ddl) },
  async verify(ctx) { const p = []; for (const [n] of TABLES) if (!(await ctx.hasTable(n))) p.push(`${n} missing`); return p },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
