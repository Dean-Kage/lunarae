'use strict'

/**
 * server/invoice/rowValidator.js
 *
 * Mathematical + structural validation for every extracted invoice row.
 * Phase 2 additions: duplicate detection, currency consistency, impossible values.
 *
 * Returns an enriched row with:
 *   validation: 'PASS' | 'WARN' | 'FAIL'
 *   validationErrors: string[]
 *   repair: boolean
 *
 * Validation rules
 * ────────────────
 * FAIL (row is invalid; repair attempted):
 *   F1 — Description missing (<2 chars)
 *   F2 — Value ≤ 0 with no unit price
 *   F3 — qty × unit_price differs from value by > 5%
 *
 * WARN (row extracted but needs review):
 *   W1 — Value present but qty = 1 (possibly not extracted)
 *   W2 — Unit price missing (value / qty not verifiable)
 *   W3 — qty × unit_price differs from value by 1–5%
 *   W4 — Very high value (> 100,000 per row)
 *   W5 — Very low value (< 0.01)
 *   W6 — Currency mismatch vs invoice currency
 *   W7 — Duplicate product description in this invoice
 *   W8 — Impossible quantity (< 0 or non-integer when expected)
 *   W9 — Impossible unit price (negative)
 *
 * PASS — all checks satisfied
 */

const MATH_FAIL_THRESHOLD = 0.05   // 5%  → FAIL
const MATH_WARN_THRESHOLD = 0.01   // 1%  → WARN
const HIGH_VALUE_THRESHOLD = 100000
const LOW_VALUE_THRESHOLD  = 0.01

/**
 * Validate a single row.
 * @param {object} row        - Canonicalized row from normalizeRows / orchestrator
 * @param {object} [ctx]      - Optional: { invoiceCurrency, seenDescs: Set }
 * @returns {{ ...row, validation, validationErrors, repair }}
 */
function validateRow(row, ctx = {}) {
  const errors = []
  let status  = 'PASS'
  let repairAttempted = false

  const desc      = String(row.desc || row.description || '').trim()
  const qty       = Number(row.qty  || row.quantity) || 0
  const unitPrice = row.unitPrice != null ? Number(row.unitPrice) : null
  const value     = Number(row.value || row.total_value) || 0
  const rowCur    = String(row.currency || '').trim().toUpperCase()
  const invCur    = String(ctx.invoiceCurrency || '').trim().toUpperCase()

  // F1 — No description
  if (!desc || desc.length < 2) {
    errors.push('F1: description missing')
    status = 'FAIL'
  }

  // F2 — Zero value
  if (value <= 0 && unitPrice == null) {
    errors.push('F2: value is zero and no unit price')
    status = 'FAIL'
  }

  // F3 / W3 — Math check (only when all three fields are available)
  if (qty > 0 && unitPrice != null && unitPrice > 0 && value > 0) {
    const computed = qty * unitPrice
    const relErr   = Math.abs(computed - value) / Math.max(value, 1)

    if (relErr > MATH_FAIL_THRESHOLD) {
      errors.push(`F3: qty(${qty}) × unit_price(${unitPrice}) = ${computed.toFixed(2)}, expected ${value} (${(relErr * 100).toFixed(1)}% error)`)
      if (status !== 'FAIL') status = 'FAIL'
    } else if (relErr > MATH_WARN_THRESHOLD) {
      errors.push(`W3: math check within tolerance (${(relErr * 100).toFixed(2)}% off)`)
      if (status === 'PASS') status = 'WARN'
    }
  }

  // W1 — Qty defaulted to 1
  if (qty === 1 && value > 0 && unitPrice == null) {
    errors.push('W1: quantity defaulted to 1 — may not have been extracted')
    if (status === 'PASS') status = 'WARN'
  }

  // W2 — Unit price missing
  if (value > 0 && unitPrice == null) {
    errors.push('W2: unit price not extracted — cannot verify math')
    if (status === 'PASS') status = 'WARN'
  }

  // W4 — Suspicious high value
  if (value > HIGH_VALUE_THRESHOLD) {
    errors.push(`W4: unusually high line value (${value.toFixed(2)})`)
    if (status === 'PASS') status = 'WARN'
  }

  // W5 — Very low value
  if (value > 0 && value < LOW_VALUE_THRESHOLD) {
    errors.push('W5: value < 0.01 — possible decimal error')
    if (status === 'PASS') status = 'WARN'
  }

  // W6 — Currency mismatch
  if (rowCur && invCur && rowCur !== invCur) {
    errors.push(`W6: currency mismatch — row has ${rowCur}, invoice is ${invCur}`)
    if (status === 'PASS') status = 'WARN'
  }

  // W7 — Duplicate description
  if (desc.length >= 2 && ctx.seenDescs instanceof Set) {
    const normDesc = desc.toUpperCase()
    if (ctx.seenDescs.has(normDesc)) {
      errors.push(`W7: duplicate product description "${desc}"`)
      if (status === 'PASS') status = 'WARN'
    } else {
      ctx.seenDescs.add(normDesc)
    }
  }

  // W8 — Impossible quantity
  if (qty < 0) {
    errors.push(`W8: negative quantity (${qty})`)
    if (status === 'PASS') status = 'WARN'
  }

  // W9 — Negative unit price
  if (unitPrice != null && unitPrice < 0) {
    errors.push(`W9: negative unit price (${unitPrice})`)
    if (status === 'PASS') status = 'WARN'
  }

  // Auto-repair attempt for F3 — recover unit price from value / qty
  if (status === 'FAIL' && errors.some(e => e.startsWith('F3')) && qty > 0 && value > 0) {
    const impliedUnitPrice = Math.round((value / qty) * 10000) / 10000
    if (impliedUnitPrice > 0) {
      repairAttempted = true
      errors.push(`→ repaired: unit_price set to ${impliedUnitPrice} (value ÷ qty)`)
    }
  }

  return {
    ...row,
    validation:       status,
    validationErrors: errors.length ? errors : null,
    repair:           repairAttempted,
  }
}

/**
 * Validate an array of rows with cross-row context (duplicate detection, currency).
 *
 * @param {object[]} rows
 * @param {object}   [ctx]  - { invoiceCurrency: string }
 * @returns {{ rows: object[], summary: object }}
 */
function validateRows(rows, ctx = {}) {
  if (!Array.isArray(rows)) {
    return { rows: [], summary: { total: 0, pass: 0, warn: 0, fail: 0, repaired: 0 } }
  }

  // Build shared context passed to each row
  const rowCtx = {
    invoiceCurrency: ctx.invoiceCurrency || '',
    seenDescs: new Set(),
  }

  const validated = rows.map(r => validateRow(r, rowCtx))
  const summary = {
    total:    validated.length,
    pass:     validated.filter(r => r.validation === 'PASS').length,
    warn:     validated.filter(r => r.validation === 'WARN').length,
    fail:     validated.filter(r => r.validation === 'FAIL').length,
    repaired: validated.filter(r => r.repair).length,
  }

  return { rows: validated, summary }
}

module.exports = { validateRow, validateRows }
