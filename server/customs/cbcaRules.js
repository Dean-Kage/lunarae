'use strict'
/**
 * SI 35 of 2024 CBCA rules — the single source for both engines (customs/cbcaEngine.js and
 * customs-engine/services/cbcaService.js). Data: data/controls/zw_cbca.json
 * (built by scripts/cbca/build_cbca.js).
 */
const CBCA = require('../../data/controls/zw_cbca.json')

const norm = s => String(s || '').replace(/\D/g, '')

/** @returns {{status:'always'|'fob_over_1000'|'none', schedule:string|null, entry:string|null, excluded:boolean}} */
function cbcaStatus(hsCode) {
  const code = norm(hsCode)
  if (!code) return { status: 'none', schedule: null, entry: null, excluded: false }
  const first = CBCA.first_schedule.find(p => code.startsWith(p))
  if (first) return { status: 'always', schedule: 'First Schedule', entry: first, excluded: false }
  if (CBCA.excluded.includes(code)) return { status: 'none', schedule: null, entry: null, excluded: true }
  // longest matching Fourth-Schedule entry
  const fourth = CBCA.fourth_schedule.filter(p => code.startsWith(p)).sort((a, b) => b.length - a.length)[0]
  if (fourth) return { status: 'fob_over_1000', schedule: 'Fourth Schedule', entry: fourth, excluded: false }
  return { status: 'none', schedule: null, entry: null, excluded: false }
}

/** SI 35 s5: FOB value of MORE than US$1 000 */
function cbcaTriggered(hsCode, fob) {
  const s = cbcaStatus(hsCode)
  if (s.status === 'always') return true
  return s.status === 'fob_over_1000' && typeof fob === 'number' && fob > CBCA.meta.threshold.amount
}

function isExemptImporter(importerType) {
  const t = String(importerType || '').toLowerCase().replace(/[\s-]+/g, '_')
  return ['diplomatic', 'diplomatic_mission', 'embassy', 'consulate', 'high_commission', 'un', 'united_nations', 'un_organisation', 'un_organization'].includes(t)
}

module.exports = { cbcaStatus, cbcaTriggered, isExemptImporter, CBCA, THRESHOLD: CBCA.meta.threshold.amount, SI: CBCA.meta.instrument }
