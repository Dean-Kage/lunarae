/**
 * rbzParser.js — Financial Intelligence: RBZ PDF Rate Parser
 * ────────────────────────────────────────────────────────────
 * The Reserve Bank of Zimbabwe publishes official interbank rates as
 * daily PDF files at a predictable URL pattern:
 *
 *   https://www.rbz.co.zw/documents/Exchange_Rates/{YEAR}/{Month}/
 *     RATES_{DAY}_{MONTH_UPPER}_{YEAR}.pdf
 *
 * PDF text (extracted by pdf-parse) looks like:
 *
 *   CURRENCYINDICESBIDASKMID RATEBID RATEASK RATEMID RATE
 *   ZWGZWGZWG
 *   INTERBANK RATE
 *   USD111.0000                    26.126327.466126.7962
 *   ZAR 16.461116.468416.46475                0.59930.63030.6148
 *   GBP*1.34401.34441.34420                  35.113736.925436.0196
 *   ...
 *
 * Columns:  CURRENCY | USD-indices (BID/ASK/MID) | ZWG rates (BID/ASK/MID)
 * The large whitespace gap separates the two column groups.
 * ZWG rates always have exactly 4 decimal places (no spaces between them).
 *
 * Strategies (tried in order):
 *   1. PDF download for today and the 4 previous working days
 *   2. RBZ homepage HTML table fallback
 */

const axios = require('axios')

/* ── Month name tables for URL construction ──────────────── */
const MONTH_TITLE = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
]
const MONTH_UPPER = [
  'JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE',
  'JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER',
]

/* ── Currencies we store ─────────────────────────────────── */
const KNOWN_CURRENCIES = new Set([
  'USD','ZAR','GBP','EUR','BWP',
  'JPY','CNY','AUD','CHF','CAD',
  'NZD','INR','MYR','DKK','NOK',
  'SEK','HKD','SGD','AED',
])

/* ── URL helpers ─────────────────────────────────────────── */

/** Build the direct PDF URL for a given Date object. */
function buildPdfUrl(date) {
  const d    = new Date(date)
  const day  = d.getDate()           // no zero-padding (RBZ uses bare numbers)
  const yr   = d.getFullYear()
  const mon  = MONTH_TITLE[d.getMonth()]   // e.g. "July"
  const monU = MONTH_UPPER[d.getMonth()]   // e.g. "JULY"
  return `https://www.rbz.co.zw/documents/Exchange_Rates/${yr}/${mon}/RATES_${day}_${monU}_${yr}.pdf`
}

/** Return the last N weekday Dates going back from today. */
function recentWorkingDays(n = 5) {
  const out = []
  const d   = new Date()
  while (out.length < n) {
    const dow = d.getDay()
    if (dow !== 0 && dow !== 6) out.push(new Date(d))   // Mon–Fri
    d.setDate(d.getDate() - 1)
  }
  return out
}

/* ── PDF download ────────────────────────────────────────── */
async function downloadPdf(url) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 22000,
    maxRedirects: 3,
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; Lunarae-FI/1.0; +https://lunaraeai.inka.co.zw)',
      Accept: 'application/pdf,*/*',
    },
  })
  // RBZ returns 200 even for missing files sometimes — check Content-Type
  const ct = String(res.headers['content-type'] || '')
  if (!ct.includes('pdf') && res.data.byteLength < 5000) {
    throw new Error('Response does not appear to be a PDF')
  }
  return Buffer.from(res.data)
}

/* ── PDF text parser ─────────────────────────────────────── */

/**
 * Parse the plain text extracted from an RBZ interbank rate PDF.
 *
 * Key insight from real PDFs:
 *   - A large whitespace gap (4+ spaces) separates the USD-index columns
 *     from the ZWG rate columns on each currency row.
 *   - ZWG rates are always printed with exactly 4 decimal places and are
 *     directly concatenated with no separator.
 *   - Using the regex /\d+\.\d{4}/g on the right-hand segment extracts
 *     the three values (BID, ASK, MID) correctly.
 *
 * Example:
 *   "ZAR 16.461116.468416.46475                0.59930.63030.6148"
 *   → right segment: "0.59930.63030.6148"
 *   → /\d+\.\d{4}/g → ["0.5993", "0.6303", "0.6148"]  ✓
 */
function parseRbzPdfText(text) {
  const rates = []

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (line.length < 6) continue

    // Currency: 3 uppercase letters at the line start (may be followed by
    // *, /, space, OR a digit — e.g. "USD111.0000" where "1" is the index)
    const cMatch = line.match(/^([A-Z]{3})/)
    if (!cMatch) continue
    const currency = cMatch[1]
    if (!KNOWN_CURRENCIES.has(currency)) continue

    // Split on 4+ whitespace to isolate column groups
    const segments = line.split(/\s{4,}/)

    // Walk segments from the right to find the ZWG rate group:
    // it must contain at least 2 numbers with exactly 4 decimal places.
    let buy_rate = null, sell_rate = null, mid_rate = null

    for (let i = segments.length - 1; i >= 0; i--) {
      const seg  = segments[i].trim()
      const nums = (seg.match(/\d+\.\d{4}/g) || []).map(Number)
      if (nums.length >= 2) {
        buy_rate  = nums[0]
        sell_rate = nums[1]
        mid_rate  = nums.length >= 3
          ? nums[2]
          : parseFloat(((nums[0] + nums[1]) / 2).toFixed(6))
        break
      }
    }

    if (!buy_rate || buy_rate <= 0) continue

    if (!rates.find(r => r.currency === currency)) {
      rates.push({
        currency,
        buy_rate:  parseFloat(buy_rate.toFixed(6)),
        sell_rate: parseFloat((sell_rate || buy_rate).toFixed(6)),
        mid_rate:  parseFloat((mid_rate  || buy_rate).toFixed(6)),
      })
    }
  }

  return rates
}

/* ── HTML table fallback ─────────────────────────────────── */

const HTML_CURRENCY_MAP = {
  'US DOLLAR': 'USD', 'UNITED STATES DOLLAR': 'USD', 'USD': 'USD', 'US$': 'USD',
  'SA RAND': 'ZAR', 'SOUTH AFRICAN RAND': 'ZAR', 'ZAR': 'ZAR', 'RAND': 'ZAR',
  'BRITISH POUND': 'GBP', 'POUND STERLING': 'GBP', 'GBP': 'GBP',
  'EURO': 'EUR', 'EUR': 'EUR',
  'BOTSWANA PULA': 'BWP', 'BWP': 'BWP', 'PULA': 'BWP',
  'JAPANESE YEN': 'JPY', 'YEN': 'JPY', 'JPY': 'JPY',
  'CHINESE YUAN': 'CNY', 'YUAN': 'CNY', 'CNY': 'CNY', 'RENMINBI': 'CNY',
  'AUSTRALIAN DOLLAR': 'AUD', 'AUD': 'AUD',
  'SWISS FRANC': 'CHF', 'CHF': 'CHF',
  'CANADIAN DOLLAR': 'CAD', 'CAD': 'CAD',
}

function normCurrencyHtml(raw) {
  return HTML_CURRENCY_MAP[(raw || '').toUpperCase().replace(/\s+/g, ' ').trim()] || null
}

function parseNum(str) {
  const n = parseFloat(String(str || '').replace(/[^0-9.\-]/g, ''))
  return isNaN(n) || n <= 0 ? null : n
}

async function fetchHtml(url) {
  const res = await axios.get(url, {
    timeout: 15000, maxRedirects: 5,
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Lunarae-FI/1.0)', Accept: 'text/html,*/*' },
  })
  return String(res.data)
}

function parseHtmlTableRates(html) {
  const rates = []
  const trRe  = /<tr[^>]*>([\s\S]*?)<\/tr>/gi
  const tdRe  = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi
  let trM
  while ((trM = trRe.exec(html)) !== null) {
    const cells = []
    let tdM
    tdRe.lastIndex = 0
    while ((tdM = tdRe.exec(trM[1])) !== null) {
      cells.push(tdM[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim())
    }
    if (cells.length < 2) continue
    const currency = normCurrencyHtml(cells[0]) || normCurrencyHtml(cells[1])
    if (!currency) continue
    const nums = cells.slice(1).map(parseNum).filter(n => n !== null && n > 0 && n < 1e6)
    if (!nums.length) continue
    const buy_rate  = nums[0]
    const sell_rate = nums[1] || buy_rate
    const mid_rate  = nums[2] || (buy_rate + sell_rate) / 2
    if (!rates.find(r => r.currency === currency)) {
      rates.push({ currency, buy_rate, sell_rate, mid_rate })
    }
  }
  return rates
}

/* ── Main entry point ────────────────────────────────────── */

/**
 * Try PDF sources first (today + 4 previous working days),
 * then fall back to the RBZ homepage HTML table.
 *
 * Returns { rates, source, download_url, effective_date }
 */
async function fetchAndParse() {
  // pdf-parse is lazy-loaded to keep startup memory low
  const pdfParse = require('pdf-parse')

  // Strategy 1 — direct PDF download from RBZ documents server
  const workdays = recentWorkingDays(5)
  for (const date of workdays) {
    const url     = buildPdfUrl(date)
    const dateStr = date.toISOString().split('T')[0]
    try {
      console.log(`[RBZ Parser] Downloading PDF: ${url}`)
      const buf    = await downloadPdf(url)
      const { text } = await pdfParse(buf)
      const rates  = parseRbzPdfText(text)

      if (rates.length > 0) {
        console.log(`[RBZ Parser] PDF success: ${rates.length} currencies for ${dateStr}`)
        return { rates, source: `RBZ PDF (${dateStr})`, download_url: url, effective_date: dateStr }
      }
      console.warn(`[RBZ Parser] PDF downloaded but no rates parsed for ${dateStr}`)
    } catch (err) {
      console.warn(`[RBZ Parser] PDF failed (${dateStr}): ${err.message}`)
    }
  }

  // Strategy 2 — homepage HTML table
  console.warn('[RBZ Parser] PDF strategy exhausted — trying HTML table fallback')
  try {
    const html  = await fetchHtml('https://www.rbz.co.zw/')
    const rates = parseHtmlTableRates(html)
    if (rates.length > 0) {
      console.log(`[RBZ Parser] HTML fallback: ${rates.length} currencies`)
      return { rates, source: 'RBZ Website (HTML)', download_url: 'https://www.rbz.co.zw/', effective_date: null }
    }
  } catch (err) {
    console.warn(`[RBZ Parser] HTML fallback failed: ${err.message}`)
  }

  console.error('[RBZ Parser] All strategies exhausted — no rates obtained')
  return { rates: [], source: null, download_url: null, effective_date: null }
}

module.exports = { fetchAndParse, parseRbzPdfText, buildPdfUrl, recentWorkingDays }
