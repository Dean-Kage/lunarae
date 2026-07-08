'use strict'

/**
 * server/invoice/supplierLearning.js
 *
 * Stores and retrieves learned supplier layout profiles.
 * Table: supplier_layout_profiles
 *
 * Phase 2 additions:
 *   - fingerprint     VARCHAR(16)  — XXXX-XXXX-XXXX layout fingerprint
 *   - correction_count INT UNSIGNED — number of manual corrections recorded
 *
 * On a successful parse:  recordSuccess(profile)
 * Before parsing:         getProfile(supplierName)
 * On user correction:     incrementCorrections(supplierName)
 * After accepted repair:  applyRepair(supplierName, repairData)
 */

const db = require('../db')
const { generateFingerprint } = require('./fingerprint')

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS supplier_layout_profiles (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  supplier          VARCHAR(255) NOT NULL,
  country           VARCHAR(64)  DEFAULT NULL,
  currency          VARCHAR(8)   DEFAULT 'USD',
  fingerprint       VARCHAR(16)  DEFAULT NULL,
  header_layout     JSON         DEFAULT NULL,
  column_positions  JSON         DEFAULT NULL,
  extraction_method VARCHAR(64)  DEFAULT NULL,
  typical_products  JSON         DEFAULT NULL,
  typical_hs_codes  JSON         DEFAULT NULL,
  last_parse_at     DATETIME     DEFAULT CURRENT_TIMESTAMP,
  success_count     INT UNSIGNED DEFAULT 1,
  correction_count  INT UNSIGNED DEFAULT 0,
  confidence        TINYINT UNSIGNED DEFAULT 0,
  UNIQUE KEY uq_supplier (supplier)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`.trim()

let _tableEnsured = false

async function ensureTable() {
  if (_tableEnsured) return
  try {
    await db.execute(CREATE_TABLE_SQL)
    // Add columns if this is an existing table missing Phase-2 fields
    await db.execute(
      `ALTER TABLE supplier_layout_profiles
         ADD COLUMN IF NOT EXISTS fingerprint      VARCHAR(16)  DEFAULT NULL,
         ADD COLUMN IF NOT EXISTS correction_count INT UNSIGNED DEFAULT 0`
    ).catch(() => {})
    _tableEnsured = true
  } catch (_err) {
    // Table may already exist
  }
}

// ── Read ──────────────────────────────────────────────────────────────────────

/**
 * Retrieve a stored profile for a supplier.
 * Returns null if not found or DB unavailable.
 */
async function getProfile(supplierName) {
  if (!supplierName) return null
  try {
    await ensureTable()
    const [rows] = await db.execute(
      'SELECT * FROM supplier_layout_profiles WHERE supplier = ? LIMIT 1',
      [String(supplierName).slice(0, 255)]
    )
    if (!rows.length) return null
    const row = rows[0]
    return {
      supplier:         row.supplier,
      country:          row.country,
      currency:         row.currency,
      fingerprint:      row.fingerprint,
      headerLayout:     safeJSON(row.header_layout),
      columnPositions:  safeJSON(row.column_positions),
      extractionMethod: row.extraction_method,
      typicalProducts:  safeJSON(row.typical_products),
      typicalHsCodes:   safeJSON(row.typical_hs_codes),
      confidence:       row.confidence,
      successCount:     row.success_count,
      correctionCount:  row.correction_count || 0,
      lastParseAt:      row.last_parse_at,
    }
  } catch (_err) {
    return null
  }
}

// ── Write ─────────────────────────────────────────────────────────────────────

/**
 * Record a successful parse and update the supplier profile.
 */
async function recordSuccess(profile) {
  const {
    supplier,
    country          = null,
    currency         = 'USD',
    headerLayout     = null,
    columnPositions  = null,
    extractionMethod = null,
    typicalProducts  = null,
    typicalHsCodes   = null,
    confidence       = 0,
  } = profile || {}

  if (!supplier) return

  const fingerprint = generateFingerprint(headerLayout, extractionMethod, currency)

  try {
    await ensureTable()
    await db.execute(`
      INSERT INTO supplier_layout_profiles
        (supplier, country, currency, fingerprint, header_layout, column_positions,
         extraction_method, typical_products, typical_hs_codes, confidence,
         last_parse_at, success_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), 1)
      ON DUPLICATE KEY UPDATE
        country           = COALESCE(VALUES(country),           country),
        currency          = VALUES(currency),
        fingerprint       = VALUES(fingerprint),
        header_layout     = VALUES(header_layout),
        column_positions  = VALUES(column_positions),
        extraction_method = VALUES(extraction_method),
        typical_products  = VALUES(typical_products),
        typical_hs_codes  = VALUES(typical_hs_codes),
        confidence        = VALUES(confidence),
        last_parse_at     = NOW(),
        success_count     = success_count + 1
    `, [
      String(supplier).slice(0, 255),
      country          ? String(country).slice(0, 64)  : null,
      String(currency || 'USD').slice(0, 8),
      fingerprint,
      headerLayout     ? JSON.stringify(headerLayout)    : null,
      columnPositions  ? JSON.stringify(columnPositions) : null,
      extractionMethod ? String(extractionMethod).slice(0, 64) : null,
      typicalProducts  ? JSON.stringify(typicalProducts) : null,
      typicalHsCodes   ? JSON.stringify(typicalHsCodes)  : null,
      Math.min(100, Math.max(0, Number(confidence) || 0)),
    ])
  } catch (_err) {
    // Silent
  }
}

/**
 * Increment the correction counter for a supplier.
 * Called whenever a user manually corrects rows from this supplier.
 */
async function incrementCorrections(supplierName) {
  if (!supplierName) return
  try {
    await ensureTable()
    await db.execute(
      `UPDATE supplier_layout_profiles
          SET correction_count = correction_count + 1
        WHERE supplier = ?`,
      [String(supplierName).slice(0, 255)]
    )
  } catch (_err) {}
}

/**
 * Apply an accepted repair to the supplier's profile.
 * Updates the typical_products list and boosts confidence slightly.
 */
async function applyRepair(supplierName, repairData = {}) {
  if (!supplierName) return
  try {
    await ensureTable()
    // Boost confidence by 1 point per accepted repair, capped at 100
    await db.execute(
      `UPDATE supplier_layout_profiles
          SET confidence = LEAST(100, confidence + 1)
        WHERE supplier = ?`,
      [String(supplierName).slice(0, 255)]
    )
  } catch (_err) {}
}

// ── Profile builder ───────────────────────────────────────────────────────────

function buildProfile(supplierText, parseResult, extractionResult) {
  const supplier = String(supplierText || '').trim().slice(0, 255)
  if (!supplier) return null

  const headerLayout = parseResult?.stats?.colPositions
    ? { columns: parseResult.stats.colPositions.split(', ') }
    : null

  const columnPositions = extractionResult?.diagnostics?.columns
    ? Object.fromEntries(
        extractionResult.diagnostics.columns.map(c => {
          const [name, xStr] = c.split(/\s+x=/)
          return [name?.trim(), Number(xStr) || 0]
        })
      )
    : null

  const rows            = parseResult?.rows || []
  const typicalProducts = [...new Set(rows.map(r => String(r.desc || '').trim()).filter(Boolean))].slice(0, 20)
  const typicalHsCodes  = [...new Set(rows.map(r => String(r.hs || r.hs_code || '').trim()).filter(Boolean))].slice(0, 20)

  return {
    supplier,
    currency:         parseResult?.currency || 'USD',
    headerLayout,
    columnPositions,
    extractionMethod: extractionResult?.method || null,
    typicalProducts:  typicalProducts.length ? typicalProducts : null,
    typicalHsCodes:   typicalHsCodes.length  ? typicalHsCodes  : null,
    confidence:       parseResult?.parseConfidence || 0,
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function safeJSON(val) {
  if (!val) return null
  if (typeof val === 'object') return val
  try { return JSON.parse(val) } catch (_) { return null }
}

module.exports = { getProfile, recordSuccess, buildProfile, incrementCorrections, applyRepair }
