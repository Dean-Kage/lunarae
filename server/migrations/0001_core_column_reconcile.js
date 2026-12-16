'use strict'
/**
 * 0001 — Reconcile columns/indexes from the untracked manual migrations
 * 001_schema_consistency, 003_sprint3, 004_classification_review_tenant_isolation
 * and 007_worksheet_xml_fields. Every step is guarded, so this is safe on a
 * database where some or all of those manual scripts already ran.
 *
 * NOT included (on purpose):
 *  - 006_fix_vat_rate.sql: it rewrites tariff_versions rows marked 'historical',
 *    falsifying past rates. Historical rates must be preserved.
 *  - ENUM MODIFY statements from 001: they need the live column definition and
 *    are listed in migrations/README.md as a verified manual step.
 *  - The fk_cr_company foreign key from 004 (commented out in the original too).
 */
const { revertCreated } = require('./runner')

const COLUMNS = [
  ['payments',               'paynow_reference',     "VARCHAR(100) NULL"],
  ['payments',               'poll_url',             "VARCHAR(500) NULL"],
  ['invoices',               'plan_id',              "INT NULL"],
  ['invoices',               'billing_cycle',        "ENUM('monthly','annual') NULL"],
  ['classification_reviews', 'company_id',           "INT NULL"],
  ['classification_reviews', 'reasons',              "TEXT NULL"],
  ['classification_reviews', 'ai_hs_code',           "VARCHAR(20) NULL"],
  ['classification_reviews', 'reviewed_at',          "TIMESTAMP NULL"],
  ['worksheets',             'exchange_rate_source', "VARCHAR(50) NULL DEFAULT 'manual'"],
  ['worksheets',             'exchange_rate_date',   "DATE NULL"],
  ['worksheets',             'port_of_entry',        "VARCHAR(100) DEFAULT NULL"],
  ['worksheets',             'importer_tin',         "VARCHAR(50) DEFAULT NULL"],
  ['worksheets',             'xml_generated_at',     "DATETIME DEFAULT NULL"],
  ['worksheets',             'xml_generated_by',     "INT DEFAULT NULL"],
]
const INDEXES = [
  ['payments',               'idx_payments_status',  '`status`'],
  ['payments',               'idx_payments_company', '`company_id`'],
  ['payments',               'idx_payments_invoice', '`invoice_id`'],
  ['payments',               'idx_payments_created', '`created_at`'],
  ['invoices',               'idx_invoices_created', '`created_at`'],
  ['classification_reviews', 'idx_cr_company',       '`company_id`'],
]

module.exports = {
  id: '0001',
  name: 'core_column_reconcile',
  // Tables created at runtime by the app (worksheets, classification_reviews) may not
  // exist yet on a brand-new database; those steps are skipped, not failed.
  async up(ctx) {
    for (const [t, c, def] of COLUMNS) {
      if (!(await ctx.hasTable(t))) { ctx.actions.push(`skip ${t}.${c} (table ${t} not present yet)`); continue }
      await ctx.addColumn(t, c, def)
    }
    for (const [t, i, cols] of INDEXES) {
      if (!(await ctx.hasTable(t)) || (await ctx.hasIndex(t, i))) continue
      const needed = cols.replace(/`/g, '')
      if (!(await ctx.hasColumn(t, needed))) { ctx.actions.push(`skip index ${t}.${i} (column ${needed} missing)`); continue }
      await ctx.addIndex(t, i, cols)
    }
  },
  async verify(ctx) {
    const problems = []
    for (const [t, c] of COLUMNS) if ((await ctx.hasTable(t)) && !(await ctx.hasColumn(t, c))) problems.push(`${t}.${c} missing`)
    return problems
  },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
