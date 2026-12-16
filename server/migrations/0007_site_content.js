'use strict'
/** 0007 — Admin-managed public website content (one JSON document per section). */
const { revertCreated } = require('./runner')

module.exports = {
  id: '0007',
  name: 'site_content',
  async up(ctx) {
    await ctx.createTable('site_content', `CREATE TABLE site_content (
  section VARCHAR(64) NOT NULL PRIMARY KEY,
  content JSON NOT NULL,
  updated_by INT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  },
  async verify(ctx) { return (await ctx.hasTable('site_content')) ? [] : ['site_content missing'] },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
