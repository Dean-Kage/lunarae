'use strict'
/**
 * Invoice language detection + translation to English.
 *
 * detectLanguage(text) — local, no network: script counts (Chinese, Japanese, Korean, Cyrillic,
 *   Arabic, Thai, Devanagari, Greek) and common-word scores for Latin-script languages seen on
 *   Zimbabwe imports (Portuguese — Mozambique/Brazil, French, Spanish, German, Italian, Turkish).
 *
 * translateText(text) — ONLY when the user asks (BOE page "Translate to English"). Sends the
 *   invoice text to OpenRouter (same provider/model as customs/aiClassifier.js). The prompt keeps
 *   the layout line-for-line and every number, code and unit unchanged; afterwards every number in
 *   the source is checked against the translation and any that went missing are reported.
 */

const MODEL = 'anthropic/claude-haiku-4-5'   // same as customs/aiClassifier.js
const CHUNK_CHARS = 6000
const MAX_CHARS = 60000

const SCRIPTS = [
  ['ja', 'Japanese', /[぀-ヿ]/g],            // kana first: Japanese also uses Han
  ['ko', 'Korean', /[가-힯ᄀ-ᇿ]/g],
  ['zh', 'Chinese', /[一-鿿㐀-䶿]/g],
  ['ru', 'Russian/Cyrillic', /[Ѐ-ӿ]/g],
  ['ar', 'Arabic', /[؀-ۿ]/g],
  ['th', 'Thai', /[฀-๿]/g],
  ['hi', 'Hindi/Devanagari', /[ऀ-ॿ]/g],
  ['el', 'Greek', /[Ͱ-Ͽ]/g],
]
const WORDS = {
  en: ['the', 'and', 'of', 'to', 'for', 'with', 'total', 'invoice', 'quantity', 'price', 'amount', 'description', 'unit', 'date', 'from', 'bank'],
  pt: ['de', 'da', 'do', 'das', 'dos', 'e', 'para', 'com', 'fatura', 'factura', 'quantidade', 'preço', 'preco', 'valor', 'descrição', 'descricao', 'não', 'nao', 'unidade', 'total', 'iva'],
  fr: ['de', 'la', 'le', 'les', 'des', 'et', 'pour', 'avec', 'facture', 'quantité', 'quantite', 'prix', 'montant', 'désignation', 'designation', 'unité', 'tva', 'du'],
  es: ['de', 'la', 'el', 'los', 'las', 'y', 'para', 'con', 'factura', 'cantidad', 'precio', 'importe', 'descripción', 'descripcion', 'unidad', 'del'],
  de: ['der', 'die', 'das', 'und', 'für', 'mit', 'rechnung', 'menge', 'preis', 'betrag', 'beschreibung', 'einheit', 'mwst', 'gesamt'],
  it: ['di', 'il', 'la', 'e', 'per', 'con', 'fattura', 'quantità', 'quantita', 'prezzo', 'importo', 'descrizione', 'totale'],
  tr: ['ve', 'için', 'ile', 'fatura', 'miktar', 'fiyat', 'tutar', 'açıklama', 'toplam', 'birim'],
}
const NAMES = { en: 'English', pt: 'Portuguese', fr: 'French', es: 'Spanish', de: 'German', it: 'Italian', tr: 'Turkish' }

/** @returns {{lang:string, name:string, isEnglish:boolean, confidence:'high'|'medium'|'low', foreignShare:number}} */
function detectLanguage(text) {
  const t = String(text || '')
  const letters = (t.match(/\p{L}/gu) || []).length
  if (letters < 20) return { lang: 'unknown', name: 'Unknown', isEnglish: true, confidence: 'low', foreignShare: 0 }
  for (const [lang, name, re] of SCRIPTS) {
    const n = (t.match(re) || []).length
    // Chinese invoices are often bilingual; a few percent of CJK characters already means
    // descriptions are in that language
    if (n >= 4 && n / letters >= 0.03) {
      return { lang, name, isEnglish: false, confidence: n / letters > 0.2 ? 'high' : 'medium', foreignShare: +(n / letters).toFixed(2) }
    }
  }
  const words = t.toLowerCase().match(/\p{L}+/gu) || []
  const score = {}
  for (const [lang, list] of Object.entries(WORDS)) {
    const set = new Set(list)
    score[lang] = words.reduce((s, w) => s + (set.has(w) ? 1 : 0), 0)
  }
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0]
  if (!best || best[0] === 'en' || best[1] < 3 || best[1] < score.en * 1.5) {
    return { lang: 'en', name: 'English', isEnglish: true, confidence: score.en >= 3 ? 'high' : 'low', foreignShare: 0 }
  }
  return { lang: best[0], name: NAMES[best[0]], isEnglish: false, confidence: best[1] >= 8 ? 'high' : 'medium', foreignShare: +(best[1] / Math.max(1, words.length)).toFixed(2) }
}

const SYSTEM_PROMPT = `You translate commercial invoices, packing lists and shipping documents into English for a Zimbabwe customs declaration.
Rules:
- Output ONLY the translated document text — no commentary, no code fences.
- Keep the layout: one output line for every input line, in the same order, with the same column spacing where possible.
- Copy every number, quantity, price, amount, date, HS/tariff code, model number, part number, unit and currency symbol EXACTLY as written (do not convert, round or reformat).
- Translate product descriptions precisely and literally, including material, use and specification (customs classification depends on them). Keep brand names as written.
- Text that is already English stays unchanged. Do not add, drop, merge or summarise lines.`

function chunks(text) {
  const out = []
  let cur = ''
  for (const line of text.split('\n')) {
    if (cur && cur.length + line.length + 1 > CHUNK_CHARS) { out.push(cur); cur = '' }
    cur += (cur ? '\n' : '') + line
  }
  if (cur) out.push(cur)
  return out
}

/** Numbers in the source that do not appear in the translation (separators ignored). */
function missingNumbers(src, out) {
  const norm = s => (s.match(/\d[\d.,]*\d|\d/g) || []).map(n => n.replace(/[.,](?=\d{3}\b)/g, '').replace(/,/g, '.'))
  const have = new Map()
  for (const n of norm(out)) have.set(n, (have.get(n) || 0) + 1)
  const missing = []
  for (const n of norm(src)) {
    const c = have.get(n) || 0
    if (c > 0) have.set(n, c - 1); else missing.push(n)
  }
  return missing
}

async function callModel(chunk, fetchImpl) {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) { const e = new Error('Translation is not configured on the server (OPENROUTER_API_KEY)'); e.status = 503; throw e }
  const res = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': 'https://lunarae.com', 'X-Title': 'Lunarae Invoice Translation' },
    body: JSON.stringify({ model: MODEL, temperature: 0, messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: chunk }] }),
    signal: AbortSignal.timeout(60000),
  })
  if (!res.ok) {
    const why = {
      402: 'The AI service account (OpenRouter) has run out of credit — an administrator must top it up at openrouter.ai → Credits. AI classification uses the same account.',
      401: 'The AI service key (OPENROUTER_API_KEY) was rejected — an administrator must check it.',
      403: 'The AI service refused the request (key limit or permissions) — an administrator must check the OpenRouter key.',
      429: 'The AI service is busy (rate limit) — try again in a minute.',
    }[res.status]
    const e = new Error(why || `Translation service error (HTTP ${res.status})`)
    e.status = res.status === 429 ? 429 : 502
    throw e
  }
  const data = await res.json()
  const txt = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content
  if (typeof txt !== 'string' || !txt.trim()) { const e = new Error('Translation service returned no text'); e.status = 502; throw e }
  return txt.replace(/^```\w*\n?|\n?```$/g, '')
}

/**
 * @param {string} text
 * @param {{fetchImpl?: Function}} [opts]  fetchImpl is injectable for tests
 * @returns {Promise<{text:string, original:string, from:object, warnings:string[], model:string}>}
 */
async function translateText(text, { fetchImpl = fetch } = {}) {
  const original = String(text || '')
  if (!original.trim()) { const e = new Error('No text to translate'); e.status = 400; throw e }
  if (original.length > MAX_CHARS) { const e = new Error(`Document too long to translate (${original.length} characters; limit ${MAX_CHARS})`); e.status = 413; throw e }
  const from = detectLanguage(original)
  const parts = []
  for (const c of chunks(original)) parts.push(await callModel(c, fetchImpl))
  const out = parts.join('\n')
  const warnings = ['Machine translation — check product descriptions before classifying']
  const missing = missingNumbers(original, out)
  if (missing.length) warnings.push(`Numbers in the original not found in the translation: ${[...new Set(missing)].slice(0, 12).join(', ')} — check quantities and values against the original`)
  return { text: out, original, from, warnings, model: MODEL }
}

module.exports = { detectLanguage, translateText, missingNumbers, SYSTEM_PROMPT }
