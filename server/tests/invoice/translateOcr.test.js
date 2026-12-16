'use strict'
// Invoice language detection, translation (mocked provider — no network) and OCR wiring.
const zlib = require('zlib')
const { detectLanguage, translateText, missingNumbers } = require('../../invoice/translate')
const { extractPdfImages, makePng } = require('../../invoice/pdfImages')
const { availableLangs, LANG_DIR } = require('../../invoice/ocr')
let pass = 0, fail = 0
const check = (ok, msg) => { ok ? pass++ : fail++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`) }

;(async () => {
  console.log('\nLanguage detection (local)')
  const zh = '商业发票\n品名: 不锈钢水壶 数量: 200 单价: 3.50 金额: 700.00\n付款条件: FOB 宁波'
  check(detectLanguage(zh).lang === 'zh' && !detectLanguage(zh).isEnglish, 'Chinese invoice → zh')
  check(detectLanguage('COMMERCIAL INVOICE / 商业发票\nItem: stainless kettle 不锈钢水壶 qty 200 unit price 3.50 total 700.00\nPayment terms and bank details for the invoice').lang === 'zh', 'bilingual English/Chinese invoice → zh (descriptions need translating)')
  check(detectLanguage('FACTURA COMERCIAL\nDescrição: Panelas de alumínio para cozinha\nQuantidade 100 Preço unitário 4,50 Valor total 450,00\nCondições de pagamento: 30 dias da data da fatura').lang === 'pt', 'Portuguese (Mozambique) invoice → pt')
  check(detectLanguage('FACTURE\nDésignation: Pompes à eau pour irrigation\nQuantité 10 Prix unitaire 120,00 Montant total 1 200,00 TVA et frais de la livraison').lang === 'fr', 'French invoice → fr')
  check(detectLanguage('COMMERCIAL INVOICE\nDescription of goods: water pumps for irrigation\nQuantity 10 Unit price 120.00 Total amount 1200.00 from the supplier').isEnglish, 'English invoice → English')
  check(detectLanguage('12 34 56').isEnglish, 'too little text → treated as English (no prompt)')

  console.log('\nTranslation (provider mocked)')
  const prev = process.env.OPENROUTER_API_KEY
  process.env.OPENROUTER_API_KEY = 'test-key'
  let sent = null
  const fakeFetch = async (url, opts) => { sent = { url, body: JSON.parse(opts.body) }
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'COMMERCIAL INVOICE\nItem: stainless steel kettle  Quantity: 200  Unit price: 3.50  Amount: 700.00\nTerms: FOB Ningbo' } }] }) } }
  const r = await translateText(zh, { fetchImpl: fakeFetch })
  check(/openrouter\.ai/.test(sent.url) && sent.body.temperature === 0 && /numbers?/i.test(sent.body.messages[0].content), 'calls the configured provider at temperature 0 with the keep-numbers prompt')
  check(r.from.lang === 'zh' && /kettle/.test(r.text) && r.original === zh, 'returns translation, original and source language')
  check(r.warnings.length === 1, 'all numbers kept → only the machine-translation notice')
  const lossy = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'INVOICE\nItem: kettle Quantity: 20 Amount: 700.00' } }] }) })
  const r2 = await translateText(zh, { fetchImpl: lossy })
  check(r2.warnings.some(w => /200/.test(w) && /3\.50/.test(w)), 'a dropped/changed number is reported')
  check(missingNumbers('1,200.00 and 5', '1200.00 and 5').length === 0, 'thousand separators ignored in the number check')
  let e402 = null; try { await translateText(zh, { fetchImpl: async () => ({ ok: false, status: 402 }) }) } catch (e) { e402 = e }
  check(e402 && /run out of credit/.test(e402.message), 'HTTP 402 → "account out of credit" message for the user')
  delete process.env.OPENROUTER_API_KEY
  let err = null; try { await translateText(zh, { fetchImpl: fakeFetch }) } catch (e) { err = e }
  check(err && err.status === 503, 'no API key → clear 503, nothing sent')
  if (prev !== undefined) process.env.OPENROUTER_API_KEY = prev

  console.log('\nScanned-PDF images')
  const w = 400, h = 320
  const gray = Buffer.alloc(w * h, 255); for (let x = 50; x < 350; x++) gray[160 * w + x] = 0
  const pdf = (dict, data) => Buffer.concat([Buffer.from(`%PDF-1.4\n4 0 obj\n${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')])
  let out = extractPdfImages(pdf(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, zlib.deflateSync(gray)))
  check(out.images.length === 1 && out.images[0].type === 'png' && out.images[0].buffer.slice(1, 4).toString() === 'PNG', 'Flate grayscale image → PNG')
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9])
  out = extractPdfImages(pdf(`<< /Subtype /Image /Width 1700 /Height 2200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, fakeJpeg))
  check(out.images.length === 1 && out.images[0].type === 'jpeg' && out.images[0].buffer.equals(fakeJpeg), 'DCT (JPEG) image passed through unchanged')
  out = extractPdfImages(pdf(`<< /Subtype /Image /Width 120 /Height 60 /BitsPerComponent 8 /Filter /DCTDecode`, fakeJpeg))
  check(out.images.length === 0, 'small images (logos) skipped')
  out = extractPdfImages(pdf(`<< /Subtype /Image /Width 1700 /Height 2200 /BitsPerComponent 1 /Filter /CCITTFaxDecode`, Buffer.from('xx')))
  check(out.images.length === 0 && /CCITTFaxDecode/.test(out.warnings[0]), 'CCITT fax image → warning, not a crash')
  check(/\/Encrypt/.test('/Encrypt 5 0 R') && /encrypted/.test(extractPdfImages(Buffer.from('%PDF-1.4\ntrailer << /Encrypt 5 0 R >>')).warnings[0]), 'encrypted PDF → warning')
  check(makePng(1, 1, 8, 0, zlib.deflateSync(Buffer.from([0, 0]))).length > 40, 'PNG writer')

  console.log('\nOCR language data (local only)')
  check(availableLangs().includes('eng'), `eng.traineddata present in ${LANG_DIR}`)
  check(availableLangs()[0] === 'eng' && availableLangs().includes('chi_sim'), 'Chinese (chi_sim) installed; English listed first')
  const src = require('fs').readFileSync(require.resolve('../../invoice/ocr'), 'utf8')
  check(/gzip:\s*false/.test(src) && /cacheMethod:\s*'none'/.test(src) && /langPath:\s*LANG_DIR/.test(src), 'OCR reads language data from disk only (no CDN download)')

  console.log(`\nTranslation & OCR: ${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
})()
