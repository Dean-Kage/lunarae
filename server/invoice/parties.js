'use strict'
/**
 * Exporter and importer (consignee) from invoice text — local, no AI.
 *
 * Reads labelled blocks such as
 *     EXPORTER                         CONSIGNEE
 *     CERTAIN HARVEST LIMITED          LUZERN ENTERPRISES PRIVATE LIMITED   INVOICE NO: PX80415
 *     NO.1205 FUTIAN ROAD … CHINA      28 JOSAIH CHINAMANO ROAD … BULAWAYO, ZIMBABWE
 * and "Shipper: ABC Ltd" on one line. Only what is printed is returned; a party without a label
 * is left empty for the user to type in. Country comes from the address, when one is named.
 */

// Strongest label first: an "importer"/"consignee" block beats "bill to"/"ship to".
const EXPORTER_LABELS = [
  'exporter', 'shipper', 'consignor', 'seller', 'supplier', 'vendor', 'manufacturer', 'sold by', 'beneficiary',
  '发货人', '出口商', '卖方', '供应商', '发货单位',
]
const IMPORTER_LABELS = [
  'importer', 'consignee', 'buyer', 'sold to', 'bill to', 'billed to', 'invoice to', 'messrs', 'customer', 'ship to',
  '收货人', '进口商', '买方', '客户',
]
const NOT_A_PARTY = /^(notify(\s+party)?|forwarder|agent|bank|carrier)\b/i

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const labelRe = labels => new RegExp(
  `^\\s*(?:the\\s+)?(${labels.map(esc).join('|')})(?:\\s*(?:\\/|&|and)\\s*[a-z]+)?\\s*(?:\\(s\\)|name|details|information|info)?\\s*(?:[:：\\-–]|\\s{2,}|$)\\s*(.*)$`, 'i')
const EXP_RE = labelRe(EXPORTER_LABELS)
const IMP_RE = labelRe(IMPORTER_LABELS)

// Lines inside a party block that are not its name or address
const NOISE = /^(date|dated|tel|tel\.|telephone|phone|mobile|cell|fax|e-?mail|email|web|website|www\.|attn|attention|contact|vat|tin|bp\s*no|invoice|inv\b|inv\.|no\.?\s*[:：]|container|p\.?\s?o\.?\b|order|ref|reference|page|bank|account|swift|iban|cif\b|fob\b|terms?)\b/i
const STOP = /^(no\.?(?=\s|$)|item|items|description|qty|quantity|unit|amount|total|marks|s\/n|sr\.?|hs\b|invoice\b|commercial invoice|packing list|proforma)/i

// Cut a merged second column: "LUZERN ENTERPRISES LIMITED  INVOICE NO:PX80415" → "LUZERN ENTERPRISES LIMITED"
function firstColumn(line) {
  const cut = line.search(/\s{2,}[A-Za-z一-鿿][A-Za-z.\/#一-鿿]*(?: [A-Za-z.\/#]+){0,3}\s*[:：]/)
  const s = cut > 0 ? line.slice(0, cut) : line
  return s.replace(/\s+/g, ' ').replace(/^(messrs\.?|m\/s\.?)\s+/i, '').replace(/[,;:\s]+$/, '').trim()
}

function plausibleName(s) {
  if (!s || s.length < 3 || s.length > 140) return false
  if (!/[A-Za-z一-鿿]{2}/.test(s)) return false
  if (NOISE.test(s) || STOP.test(s)) return false
  if (labelOf(s)) return false
  return true
}

function labelOf(line) {
  const t = line.trim()
  if (NOT_A_PARTY.test(t)) return null
  let m = t.match(IMP_RE); if (m) return { role: 'importer', label: m[1], rest: m[2] || '' }
  m = t.match(EXP_RE); if (m) return { role: 'exporter', label: m[1], rest: m[2] || '' }
  return null
}

// Country names → ISO code, from the runtime's own country list plus common invoice spellings
let COUNTRIES = null
function countries() {
  if (COUNTRIES) return COUNTRIES
  const out = []
  // withdrawn ISO codes Intl still names (RH = Rhodesia → "Zimbabwe", ZR = Zaire …)
  const RETIRED = new Set(['AN', 'BU', 'CS', 'DD', 'DY', 'FX', 'HV', 'NH', 'NT', 'QO', 'RH', 'SU', 'TP', 'UK', 'VD', 'YD', 'YU', 'ZR', 'EU', 'EZ', 'UN', 'XA', 'XB', 'XK', 'ZZ'])
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' })
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b)
      const name = dn.of(code)
      if (name && name !== code && !RETIRED.has(code) && !/unknown/i.test(name)) out.push([name.toLowerCase(), code])
    }
  } catch { /* Intl without region names: aliases only */ }
  const alias = {
    'p.r. china': 'CN', 'p.r.china': 'CN', 'prc': 'CN', 'china': 'CN', '中国': 'CN', 'hong kong': 'HK', 'uae': 'AE',
    'u.a.e': 'AE', 'dubai': 'AE', 'usa': 'US', 'u.s.a': 'US', 'united states': 'US', 'uk': 'GB', 'england': 'GB',
    'rsa': 'ZA', 'south africa': 'ZA', 'zimbabwe': 'ZW', 'mozambique': 'MZ', 'zambia': 'ZM', 'botswana': 'BW',
    'india': 'IN', 'turkey': 'TR', 'türkiye': 'TR', 'tanzania': 'TZ', 'malawi': 'MW', 'namibia': 'NA', 'korea': 'KR',
  }
  for (const [k, v] of Object.entries(alias)) out.push([k, v])
  // longest first, so "south africa" wins over "africa"-like fragments
  COUNTRIES = out.filter(([n]) => n.length >= 3 || /[一-鿿]/.test(n)).sort((x, y) => y[0].length - x[0].length)
  return COUNTRIES
}
function countryIn(text) {
  const t = ` ${String(text || '').toLowerCase()} `
  for (const [name, code] of countries()) {
    const re = /[一-鿿]/.test(name) ? new RegExp(esc(name)) : new RegExp(`(?<![a-z])${esc(name)}(?![a-z])`)
    if (re.test(t)) return code
  }
  return null
}

/**
 * @param {string} text  invoice text (as extracted or pasted)
 * @returns {{ exporter: Party|null, importer: Party|null }}
 *   Party = { name, address, country (ISO-2 or null), label (as printed), line (1-based) }
 */
function extractParties(text) {
  const lines = String(text || '').split(/\r?\n/).slice(0, 400)
  const found = { exporter: null, importer: null }
  const rank = (role, label) => (role === 'importer' ? IMPORTER_LABELS : EXPORTER_LABELS).indexOf(label.toLowerCase())

  for (let i = 0; i < lines.length; i++) {
    const hit = labelOf(lines[i])
    if (!hit) continue
    let name = plausibleName(firstColumn(hit.rest)) ? firstColumn(hit.rest) : ''
    const address = []
    let j = i + 1
    for (; j < lines.length && j <= i + 7; j++) {
      const raw = lines[j]
      if (!raw.trim()) { if (name) break; continue }
      if (labelOf(raw)) break
      const col = firstColumn(raw)
      if (STOP.test(col)) break
      if (NOISE.test(col) || !col) { if (address.length) break; continue }
      if (!name) { if (plausibleName(col)) name = col; continue }
      if (address.length >= 3) break
      address.push(col)
    }
    if (!name) continue
    const existing = found[hit.role]
    if (existing && rank(hit.role, existing.label) <= rank(hit.role, hit.label)) continue
    const addr = address.join(', ')
    found[hit.role] = { name, address: addr, country: countryIn(addr) || countryIn(name), label: hit.label, line: i + 1 }
  }
  return found
}

module.exports = { extractParties, countryIn }
