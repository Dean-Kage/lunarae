'use strict'
/**
 * 0004 — Subscription plans, subscription columns, usage tracking, payment events
 * (all four were absent from the 2026-11-21 production export).
 * (from schema/subscriptionSchema.sql and schema/paymentSchema.sql).
 *
 * Plan prices are NOT seeded here: the live API serves PLAN_META from
 * routes/subscription.js, and the DB seed in subscriptionSchema.sql uses
 * different names/prices. Seeding must be an explicit, reviewed business step
 * (see migrations/README.md) so production plans are never silently repriced.
 */
const { revertCreated } = require('./runner')

const TABLES = {
  subscription_plans: `CREATE TABLE subscription_plans (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE,
  monthly_price DECIMAL(10,2) NOT NULL DEFAULT 0,
  annual_price DECIMAL(10,2) NOT NULL DEFAULT 0,
  max_users INT DEFAULT NULL,
  max_boes_per_month INT DEFAULT NULL,
  max_storage_mb INT DEFAULT NULL,
  features_json JSON NOT NULL,
  trial_days INT DEFAULT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sp_name (name),
  INDEX idx_sp_active (active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  usage_tracking: `CREATE TABLE usage_tracking (
  id INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  month CHAR(7) NOT NULL,
  boes_generated INT NOT NULL DEFAULT 0,
  xml_exports INT NOT NULL DEFAULT 0,
  api_calls INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_company_month (company_id, month),
  INDEX idx_ut_company (company_id),
  INDEX idx_ut_month (month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  payment_events: `CREATE TABLE payment_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  payment_id INT NOT NULL,
  event_type VARCHAR(50) NOT NULL,
  payload_json JSON DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pe_payment (payment_id),
  INDEX idx_pe_type (event_type),
  INDEX idx_pe_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
}
const SUB_COLUMNS = [
  ['plan_id', 'INT DEFAULT NULL'], ['starts_at', 'DATETIME DEFAULT NULL'],
  ['expires_at', 'DATETIME DEFAULT NULL'], ['payment_reference', 'VARCHAR(200) DEFAULT NULL'],
]
const SUB_INDEXES = [['idx_sub_plan_id', 'plan_id'], ['idx_sub_expires', 'expires_at'], ['idx_sub_status', 'status']]

module.exports = {
  id: '0004',
  name: 'subscriptions_usage',
  async up(ctx) {
    for (const [t, ddl] of Object.entries(TABLES)) await ctx.createTable(t, ddl)
    if (await ctx.hasTable('subscriptions')) {
      for (const [c, def] of SUB_COLUMNS) await ctx.addColumn('subscriptions', c, def)
      for (const [i, c] of SUB_INDEXES) if (await ctx.hasColumn('subscriptions', c)) await ctx.addIndex('subscriptions', i, `\`${c}\``)
    } else ctx.actions.push('skip subscriptions columns (table subscriptions not present — created by schema.sql)')
  },
  async verify(ctx) {
    const p = []
    for (const t of Object.keys(TABLES)) if (!(await ctx.hasTable(t))) p.push(`${t} missing`)
    if (await ctx.hasTable('subscriptions')) for (const [c] of SUB_COLUMNS) if (!(await ctx.hasColumn('subscriptions', c))) p.push(`subscriptions.${c} missing`)
    return p
  },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
