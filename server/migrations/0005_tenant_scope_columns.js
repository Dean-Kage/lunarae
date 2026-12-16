'use strict'
/**
 * 0005 — Ownership columns for shared invoice-learning data (prepares per-company
 * invoice analytics; see C5). Nullable, additive, no backfill: existing rows stay
 * platform-level until a reviewed backfill assigns owners.
 */
const { revertCreated } = require('./runner')

const STEPS = [
  ['supplier_layout_profiles',  'company_id', 'INT NULL', 'idx_slp_company'],
  ['invoice_parse_corrections', 'company_id', 'INT NULL', 'idx_ipc_company'],
  ['document_uploads',          'company_id', 'INT NULL', 'idx_du_company'],
]

module.exports = {
  id: '0005',
  name: 'tenant_scope_columns',
  async up(ctx) {
    for (const [t, c, def, idx] of STEPS) {
      if (!(await ctx.hasTable(t))) { ctx.actions.push(`skip ${t}.${c} (table ${t} not present yet)`); continue }
      await ctx.addColumn(t, c, def)
      await ctx.addIndex(t, idx, `\`${c}\``)
    }
  },
  async verify(ctx) {
    const p = []
    for (const [t, c] of STEPS) if ((await ctx.hasTable(t)) && !(await ctx.hasColumn(t, c))) p.push(`${t}.${c} missing`)
    return p
  },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
