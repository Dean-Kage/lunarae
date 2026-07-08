'use strict'

/**
 * server/invoice/readinessScore.js
 *
 * Generates a 0–100 Customs Readiness Score for a parsed invoice.
 *
 * Components (weighted):
 *   invoiceCompleteness  (25) — fraction of rows with all required fields
 *   supplierConfidence   (15) — from stored learning profile
 *   hsConfidence         (15) — fraction of rows with HS codes
 *   parseConfidence      (15) — parser-reported confidence
 *   validationScore      (15) — PASS/WARN/FAIL distribution
 *   ocrConfidence        (10) — extraction confidence (OCR quality)
 *   dutyCoverage         ( 5) — fraction with duty rate assigned
 *
 * Score bands:
 *   80–100  🟢  Ready for BOE
 *   60–79   🟡  Review Required
 *    0–59   🔴  High Risk
 */

const WEIGHTS = {
  invoiceCompleteness: 25,
  supplierConfidence:  15,
  hsConfidence:        15,
  parseConfidence:     15,
  validationScore:     15,
  ocrConfidence:       10,
  dutyCoverage:         5,
}

/**
 * @param {object} params
 * @param {object[]} params.rows              - Validated rows
 * @param {object}   params.extractionResult  - { confidence, method }
 * @param {object}   params.parseResult       - { parseConfidence }
 * @param {object}   params.validationSummary - { total, pass, warn, fail }
 * @param {object}   [params.supplierProfile] - { confidence, successCount }
 * @param {object}   [params.totalsResult]    - { match, variance }
 * @returns {{ score: number, band: string, label: string, components: object, flags: string[] }}
 */
function calcReadinessScore({
  rows             = [],
  extractionResult = {},
  parseResult      = {},
  validationSummary = { total: 0, pass: 0, warn: 0, fail: 0 },
  supplierProfile  = null,
  totalsResult     = {},
}) {
  const flags = []
  const n = rows.length

  // ── Invoice Completeness ─────────────────────────────────────────────────
  // A complete row has: description, value, and at least one of qty/unitPrice
  let completeRows = 0
  if (n > 0) {
    for (const r of rows) {
      const hasDesc  = String(r.desc || r.description || '').trim().length >= 2
      const hasValue = (r.value || r.total_value || 0) > 0
      const hasQty   = (r.qty  || r.quantity   || 0) > 0
      const hasPrice = r.unitPrice != null && r.unitPrice > 0
      if (hasDesc && hasValue && (hasQty || hasPrice)) completeRows++
    }
  }
  const invoiceCompleteness = n > 0 ? completeRows / n : 0
  if (invoiceCompleteness < 0.5) flags.push('More than half of rows are incomplete')

  // ── Supplier Confidence ───────────────────────────────────────────────────
  let supplierRaw = 50   // neutral prior
  if (supplierProfile) {
    const learned  = Number(supplierProfile.confidence || 0)
    const count    = Number(supplierProfile.successCount || 0)
    const boost    = Math.min(20, count * 2)   // up to +20 for repeat suppliers
    supplierRaw = Math.min(100, learned + boost)
  } else {
    flags.push('Unknown supplier — no learning profile')
  }
  const supplierConfidence = supplierRaw / 100

  // ── HS Code Confidence ────────────────────────────────────────────────────
  let hsRows = 0
  if (n > 0) {
    for (const r of rows) {
      if (r.hs_code || r.hs) hsRows++
    }
  }
  const hsConfidence = n > 0 ? hsRows / n : 0
  if (hsConfidence < 0.5) flags.push('More than half of rows are missing HS codes')
  if (hsConfidence === 0)  flags.push('No HS codes detected in this invoice')

  // ── Parse Confidence ──────────────────────────────────────────────────────
  const parseConf = Math.min(100, Math.max(0, Number(parseResult.parseConfidence || parseResult.confidence || 50)))
  const parseConfidence = parseConf / 100
  if (parseConf < 50) flags.push('Low parser confidence — manual verification recommended')

  // ── Validation Score ──────────────────────────────────────────────────────
  const { total = 0, pass = 0, warn = 0, fail = 0 } = validationSummary
  let validationRaw = 0
  if (total > 0) {
    // PASS = 100%, WARN = 60%, FAIL = 0%
    validationRaw = (pass * 1.0 + warn * 0.6 + fail * 0.0) / total
  } else {
    validationRaw = 0.5  // no rows — neutral
  }
  if (fail > 0)     flags.push(`${fail} row(s) failed validation`)
  if (warn > total * 0.3 && total > 0) flags.push('High proportion of warnings — review advised')

  // Totals mismatch penalty
  if (totalsResult.match === false) {
    const pen = Math.min(0.3, (totalsResult.variance || 0))
    validationRaw = Math.max(0, validationRaw - pen)
    flags.push(`Invoice total mismatch: ${((totalsResult.variance || 0) * 100).toFixed(1)}% variance`)
  }

  // ── OCR Confidence ────────────────────────────────────────────────────────
  const ocrRaw = Number(extractionResult.confidence || 0)
  const ocrConfidence = ocrRaw > 0 ? Math.min(100, ocrRaw) / 100 : 0.8   // non-OCR → assume 80%
  if (extractionResult.method && extractionResult.method.includes('ocr') && ocrRaw < 60) {
    flags.push('Low OCR confidence — scanned image may need re-scanning')
  }

  // ── Duty Coverage ─────────────────────────────────────────────────────────
  // We don't have duty rates yet in the row; use HS presence as proxy
  const dutyCoverage = hsConfidence   // same fraction as HS coverage

  // ── Weighted Score ────────────────────────────────────────────────────────
  const components = {
    invoiceCompleteness: Math.round(invoiceCompleteness * 100),
    supplierConfidence:  Math.round(supplierRaw),
    hsConfidence:        Math.round(hsConfidence * 100),
    parseConfidence:     parseConf,
    validationScore:     Math.round(validationRaw * 100),
    ocrConfidence:       Math.round(ocrConfidence * 100),
    dutyCoverage:        Math.round(dutyCoverage * 100),
  }

  const raw =
    invoiceCompleteness * WEIGHTS.invoiceCompleteness +
    supplierConfidence  * WEIGHTS.supplierConfidence  +
    hsConfidence        * WEIGHTS.hsConfidence        +
    parseConfidence     * WEIGHTS.parseConfidence     +
    validationRaw       * WEIGHTS.validationScore     +
    ocrConfidence       * WEIGHTS.ocrConfidence       +
    dutyCoverage        * WEIGHTS.dutyCoverage

  const score = Math.round(Math.min(100, Math.max(0, raw)))

  let band, label
  if (score >= 80) {
    band  = 'READY'
    label = 'Ready for BOE'
  } else if (score >= 60) {
    band  = 'REVIEW'
    label = 'Review Required'
  } else {
    band  = 'HIGH_RISK'
    label = 'High Risk — Do Not Submit'
  }

  return { score, band, label, components, weights: WEIGHTS, flags }
}

module.exports = { calcReadinessScore }
