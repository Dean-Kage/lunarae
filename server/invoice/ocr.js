'use strict'
/**
 * OCR for photographed and scanned invoices (tesseract.js, runs in-process — nothing is sent out).
 *
 * Language data is read ONLY from data/ocr/<lang>.traineddata (uncompressed). No language file is
 * ever downloaded at runtime. eng is shipped; drop further files (e.g. chi_sim.traineddata) into
 * data/ocr and they are used automatically, or pick a subset with OCR_LANGS=eng+chi_sim.
 *
 * recognizeImages(inputs) takes file paths or Buffers (JPEG/PNG/TIFF/BMP/WebP) and returns the
 * text of all of them, page by page.
 */
const fs   = require('fs')
const path = require('path')

const LANG_DIR = path.join(__dirname, '..', '..', 'data', 'ocr')

function availableLangs() {
  let files = []
  try { files = fs.readdirSync(LANG_DIR) } catch { return [] }
  const have = files.filter(f => f.endsWith('.traineddata')).map(f => f.replace(/\.traineddata$/, ''))
  const wanted = (process.env.OCR_LANGS || '').split('+').map(s => s.trim()).filter(Boolean)
  const langs = wanted.length ? wanted.filter(l => have.includes(l)) : have
  // English first: it is the language most invoices are printed in
  return langs.sort((a, b) => (a === 'eng' ? -1 : b === 'eng' ? 1 : a.localeCompare(b)))
}

/**
 * @param {Array<string|Buffer>} inputs
 * @returns {Promise<{text:string, confidence:number, pages:number, langs:string[], warnings:string[], method:string}>}
 */
async function recognizeImages(inputs) {
  const warnings = []
  let Tesseract
  try { Tesseract = require('tesseract.js') } catch {
    return { text: '', confidence: 0, pages: 0, langs: [], method: 'ocr_unavailable', warnings: ['OCR engine (tesseract.js) is not installed on the server'] }
  }
  const langs = availableLangs()
  if (!langs.length) {
    return { text: '', confidence: 0, pages: 0, langs, method: 'ocr_unavailable', warnings: [`No OCR language data in ${LANG_DIR} — add eng.traineddata`] }
  }
  let worker
  let workerError = null
  try {
    worker = await Tesseract.createWorker(langs.join('+'), 1, {
      langPath: LANG_DIR, gzip: false, cacheMethod: 'none',
      errorHandler: e => { workerError = e },     // keep worker errors from crashing the process
    })
    const texts = [], confs = []
    for (let i = 0; i < inputs.length; i++) {
      try {
        const { data } = await worker.recognize(inputs[i])
        // Tesseract separates CJK characters with spaces — rejoin them (不 锈 钢 → 不锈钢)
        texts.push((data.text || '').replace(/(\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '$1'))
        confs.push(data.confidence || 0)
      } catch (e) {
        warnings.push(`OCR could not read image ${i + 1}: ${e.message || e}`)
      }
    }
    if (workerError) warnings.push(`OCR worker reported: ${workerError.message || workerError}`)
    const text = texts.join('\n\n')
    const confidence = confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : 0
    if (text.trim() && confidence < 60) warnings.push(`OCR confidence is low (${confidence}%) — check every quantity and value against the invoice`)
    return { text, confidence, pages: texts.length, langs, method: 'ocr_tesseract', warnings }
  } catch (e) {
    return { text: '', confidence: 0, pages: 0, langs, method: 'ocr_error', warnings: [`OCR failed: ${e.message || e}`] }
  } finally {
    if (worker) { try { await worker.terminate() } catch { /* already gone */ } }
  }
}

module.exports = { recognizeImages, availableLangs, LANG_DIR }
