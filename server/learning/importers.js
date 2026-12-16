'use strict'
/**
 * Reads past declarations into (description, HS code, origin) precedents.
 *
 *   ASYCUDA XML  — ASYCUDA World SAD export (<Item><Tarification><HScode><Commodity_code> +
 *                  <Goods_description><Commercial_Description>) and WCO-style declarations
 *                  (<GovernmentAgencyGoodsItem><Commodity><Classification><ID>). Any element that
 *                  holds both an HS code and a goods description is taken as one line.
 *   Excel / CSV  — any sheet with a description column and an HS/tariff-code column (header
 *                  row found automatically in the first 20 rows).
 *
 * Only description, HS code and origin are kept — importer/exporter names, values and BOE numbers
 * are dropped. Codes are checked against the SI 203/2022 tariff book.
 */
const BOOK = require('../../data/tariff/zw_tariff.json').lines

const HS_KEYS   = ['Commodity_code', 'CommodityCode', 'Commodity_Code', 'TariffCode', 'Tariff_code', 'TariffNumber', 'HSCode', 'HS_code', 'HsCode', 'HS_Code', 'Hs_code']
const DESC_KEYS = ['Commercial_Description', 'Description_of_goods', 'GoodsDescription', 'Goods_description_text', 'CommodityDescription', 'Description']
const ORIGIN_KEYS = ['Country_of_origin_code', 'OriginCountryCode', 'CountryOfOriginCode', 'Origin_country_code']

const GENERIC = /^(see (attached )?invoice|as per invoice|various|assorted( goods)?|general (cargo|goods)|goods|merchandise|sundries|samples?|personal effects|parts|spares|misc(ellaneous)?)\.?$/i

const textOf = v => {
  if (v == null) return ''
  if (typeof v === 'object') return v['#text'] != null ? String(v['#text']) : ''
  return String(v)
}

/** Validates one raw record. Returns { record } or { reason }. */
function clean({ description, hsCode, origin }) {
  const desc = String(description || '').replace(/\s+/g, ' ').trim().slice(0, 500)
  const code = String(hsCode || '').replace(/\D/g, '')
  if (desc.length < 3 || /^[\d\W]+$/.test(desc)) return { reason: 'no usable description' }
  if (GENERIC.test(desc)) return { reason: 'generic description (e.g. "as per invoice")' }
  if (code.length < 8) return { reason: 'HS code shorter than 8 digits' }
  const hs = code.slice(0, 8)
  const o = String(origin || '').trim().toUpperCase()
  return { record: { description: desc, hsCode: hs, inTariffBook: !!BOOK[hs], origin: /^[A-Z]{2}$/.test(o) ? o : null } }
}

// ── XML ──────────────────────────────────────────────────────────────────────
function findKey(node, keys, depth) {
  if (!node || typeof node !== 'object' || depth < 0) return null
  for (const k of keys) if (node[k] != null && typeof node[k] !== 'object' && String(node[k]).trim()) return String(node[k])
  for (const k of keys) if (node[k] && typeof node[k] === 'object' && node[k]['#text'] != null) return textOf(node[k])
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('@_')) continue
    for (const child of Array.isArray(v) ? v : [v]) {
      const r = findKey(child, keys, depth - 1)
      if (r) return r
    }
  }
  return null
}
/** WCO style: <Classification><ID>…</ID></Classification> */
function wcoClassification(node, depth) {
  if (!node || typeof node !== 'object' || depth < 0) return null
  if (node.Classification) {
    for (const c of Array.isArray(node.Classification) ? node.Classification : [node.Classification]) {
      const id = textOf(c && c.ID)
      if (/^\d{6,10}$/.test(id.replace(/\D/g, '')) && id.replace(/\D/g, '').length >= 8) return id
    }
  }
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('@_')) continue
    for (const child of Array.isArray(v) ? v : [v]) { const r = wcoClassification(child, depth - 1); if (r) return r }
  }
  return null
}

function parseXml(buffer) {
  const { XMLParser } = require('fast-xml-parser')
  const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, processEntities: false })
  const root = parser.parse(buffer.toString('utf8'))
  const raws = []
  const walk = node => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(walk); return }
    const hs = findKey(node, HS_KEYS, 3) || wcoClassification(node, 2)
    const desc = findKey(node, DESC_KEYS, 2)
    // an item: holds both, and no single child holds both (so we take the innermost element)
    if (hs && desc) {
      const childHolds = Object.entries(node).some(([k, v]) => !k.startsWith('@_') && (Array.isArray(v) ? v : [v])
        .some(c => c && typeof c === 'object' && (findKey(c, HS_KEYS, 3) || wcoClassification(c, 2)) && findKey(c, DESC_KEYS, 2)))
      if (!childHolds) { raws.push({ description: desc, hsCode: hs, origin: findKey(node, ORIGIN_KEYS, 2) }); return }
    }
    for (const [k, v] of Object.entries(node)) if (!k.startsWith('@_')) walk(v)
  }
  walk(root)
  return raws
}

// ── Excel / CSV ──────────────────────────────────────────────────────────────
const DESC_HEAD = /desc|goods|commodity name|item name|product|particulars|article/i
const HS_HEAD   = /\bhs\b|h\.s|tariff|commodity code|hs ?code|classification|heading/i
const ORIGIN_HEAD = /origin/i

function parseSheet(buffer) {
  const XLSX = require('xlsx')
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false })
  const raws = []
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' })
    let head = -1, dCol = -1, hCol = -1, oCol = -1
    for (let r = 0; r < Math.min(rows.length, 20) && head < 0; r++) {
      const cells = rows[r].map(c => String(c || '').trim())
      const h = cells.findIndex(c => HS_HEAD.test(c) && !DESC_HEAD.test(c))
      const d = cells.findIndex((c, i) => i !== h && DESC_HEAD.test(c))
      if (h >= 0 && d >= 0) { head = r; hCol = h; dCol = d; oCol = cells.findIndex(c => ORIGIN_HEAD.test(c)) }
    }
    if (head < 0) continue
    for (const row of rows.slice(head + 1)) {
      if (!row[dCol] && !row[hCol]) continue
      raws.push({ description: row[dCol], hsCode: row[hCol], origin: oCol >= 0 ? row[oCol] : null })
    }
  }
  return raws
}

/**
 * @param {{name:string, buffer:Buffer}} file
 * @returns {{ records: object[], rejected: Record<string, number>, read: number, format: string, error?: string }}
 */
function parseFile({ name, buffer }) {
  const ext = String(name || '').toLowerCase().split('.').pop()
  let raws, format
  try {
    if (ext === 'xml') { format = 'asycuda_xml'; raws = parseXml(buffer) }
    else if (['xlsx', 'xls', 'csv'].includes(ext)) { format = 'worksheet'; raws = parseSheet(buffer) }
    else return { records: [], rejected: {}, read: 0, format: 'unsupported', error: `Unsupported file type .${ext} (use .xml, .xlsx, .xls or .csv)` }
  } catch (e) {
    return { records: [], rejected: {}, read: 0, format: format || ext, error: `Could not read ${name}: ${e.message}` }
  }
  const records = [], rejected = {}
  for (const r of raws) {
    const c = clean({ description: textOf(r.description) || r.description, hsCode: textOf(r.hsCode) || r.hsCode, origin: textOf(r.origin) || r.origin })
    if (c.record) records.push(c.record); else rejected[c.reason] = (rejected[c.reason] || 0) + 1
  }
  if (!raws.length) return { records, rejected, read: 0, format, error: `No declaration lines found in ${name} (need a goods description and an HS code per line)` }
  return { records, rejected, read: raws.length, format }
}

module.exports = { parseFile, parseXml, parseSheet, clean }
