'use strict'
/**
 * Zimbabwe import VAT base — single source of truth for every calculation path.
 *
 * VTP (value for tax purposes) = VDP (CIF) + customs duty + excise duty; VAT = VTP × 15.5%.
 * Source: ZITA 2026 Customs & Excise Lesson 2, slide 31 ("VTP = VDP + Customs duty + excise
 * duty"), collected in terms of the VAT Act [Chapter 23:12] s6(1)(b).
 *
 * Surtax, the vehicle surcharge and presumptive tax are NOT in the base. Owner decision
 * 2026-12-14 ("remove surtax from VAT") reverses the 2026-11-21 rule that added surtax.
 * The `surtax` argument is accepted so existing callers keep working, and is ignored.
 *
 * Used by: customs-engine/services/customsEngine.js, processing/processingRoutes.js
 * (buildLineItem), routes/worksheets.js (re-pricing).
 */
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)

// eslint-disable-next-line no-unused-vars
function vatBase({ cif, duty, excise = 0, surtax = 0 }) {
  return num(cif) + num(duty) + num(excise)
}

module.exports = {
  vatBase,
  RULE: 'CIF + duty + excise (surtax excluded)',
  SOURCE: 'ZITA 2026 Customs & Excise Lesson 2, slide 31; VAT Act [Chapter 23:12] s6(1)(b)',
}
