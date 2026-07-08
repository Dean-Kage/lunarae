'use strict'

/**
 * server/invoice/uploadTimeline.js
 *
 * Records a full audit trail for every uploaded document.
 *
 * Tables created on first use:
 *   document_uploads   — one row per upload (with embedded events JSON)
 *
 * Each "event" is an object:
 *   { status: string, ts: ISO8601, detail: string|null }
 *
 * Standard event statuses (in order):
 *   uploaded → extracted → detected → parsed → validated → approved →
 *   classified → boe_generated → submitted → exported
 *
 * All DB operations are best-effort (silent failure).
 */

const { randomUUID } = require('crypto')
const db = require('../db')

const CREATE_UPLOADS_TABLE = `
CREATE TABLE IF NOT EXISTS document_uploads (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  upload_id      VARCHAR(64)  NOT NULL,
  filename       VARCHAR(255) DEFAULT NULL,
  original_name  VARCHAR(255) DEFAULT NULL,
  user_id        INT UNSIGNED DEFAULT NULL,
  supplier       VARCHAR(255) DEFAULT NULL,
  document_type  VARCHAR(64)  DEFAULT NULL,
  status         VARCHAR(32)  DEFAULT 'uploaded',
  readiness_score TINYINT UNSIGNED DEFAULT 0,
  events         JSON DEFAULT NULL,
  file_size      INT UNSIGNED DEFAULT NULL,
  extraction_method VARCHAR(64) DEFAULT NULL,
  currency       VARCHAR(8)   DEFAULT 'USD',
  row_count      SMALLINT UNSIGNED DEFAULT 0,
  created_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_upload_id (upload_id),
  KEY idx_user (user_id),
  KEY idx_supplier (supplier(64)),
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`.trim()

let _tableEnsured = false

async function ensureTable() {
  if (_tableEnsured) return
  try {
    await db.execute(CREATE_UPLOADS_TABLE)
    _tableEnsured = true
  } catch (_err) {
    // DB unavailable or already exists
  }
}

/**
 * Create a new upload record and return the upload_id (UUID).
 * Call this as soon as a file arrives.
 *
 * @param {object} params
 * @param {string} params.filename
 * @param {number} params.userId
 * @returns {Promise<string>}  uploadId
 */
async function createUpload({ filename, userId } = {}) {
  const uploadId = randomUUID()
  try {
    await ensureTable()
    const events = JSON.stringify([
      { status: 'uploaded', ts: new Date().toISOString(), detail: filename || null },
    ])
    await db.execute(
      `INSERT INTO document_uploads (upload_id, filename, original_name, user_id, status, events)
       VALUES (?, ?, ?, ?, 'uploaded', ?)`,
      [uploadId, filename || null, filename || null, userId || null, events]
    )
  } catch (_err) {
    // Silent
  }
  return uploadId
}

/**
 * Append an event and update the status of an existing upload.
 *
 * @param {string} uploadId
 * @param {string} status   - New status code
 * @param {string} [detail] - Optional detail string
 * @param {object} [meta]   - Optional fields to update on the row
 * @returns {Promise<void>}
 */
async function addEvent(uploadId, status, detail = null, meta = {}) {
  if (!uploadId) return
  try {
    await ensureTable()
    const event = JSON.stringify({ status, ts: new Date().toISOString(), detail })

    const setClauses = [`status = ?`, `updated_at = NOW()`,
      `events = JSON_ARRAY_APPEND(COALESCE(events, '[]'), '$', CAST(? AS JSON))`]
    const vals = [status, event]

    const fieldMap = {
      supplier:          meta.supplier,
      document_type:     meta.documentType,
      readiness_score:   meta.readinessScore != null ? Math.round(meta.readinessScore) : undefined,
      file_size:         meta.fileSize,
      extraction_method: meta.extractionMethod,
      currency:          meta.currency,
      row_count:         meta.rowCount,
    }

    for (const [col, val] of Object.entries(fieldMap)) {
      if (val !== undefined && val !== null) {
        setClauses.push(`${col} = ?`)
        vals.push(typeof val === 'number' ? val : String(val).slice(0, 255))
      }
    }

    vals.push(uploadId)
    await db.execute(
      `UPDATE document_uploads SET ${setClauses.join(', ')} WHERE upload_id = ?`,
      vals
    )
  } catch (_err) {
    // Silent
  }
}

/**
 * Retrieve the full timeline for a given upload_id.
 *
 * @param {string} uploadId
 * @returns {Promise<object|null>}
 */
async function getTimeline(uploadId) {
  if (!uploadId) return null
  try {
    await ensureTable()
    const [rows] = await db.execute(
      'SELECT * FROM document_uploads WHERE upload_id = ? LIMIT 1',
      [uploadId]
    )
    if (!rows.length) return null
    const row = rows[0]
    let events = []
    try { events = typeof row.events === 'string' ? JSON.parse(row.events) : (row.events || []) } catch (_) {}
    return {
      uploadId:        row.upload_id,
      filename:        row.filename,
      supplier:        row.supplier,
      documentType:    row.document_type,
      status:          row.status,
      readinessScore:  row.readiness_score,
      rowCount:        row.row_count,
      currency:        row.currency,
      extractionMethod: row.extraction_method,
      fileSize:        row.file_size,
      createdAt:       row.created_at,
      updatedAt:       row.updated_at,
      events,
    }
  } catch (_err) {
    return null
  }
}

/**
 * List recent uploads for a user, most recent first.
 *
 * @param {number} userId
 * @param {number} [limit=20]
 * @returns {Promise<object[]>}
 */
async function listUploads(userId, limit = 20) {
  try {
    await ensureTable()
    const [rows] = await db.execute(
      `SELECT upload_id, filename, supplier, document_type, status, readiness_score,
              row_count, currency, created_at, updated_at
         FROM document_uploads
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT ?`,
      [userId, Math.min(100, Number(limit) || 20)]
    )
    return rows
  } catch (_err) {
    return []
  }
}

module.exports = { createUpload, addEvent, getTimeline, listUploads }
