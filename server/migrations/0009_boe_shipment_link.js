'use strict'
/**
 * 0009 — Link Bills of Entry to shipment files.
 * boes.shipment_id: the shipment file a BOE was prepared for (a file may have
 * several BOEs, e.g. a corrected one). shipments.boe_id (from 0006) keeps the latest.
 * Additive only.
 */
const { revertCreated } = require('./runner')

module.exports = {
  id: '0009',
  name: 'boe_shipment_link',
  async up(ctx) {
    if (ctx.dryRun && !(await ctx.hasTable('boes'))) {
      await ctx.query('ALTER TABLE `boes` ADD COLUMN `shipment_id` INT NULL  -- boes table missing')
      return
    }
    await ctx.addColumn('boes', 'shipment_id', 'INT NULL')
    await ctx.addIndex('boes', 'idx_boes_shipment', 'company_id, shipment_id')
  },
  async verify(ctx) {
    return (await ctx.hasTable('boes')) && !(await ctx.hasColumn('boes', 'shipment_id')) ? ['boes.shipment_id missing'] : []
  },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
