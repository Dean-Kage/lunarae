'use strict'
/**
 * Ports of entry and shipment file references.
 *
 * Reference format (owner decision 2026-11-25):  SI + port code + YYYY + MM + NNN
 *   e.g. first Forbes file in Nov 2026  → SIFB202611001
 *        first Beitbridge file that month → SIBB202611001  (each port counts on its own)
 * The running number restarts every month and is separate for every company.
 *
 * Only the codes the owner has confirmed are built in. Companies add their other
 * ports (code + name) in the app; we do not invent ZIMRA office codes.
 */

const DEFAULT_PORTS = Object.freeze([
  { code: 'BB', name: 'Beitbridge' },
  { code: 'FB', name: 'Forbes (Mutare)' },
])

const PORT_CODE = /^[A-Z]{2,4}$/
const REF_PREFIX = 'SI'

/** Transport document by mode of transport. */
const TRANSPORT_DOCS = Object.freeze({
  sea:  { type: 'bill_of_lading', label: 'Bill of Lading number' },
  air:  { type: 'air_waybill',    label: 'Air Waybill number' },
  road: { type: 'road_manifest',  label: 'Road Manifest number' },
  rail: { type: 'rail_note',      label: 'Rail Note number' },
})

/** Documents that can be attached to a shipment file. */
const DOC_TYPES = Object.freeze({
  commercial_invoice:     'Commercial invoice',
  packing_list:           'Packing list',
  transport_document:     'Transport document (B/L, AWB, manifest, rail note)',
  certificate_of_origin:  'Certificate of origin',
  permit_licence:         'Permit / licence',
  insurance:              'Insurance certificate',
  boe:                    'Bill of Entry',
  other:                  'Other',
})

/** Year+month in Zimbabwe time (UTC+2), so a file opened late on the last day of the month counts in that month. */
function periodOf(date) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Harare', year: 'numeric', month: '2-digit' }).formatToParts(date)
  const y = parts.find(p => p.type === 'year').value
  const m = parts.find(p => p.type === 'month').value
  return `${y}${m}`
}

function formatReference(code, period, n) {
  return `${REF_PREFIX}${code}${period}${String(n).padStart(3, '0')}`
}

/** Merge built-in defaults with the company's own list (company entries win on the same code). */
function mergePorts(custom = []) {
  const map = new Map(DEFAULT_PORTS.map(p => [p.code, { ...p, builtin: true, active: true }]))
  for (const p of custom) map.set(p.code, { code: p.code, name: p.name, builtin: map.has(p.code), active: p.active === undefined ? true : !!Number(p.active) })
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
}

module.exports = { DEFAULT_PORTS, PORT_CODE, REF_PREFIX, TRANSPORT_DOCS, DOC_TYPES, periodOf, formatReference, mergePorts }
