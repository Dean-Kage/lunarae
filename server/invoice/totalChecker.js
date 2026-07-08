'use strict'

/**
 * server/invoice/totalChecker.js
 * Validates computed row totals against the declared invoice total.
 * Returns: { match, computed, declared, variance, repaired, wasRepaired, warning }
 */

/**
 * Check row totals against the declared invoice total.
 * Attempts to repair small discrepancies by scaling all row values.
 *
 * @param {Array}       rows          Parsed invoice rows (each has .value)
 * @param {number|null} invoiceTotal  Declared invoice total (null if not found)
 * @returns {{ match, computed, declared, variance, repaired, wasRepaired, warning }}
 */
function checkTotals(rows, invoiceTotal) {
  const computed = rows.reduce((sum, r) => {
    const v = (r && r.value != null) ? Number(r.value) : 0
    return sum + (isNaN(v) ? 0 : v)
  }, 0)

  // No declared total — nothing to check
  if (invoiceTotal == null) {
    return {
      match: null,
      computed: Math.round(computed * 100) / 100,
      declared: null,
      variance: null,
      repaired: null,
      wasRepaired: false,
      warning: null,
    }
  }

  const declared  = Number(invoiceTotal)
  const denom     = Math.max(Math.abs(declared), 1)
  const variance  = Math.abs(computed - declared) / denom

  // Exact match (within 1%)
  if (variance <= 0.01) {
    return {
      match: true,
      computed: Math.round(computed * 100) / 100,
      declared,
      variance: Math.round(variance * 10000) / 10000,
      repaired: null,
      wasRepaired: false,
      warning: null,
    }
  }

  // Small discrepancy (1–10%) — attempt repair by scaling row values
  if (variance <= 0.10) {
    const scale   = declared / (computed || 1)
    const repaired = rows.map(r => {
      if (r == null) return r
      const v = (r.value != null && !isNaN(Number(r.value))) ? r.value : null
      return {
        ...r,
        value: v != null ? Math.round(v * scale * 100) / 100 : v,
        total_value: v != null ? Math.round(v * scale * 100) / 100 : v,
      }
    })

    return {
      match: true,
      computed: Math.round(computed * 100) / 100,
      declared,
      variance: Math.round(variance * 10000) / 10000,
      repaired,
      wasRepaired: true,
      warning: `Small totals discrepancy (${(variance * 100).toFixed(2)}%) — row values scaled to match declared total`,
    }
  }

  // Large discrepancy (>10%) — cannot repair
  return {
    match: false,
    computed: Math.round(computed * 100) / 100,
    declared,
    variance: Math.round(variance * 10000) / 10000,
    repaired: null,
    wasRepaired: false,
    warning: `Totals mismatch: computed $${computed.toFixed(2)} vs declared $${declared.toFixed(2)}`,
  }
}

module.exports = { checkTotals }
