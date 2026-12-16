'use strict'

/**
 * server/invoice/extractor.js
 * Cascading file extractor for invoice files.
 * Returns: { text, method, confidence, pages, tables, warnings }
 */

const fs   = require('fs')
const path = require('path')

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Parse CSV text into rows (handles quoted fields and embedded commas).
 * @param {string} csvText
 * @returns {string[][]}
 */
function parseCSVText(csvText) {
  const rows = []
  let cells = []
  let cell = ''
  let inQuote = false
  const input = String(csvText || '').replace(/^\uFEFF/, '')
  for (let index = 0; index <= input.length; index++) {
    const ch = input[index]
    if (ch === '"') {
      if (inQuote && input[index + 1] === '"') { cell += '"'; index++ }
      else inQuote = !inQuote
    } else if ((ch === ',' || ch === undefined) && !inQuote) {
      cells.push(cell)
      cell = ''
      if (ch === undefined && cells.some(value => value.trim())) rows.push(cells)
    } else if ((ch === '\n' || ch === '\r') && !inQuote) {
      if (ch === '\r' && input[index + 1] === '\n') index++
      cells.push(cell)
      if (cells.some(value => value.trim())) rows.push(cells)
      cells = []
      cell = ''
    } else if (ch !== undefined) {
      cell += ch
    }
  }
  return rows
}

/**
 * Convert a 2D array of rows to tab-separated text.
 * @param {string[][]} rows
 * @returns {string}
 */
function rowsToText(rows) {
  return rows.map(r => r.join('\t')).join('\n')
}

// Preserve table-like line structure emitted by PDF/OCR engines. This is not
// tied to a supplier template: delimiters are inferred per line.
function inferTables(text, name = 'Extracted table') {
  const rows = []
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    let cells = []
    if ((line.match(/\|/g) || []).length >= 2) cells = line.split('|')
    else if ((line.match(/\t/g) || []).length >= 2) cells = line.split('\t')
    else if ((line.match(/\s{2,}/g) || []).length >= 1) cells = line.split(/\s{2,}/)
    cells = cells.map(cell => cell.trim()).filter(Boolean)
    if (cells.length >= 2) rows.push(cells)
  }
  return rows.length >= 2 ? [{ name, rows }] : []
}

// ---------------------------------------------------------------------------
// Extractors
// ---------------------------------------------------------------------------

async function extractExcel(filePath) {
  let xlsx
  try {
    xlsx = require('xlsx')
  } catch (_e) {
    return {
      text: '',
      method: 'xlsx_unavailable',
      confidence: 0,
      pages: 0,
      tables: [],
      warnings: ['Install xlsx: npm install xlsx'],
    }
  }

  try {
    const workbook = xlsx.readFile(filePath)
    const tables = []
    let allText = ''

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName]
      const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, defval: '' })
      const stringRows = rows.map(r => r.map(c => String(c == null ? '' : c)))
      tables.push({ name: sheetName, rows: stringRows })
      allText += rowsToText(stringRows) + '\n'
    }

    return {
      text: allText.trim(),
      method: 'xlsx',
      confidence: 99,
      pages: workbook.SheetNames.length,
      tables,
      warnings: [],
    }
  } catch (err) {
    return {
      text: '',
      method: 'xlsx_error',
      confidence: 0,
      pages: 0,
      tables: [],
      warnings: [`XLSX parse error: ${err.message}`],
    }
  }
}

function extractCSV(filePath) {
  const csvText = fs.readFileSync(filePath, 'utf8')
  const rows = parseCSVText(csvText)
  const tables = [{ name: 'Sheet1', rows }]
  const text = rowsToText(rows)
  return {
    text,
    method: 'csv',
    confidence: 99,
    pages: 1,
    tables,
    warnings: [],
  }
}

async function extractDocx(filePath) {
  const mammoth = require('mammoth')
  const result = await mammoth.extractRawText({ path: filePath })
  const text = result.value || ''
  return {
    text,
    method: 'docx',
    confidence: text.length > 50 ? 90 : 60,
    pages: 1,
    tables: [],
    warnings: (result.messages || []).map(m => m.message).filter(Boolean),
  }
}

async function extractImage(filePath) {
  let Tesseract
  try {
    Tesseract = require('tesseract.js')
  } catch (_e) {
    return {
      text: '',
      method: 'ocr_unavailable',
      confidence: 0,
      pages: 0,
      tables: [],
      warnings: ['Install tesseract.js: npm install tesseract.js'],
    }
  }

  try {
    // Local language data only (data/ocr) — see invoice/ocr.js
    const r = await require('./ocr').recognizeImages([filePath])
    return {
      text: r.text,
      method: r.method,
      confidence: r.confidence,
      pages: r.pages,
      tables: r.text ? inferTables(r.text, 'OCR table') : [],
      warnings: r.warnings,
      ocr_languages: r.langs,
    }
  } catch (err) {
    return {
      text: '',
      method: 'ocr_error',
      confidence: 0,
      pages: 0,
      tables: [],
      warnings: [`OCR failed: ${err.message}`],
    }
  }
}


async function extractPDF(filePath, originalname) {
  const { extractPDFCoordinates } = require('./pdfCoordinateExtractor')
  return await extractPDFCoordinates(filePath, originalname)
}

function extractPlainText(filePath) {
  const text = fs.readFileSync(filePath, 'utf8')
  return {
    text,
    method: 'plaintext',
    confidence: 95,
    pages: 1,
    tables: [],
    warnings: [],
  }
}

function extractXML(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8')
  const text = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return {
    text,
    method: 'xml',
    confidence: 85,
    pages: 1,
    tables: [],
    warnings: [],
    rawXml: raw.slice(0, 32000),
  }
}

async function extractZip(filePath) {
  let AdmZip
  try { AdmZip = require('adm-zip') } catch (_) { AdmZip = null }
  if (!AdmZip) {
    return {
      text: '', method: 'zip_unavailable', confidence: 0, pages: 0, tables: [],
      warnings: ['Install adm-zip: npm install adm-zip'],
    }
  }
  try {
    const zip     = new AdmZip(filePath)
    const entries = zip.getEntries()
    const texts   = []
    for (const entry of entries) {
      if (entry.isDirectory) continue
      const name = entry.entryName.toLowerCase()
      if (/\.(pdf|docx?|xlsx?|csv|txt|xml)$/.test(name)) {
        texts.push(`[${entry.entryName}]`)
        try {
          const content = entry.getData().toString('utf8')
          texts.push(content.slice(0, 20000))
        } catch (_) {}
      }
    }
    return {
      text:       texts.join('\n'),
      method:     'zip_extracted',
      confidence: 70,
      pages:      entries.length,
      tables:     [],
      warnings:   entries.length > 1 ? [`ZIP contained ${entries.length} files — first parseable file used`] : [],
    }
  } catch (err) {
    return {
      text: '', method: 'zip_error', confidence: 0, pages: 0, tables: [],
      warnings: [`ZIP extraction failed: ${err.message}`],
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Extract text from a file using the appropriate method based on MIME type
 * and file extension. Cascade order: Excel → CSV → DOCX → Image → HEIC → PDF → text.
 *
 * @param {string} filePath    Absolute path to temp file
 * @param {string} mimetype    MIME type from multer
 * @param {string} originalname  Original filename (extension used for detection)
 * @returns {Promise<{ text, method, confidence, pages, tables, warnings }>}
 */
async function extractFromFile(filePath, mimetype, originalname) {
  const ext  = path.extname(originalname || '').toLowerCase()
  const mime = (mimetype || '').toLowerCase()

  try {
    // 1. Excel
    if (
      ext === '.xlsx' || ext === '.xls' ||
      mime === 'application/vnd.ms-excel' ||
      mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      mime.includes('spreadsheetml') ||
      mime.includes('excel')
    ) {
      return await extractExcel(filePath)
    }

    // 2. CSV
    if (ext === '.csv' || mime === 'text/csv') {
      return extractCSV(filePath)
    }

    // 3. DOCX
    if (
      ext === '.docx' ||
      mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      return await extractDocx(filePath)
    }

    // 4. HEIC (before general image check)
    if (ext === '.heic' || mime === 'image/heic' || mime === 'image/heif') {
      return {
        text: '',
        method: 'heic_unsupported',
        confidence: 0,
        pages: 0,
        tables: [],
        warnings: ['HEIC photos cannot be read — on iPhone choose "Most Compatible" (Settings → Camera → Formats) or share the photo as JPG, then upload again'],
      }
    }

    // 5. Images
    if (
      ['.jpg', '.jpeg', '.png', '.tiff', '.tif', '.webp'].includes(ext) ||
      mime.startsWith('image/')
    ) {
      return await extractImage(filePath)
    }

    // 6. PDF
    if (ext === '.pdf' || mime === 'application/pdf') {
      return await extractPDF(filePath, originalname)
    }

    // 7. XML / ASYCUDA / BOE XML
    if (
      ext === '.xml' ||
      mime === 'application/xml' ||
      mime === 'text/xml'
    ) {
      return extractXML(filePath)
    }

    // 8. ZIP archive containing invoices
    if (ext === '.zip' || mime === 'application/zip' || mime === 'application/x-zip-compressed') {
      return await extractZip(filePath)
    }

    // 9. DOC (legacy Word) — treat as plain text; mammoth handles DOCX only
    if (ext === '.doc' || mime === 'application/msword') {
      try { return await extractDocx(filePath) } catch (_) {}
      return extractPlainText(filePath)
    }

    // 10. Plain text fallback
    return extractPlainText(filePath)

  } catch (err) {
    return {
      text: '',
      method: 'error',
      confidence: 0,
      pages: 0,
      tables: [],
      warnings: [`Extraction failed: ${err.message}`],
    }
  }
}

module.exports = { extractFromFile, parseCSVText, inferTables }
