'use strict'
/**
 * Likely route into Zimbabwe, read from invoice text — a SUGGESTION for the BOE page, never applied silently.
 *
 * Zimbabwe is landlocked: sea cargo lands at a regional port and crosses the border by road or rail.
 * The declaration carries ONE mode — the mode of transport at the border (ASYCUDA Road 30 / Rail 20 /
 * Air 40) — while the route (e.g. Sea → Beira → Road) is what tells the valuation the main carriage
 * was by sea. The corridor table below is the usual practice, not a rule: the user confirms or changes it.
 */

// gateway: usual Zimbabwe port of entry (must be one of the BOE page's ports), mode at the border,
// legs of the journey, and how sure the corridor is (high = the normal route; check = several routes are common).
const GATEWAYS = [
  { key: 'beira',      re: /\bbeira\b/i,                     name: 'Beira',          country: 'MZ', port: 'Forbes (Mutare)', border: 'Road', alt: 'Rail', legs: ['Sea', 'Road'], corridor: 'Beira corridor',        confidence: 'high' },
  { key: 'durban',     re: /\bdurban\b/i,                    name: 'Durban',         country: 'ZA', port: 'Beitbridge',      border: 'Road', alt: 'Rail', legs: ['Sea', 'Road'], corridor: 'North–South corridor',  confidence: 'high' },
  { key: 'maputo',     re: /\bmaputo\b/i,                    name: 'Maputo',         country: 'MZ', port: 'Beitbridge',      border: 'Road', alt: 'Rail', legs: ['Sea', 'Road'], corridor: 'Maputo corridor',       confidence: 'check' },
  { key: 'walvis',     re: /\bwalvis\s*bay\b/i,              name: 'Walvis Bay',     country: 'NA', port: 'Victoria Falls',  border: 'Road', alt: null,   legs: ['Sea', 'Road'], corridor: 'Trans-Caprivi corridor', confidence: 'check' },
  { key: 'dar',        re: /\bdar[\s-]*es[\s-]*salaam\b/i,  name: 'Dar es Salaam',  country: 'TZ', port: 'Chirundu',        border: 'Road', alt: null,   legs: ['Sea', 'Road'], corridor: 'Dar es Salaam corridor', confidence: 'check' },
  { key: 'jhb', inland: true,        re: /\b(johannesburg|jhb|gauteng|pretoria)\b/i, name: 'Johannesburg', country: 'ZA', port: 'Beitbridge', border: 'Road', alt: 'Rail', legs: ['Road'], corridor: 'North–South corridor', confidence: 'high' },
  { key: 'lusaka', inland: true,     re: /\blusaka\b/i,                    name: 'Lusaka',         country: 'ZM', port: 'Chirundu',        border: 'Road', alt: null,   legs: ['Road'],        corridor: 'Zambia',                confidence: 'high' },
  { key: 'botswana', inland: true,   re: /\b(gaborone|francistown)\b/i,    name: 'Botswana',       country: 'BW', port: 'Plumtree',        border: 'Road', alt: 'Rail', legs: ['Road'],        corridor: 'Botswana',              confidence: 'high' },
]

// Where a gateway is most likely to be named as the destination / discharge point
const LABELLED = /(port\s+of\s+discharge|discharge\s+port|\bpod\b|port\s+of\s+destination|destination(\s+port)?|final\s+destination|place\s+of\s+delivery|deliver(y|ed)?(\s+to)?\s*:|dispatch(ed)?\s+from|shipped\s+from|\bfrom\b|\bvia\b|transship?ment|\bto\b|目的港|卸货港)/i
// Party address / contact lines: a city there is where someone IS, not the route the goods take
const ADDRESS = /\b(tel|fax|phone|mobile|e-?mail|plot|shop|unit|block|stand|p\.?\s?o\.?\s*box|box\s+\d|street|st\.|road|rd\.|avenue|ave|drive|industrial|private\s+bag|pty|ltd|limited|\(pvt\))\b/i
const AIR = /\b(air\s*way\s*bill|airway\s*bill|\bawb\b|by\s+air|air\s+freight|airfreight|air\s+cargo)\b/i
const SEA = /\b(bill\s+of\s+lading|\bb\/l\b|container\s*(no|number)?|vessel|voyage|port\s+of\s+loading|\bpol\b|\bteu\b|\b[A-Z]{4}\d{7}\b|海运|集装箱)/i

/**
 * @param {string} text            invoice / packing-list text
 * @param {{ incotermMatch?: string }} [hint]  the line the Incoterm was read from ("CIF to Beira")
 * @returns {null | { gateway, country, portOfEntry, borderMode, altBorderMode, legs, corridor, confidence, reason }}
 */
function suggestRoute(text, hint = {}) {
  const t = String(text || '')
  if (!t.trim()) return null
  const lines = t.split(/\r?\n/)
  const find = s => GATEWAYS.find(g => g.re.test(s))

  let g = null, reason = ''
  // 1. the Incoterm's named place ("CIF to Beira"); 2. a labelled destination / discharge / via line;
  // 3. a seaport named anywhere except in an address. Inland cities (Gaborone, Lusaka, Johannesburg) only
  //    count from 1 or 2 — they are usually just where the supplier or buyer is.
  if (hint.incotermMatch && (g = find(hint.incotermMatch))) reason = `Incoterm place: "${hint.incotermMatch.trim().slice(-60)}"`
  if (!g) for (const l of lines) if (LABELLED.test(l) && !ADDRESS.test(l) && (g = find(l))) { reason = `"${l.trim().slice(0, 80)}"`; break }
  if (!g) for (const l of lines) {
    if (ADDRESS.test(l)) continue
    const hit = find(l)
    if (hit && !hit.inland) { g = hit; reason = `mentions ${g.name}: "${l.trim().slice(0, 80)}"`; break }
  }

  if (g) {
    return {
      gateway: g.name, country: g.country, portOfEntry: g.port, borderMode: g.border, altBorderMode: g.alt,
      legs: g.legs, corridor: g.corridor, confidence: g.confidence, reason,
      seaEvidence: g.legs.includes('Sea') ? SEA.test(t) : false,
    }
  }
  if (AIR.test(t)) {
    return { gateway: null, country: null, portOfEntry: null, borderMode: 'Air', altBorderMode: null, legs: ['Air'],
             corridor: null, confidence: 'check', reason: 'air waybill / air freight mentioned — choose the airport', seaEvidence: false }
  }
  return null
}

module.exports = { suggestRoute, GATEWAYS }
