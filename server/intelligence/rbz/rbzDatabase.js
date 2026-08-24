/**
 * rbzDatabase.js — Financial Intelligence: Database Setup
 * ─────────────────────────────────────────────────────────
 * Auto-creates the exchange_rates table and its indexes on startup.
 * No manual SQL required.  Safe to call multiple times (idempotent).
 */

const db = require('../../db')

/* ── DDL ─────────────────────────────────────────────────── */
const CREATE_TABLE = `
  CREATE TABLE IF NOT EXISTS exchange_rates (
    id             INT           NOT NULL AUTO_INCREMENT PRIMARY KEY,
    currency       VARCHAR(10)   NOT NULL,
    buy_rate       DECIMAL(18,6) NOT NULL DEFAULT 0,
    sell_rate      DECIMAL(18,6) NOT NULL DEFAULT 0,
    mid_rate       DECIMAL(18,6) NOT NULL DEFAULT 0,
    effective_date DATE          NOT NULL,
    source         VARCHAR(255)  DEFAULT NULL,
    download_url   VARCHAR(500)  DEFAULT NULL,
    created_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_currency_date (currency, effective_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`

/* ── Ensure table + indexes exist ───────────────────────── */
async function ensureTable() {
  await db.query(CREATE_TABLE)

  // Additional covering indexes (suppressed if they already exist)
  const idxDefs = [
    { name: 'idx_er_currency', sql: 'CREATE INDEX idx_er_currency ON exchange_rates (currency)' },
    { name: 'idx_er_date',     sql: 'CREATE INDEX idx_er_date     ON exchange_rates (effective_date)' },
  ]

  for (const { name, sql } of idxDefs) {
    try {
      await db.query(sql)
    } catch (_) {
      // Index already exists — silently continue
    }
  }

  console.log('[RBZ DB] exchange_rates table ready ✓')
}

module.exports = { ensureTable }
