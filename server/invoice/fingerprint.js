'use strict'

/**
 * server/invoice/fingerprint.js
 *
 * Generates a short deterministic layout fingerprint for a supplier's
 * invoice format.  Format: XXXX-XXXX-XXXX  (3 hex segments)
 *
 * Two invoices from the same supplier with the same column layout and
 * extraction method will always produce the same fingerprint.
 *
 * This fingerprint is stored with the supplier_layout_profiles row and
 * shown in the UI so agents can visually confirm they are looking at the
 * same layout variant.
 */

const crypto = require('crypto')

/**
 * Generate a 12-character hex fingerprint (shown as XXXX-XXXX-XXXX).
 *
 * @param {object|null} headerLayout      - Column names from the parser
 * @param {string|null} extractionMethod  - e.g. 'pdf_coordinate', 'xlsx', 'csv'
 * @param {string|null} currency          - Primary invoice currency
 * @returns {string}  e.g. "A19D-442C-91EF"
 */
function generateFingerprint(headerLayout, extractionMethod, currency) {
  const cols = (headerLayout?.columns || [])
    .map(c => String(c).toLowerCase().trim())
    .sort()

  const payload = JSON.stringify({
    cols,
    method: (extractionMethod || '').toLowerCase().replace(/[^a-z_]/g, '').slice(0, 20),
    cur: (currency  || 'usd').toLowerCase().slice(0, 8),
  })

  const hash = crypto.createHash('sha256').update(payload).digest('hex').toUpperCase()
  return `${hash.slice(0, 4)}-${hash.slice(4, 8)}-${hash.slice(8, 12)}`
}

/**
 * Verify that two fingerprints describe the same layout.
 * Treats null / 'UNKN-UNKN-UNKN' as unknown (never matches).
 *
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function fingerprintMatches(a, b) {
  if (!a || !b) return false
  if (a === 'UNKN-UNKN-UNKN' || b === 'UNKN-UNKN-UNKN') return false
  return a.toUpperCase() === b.toUpperCase()
}

module.exports = { generateFingerprint, fingerprintMatches }
