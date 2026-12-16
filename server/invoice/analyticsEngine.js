'use strict'

/**
 * server/invoice/analyticsEngine.js
 *
 * Queries the database for invoice analytics.
 *
 * All functions return empty/zero results if the tables don't exist yet.
 * Data is aggregated from:
 *   - document_uploads        (upload volume, status, readiness)
 *   - supplier_layout_profiles (supplier stats)
 *   - invoice_parse_corrections (correction data)
 */

const db = require('../db')

// Company scope for tables that record the uploading/correcting user.
// companyId == null means platform-wide (callers must only pass null for super_admin).
function owner(col, companyId) {
  return companyId != null
    ? { sql: ` AND ${col} IN (SELECT id FROM users WHERE company_id = ?)`, params: [companyId] }
    : { sql: '', params: [] }
}

async function safeQuery(sql, params = []) {
  try {
    const [rows] = await db.execute(sql, params)
    return rows
  } catch (_err) {
    return []
  }
}

/**
 * Top suppliers by number of successful uploads.
 * @param {number} limit
 */
async function topSuppliers(limit = 10) {
  const rows = await safeQuery(
    `SELECT supplier, success_count, confidence, currency, last_parse_at
       FROM supplier_layout_profiles
      WHERE supplier IS NOT NULL
      ORDER BY success_count DESC
      LIMIT ?`,
    [Math.min(50, Number(limit) || 10)]
  )
  return rows.map(r => ({
    supplier:     r.supplier,
    uploads:      r.success_count,
    confidence:   r.confidence,
    currency:     r.currency,
    lastActivity: r.last_parse_at,
  }))
}

/**
 * Most common HS codes across all supplier profiles.
 * @param {number} limit
 */
async function topHsCodes(limit = 15) {
  const rows = await safeQuery(
    `SELECT typical_hs_codes, supplier FROM supplier_layout_profiles
      WHERE typical_hs_codes IS NOT NULL`,
    []
  )

  const freq = {}
  for (const row of rows) {
    try {
      const codes = typeof row.typical_hs_codes === 'string'
        ? JSON.parse(row.typical_hs_codes)
        : (row.typical_hs_codes || [])
      for (const code of codes) {
        if (code) freq[code] = (freq[code] || 0) + 1
      }
    } catch (_) {}
  }

  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([hs, count]) => ({ hs, count }))
}

/**
 * Most common products across all supplier profiles.
 * @param {number} limit
 */
async function topProducts(limit = 15) {
  const rows = await safeQuery(
    `SELECT typical_products FROM supplier_layout_profiles WHERE typical_products IS NOT NULL`,
    []
  )

  const freq = {}
  for (const row of rows) {
    try {
      const products = typeof row.typical_products === 'string'
        ? JSON.parse(row.typical_products)
        : (row.typical_products || [])
      for (const p of products) {
        if (p) {
          const key = String(p).trim().toUpperCase().slice(0, 60)
          freq[key] = (freq[key] || 0) + 1
        }
      }
    } catch (_) {}
  }

  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([product, count]) => ({ product, count }))
}

/**
 * Average parsing confidence across all supplier profiles.
 */
async function avgParseConfidence() {
  const rows = await safeQuery(
    `SELECT AVG(confidence) AS avg_conf, COUNT(*) AS n
       FROM supplier_layout_profiles`,
    []
  )
  if (!rows.length) return { avg: 0, suppliers: 0 }
  return {
    avg:       Math.round(Number(rows[0].avg_conf) || 0),
    suppliers: Number(rows[0].n) || 0,
  }
}

/**
 * Upload volume and readiness stats over last N days.
 * @param {number} days
 */
async function uploadStats(days = 30, companyId = null) {
  const o = owner('user_id', companyId)
  const uploads = await safeQuery(
    `SELECT
        COUNT(*)                                             AS total_uploads,
        SUM(CASE WHEN status='exported' THEN 1 ELSE 0 END)  AS completed,
        AVG(readiness_score)                                 AS avg_readiness,
        SUM(CASE WHEN readiness_score >= 80 THEN 1 ELSE 0 END) AS ready,
        SUM(CASE WHEN readiness_score >= 60 AND readiness_score < 80 THEN 1 ELSE 0 END) AS review,
        SUM(CASE WHEN readiness_score < 60 THEN 1 ELSE 0 END) AS high_risk
       FROM document_uploads
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)${o.sql}`,
    [Math.min(365, Number(days) || 30), ...o.params]
  )

  if (!uploads.length) return { totalUploads: 0, completed: 0, avgReadiness: 0, ready: 0, review: 0, highRisk: 0 }
  const r = uploads[0]
  return {
    totalUploads: Number(r.total_uploads) || 0,
    completed:    Number(r.completed)     || 0,
    avgReadiness: Math.round(Number(r.avg_readiness) || 0),
    ready:        Number(r.ready)         || 0,
    review:       Number(r.review)        || 0,
    highRisk:     Number(r.high_risk)     || 0,
  }
}

/**
 * Daily upload volume for sparkline chart.
 * @param {number} days
 */
async function dailyVolume(days = 30, companyId = null) {
  const o = owner('user_id', companyId)
  const rows = await safeQuery(
    `SELECT DATE(created_at) AS day, COUNT(*) AS uploads
       FROM document_uploads
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)${o.sql}
      GROUP BY DATE(created_at)
      ORDER BY day`,
    [Math.min(365, Number(days) || 30), ...o.params]
  )
  return rows.map(r => ({ day: r.day, uploads: Number(r.uploads) || 0 }))
}

/**
 * Correction rate — how often users manually correct parsed rows.
 */
async function correctionStats(companyId = null) {
  const o = owner('created_by', companyId)
  const rows = await safeQuery(
    `SELECT
        COUNT(*) AS total,
        COUNT(DISTINCT supplier_name) AS unique_suppliers,
        COUNT(DISTINCT filename) AS corrected_files
       FROM invoice_parse_corrections
      WHERE 1=1${o.sql}`,
    o.params
  )
  if (!rows.length) return { totalCorrections: 0, uniqueSuppliers: 0, correctedFiles: 0 }
  const r = rows[0]
  return {
    totalCorrections: Number(r.total)            || 0,
    uniqueSuppliers:  Number(r.unique_suppliers) || 0,
    correctedFiles:   Number(r.corrected_files)  || 0,
  }
}

/**
 * Most corrected suppliers — suppliers with the most manual corrections.
 * @param {number} limit
 */
async function mostCorrectedSuppliers(limit = 10, companyId = null) {
  const o = owner('created_by', companyId)
  const rows = await safeQuery(
    `SELECT supplier_name AS supplier, COUNT(*) AS corrections
       FROM invoice_parse_corrections
      WHERE supplier_name IS NOT NULL${o.sql}
      GROUP BY supplier_name
      ORDER BY corrections DESC
      LIMIT ?`,
    [...o.params, Math.min(50, Number(limit) || 10)]
  )
  return rows.map(r => ({ supplier: r.supplier, corrections: Number(r.corrections) || 0 }))
}

/**
 * Document type distribution across uploads.
 */
async function documentTypeDistribution(companyId = null) {
  const o = owner('user_id', companyId)
  const rows = await safeQuery(
    `SELECT document_type, COUNT(*) AS count
       FROM document_uploads
      WHERE document_type IS NOT NULL${o.sql}
      GROUP BY document_type
      ORDER BY count DESC`,
    o.params
  )
  return rows.map(r => ({ type: r.document_type, count: Number(r.count) || 0 }))
}

/**
 * Extraction method distribution.
 */
async function extractionMethodDistribution(companyId = null) {
  const o = owner('user_id', companyId)
  const rows = await safeQuery(
    `SELECT extraction_method, COUNT(*) AS count
       FROM document_uploads
      WHERE extraction_method IS NOT NULL${o.sql}
      GROUP BY extraction_method
      ORDER BY count DESC`,
    o.params
  )
  return rows.map(r => ({ method: r.extraction_method, count: Number(r.count) || 0 }))
}

/**
 * Full analytics summary in one call.
 * @param {number} days  - Window for time-based stats
 */
/**
 * scope: { companyId } for a customer (company-only data), or { platform: true }
 * for super_admin. supplier_layout_profiles has no owner column (it is shared
 * learning data), so its sections are only returned at platform scope.
 */
async function fullSummary(days = 30, scope = {}) {
  const platform  = scope.platform === true
  const companyId = platform ? null : scope.companyId
  if (!platform && companyId == null) throw new Error('analytics scope required')
  const none = async (v) => v
  const [
    suppliers,
    hsCodes,
    products,
    parseConf,
    uploads,
    volume,
    corrections,
    problemSuppliers,
    docTypes,
    methods,
  ] = await Promise.all([
    platform ? topSuppliers(10) : none([]),
    platform ? topHsCodes(15)   : none([]),
    platform ? topProducts(15)  : none([]),
    platform ? avgParseConfidence() : none({ avg: 0, suppliers: 0 }),
    uploadStats(days, companyId),
    dailyVolume(days, companyId),
    correctionStats(companyId),
    mostCorrectedSuppliers(10, companyId),
    documentTypeDistribution(companyId),
    extractionMethodDistribution(companyId),
  ])

  return {
    scope:              platform ? 'platform' : 'company',
    windowDays:         days,
    topSuppliers:       suppliers,
    topHsCodes:         hsCodes,
    topProducts:        products,
    avgParseConfidence: parseConf,
    uploadStats:        uploads,
    dailyVolume:        volume,
    correctionStats:    corrections,
    mostCorrectedSuppliers: problemSuppliers,
    documentTypes:      docTypes,
    extractionMethods:  methods,
  }
}

module.exports = {
  topSuppliers, topHsCodes, topProducts, avgParseConfidence,
  uploadStats, dailyVolume, correctionStats, mostCorrectedSuppliers,
  documentTypeDistribution, extractionMethodDistribution, fullSummary,
}
