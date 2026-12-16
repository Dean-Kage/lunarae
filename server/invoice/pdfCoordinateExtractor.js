'use strict'

/**
 * server/invoice/pdfCoordinateExtractor.js
 *
 * Coordinate-based PDF table extractor.
 *
 * HOW IT WORKS
 * ─────────────
 * pdf-parse accepts a custom `pagerender` function via options.  That function
 * receives the raw pdfjs page object, which exposes getTextContent().
 *
 * By setting disableCombineTextItems: true, pdfjs stops merging adjacent text
 * fragments.  Every character run keeps its own X/Y position from the PDF.
 *
 * We capture those positions, group items into rows by Y-coordinate, detect the
 * table header row, infer column X-boundaries from the header, then slice every
 * data-row item into the correct column — without any regex or whitespace guessing.
 *
 * RESULT
 * ──────
 * "face cream" stays "face cream".  "28" lands in the QTY cell.  "11.14" lands
 * in UNIT PRICE.  "311.92" lands in AMOUNT.  No merging ever reaches the parser.
 *
 * OUTPUT FORMAT
 * ─────────────
 * { text, tables, method, confidence, pages, warnings, diagnostics }
 *
 * tables: [{ name: 'PDF Table', rows: string[][] }]
 *   — identical to the xlsx extractor shape, so excelParser handles it.
 *
 * text: plain text from the same pass (fallback for the parser if needed).
 */

const fs = require('fs')

// ── Header-row detection ──────────────────────────────────────────────────────

const HEADER_KW = [
  'description', 'product', 'item', 'items', 'goods', 'commodity', 'particulars',
  'qty', 'quantity', 'pcs', 'pieces', 'packages', 'cartons',
  'unit', 'price', 'rate', 'amount', 'total', 'value',
  'hs', 'tariff',
]

function looksLikeHeader(text) {
  const lc = text.toLowerCase()
  let hits = 0
  for (const kw of HEADER_KW) if (lc.includes(kw)) hits++
  return hits >= 2
}

// ── Row grouping ──────────────────────────────────────────────────────────────

/**
 * Group text items into visual rows by Y coordinate.
 * PDF Y-axis: 0 at bottom, increases upward.
 * Sorting by descending Y gives top-of-page first.
 * Items within yTol points of a row's Y value join that row.
 */
function groupIntoRows(items, yTol = 4) {
  const sorted = [...items].sort((a, b) =>
    a.page !== b.page ? a.page - b.page : b.y - a.y
  )

  const rows = []
  for (const item of sorted) {
    const row = rows.find(r => r.page === item.page && Math.abs(r.y - item.y) <= yTol)
    if (row) row.items.push(item)
    else rows.push({ y: item.y, page: item.page, items: [item] })
  }

  for (const row of rows) row.items.sort((a, b) => a.x - b.x)
  return rows
}

// ── Column boundary detection ─────────────────────────────────────────────────

/**
 * Infer column boundaries from the header row items.
 *
 * With disableCombineTextItems: true, a two-word header like "UNIT PRICE" arrives
 * as two separate items.  We detect column boundaries by finding the largest jump
 * in the gap distribution — small gaps are within one column name, large gaps
 * separate columns.
 *
 * Returns: [{ text, xStart, xEnd }]
 *   xStart = left edge of column (from its first item's X)
 *   xEnd   = left edge of NEXT column (or Infinity for the last one)
 */
function getColumnBoundaries(headerRow) {
  const items = headerRow.items
  if (items.length === 0) return []

  // Estimate character width from the first item that reports a non-zero width
  let charW = 5  // fallback: 5 pt per character
  for (const it of items) {
    if (it.width > 0 && it.str.length > 0) { charW = it.width / it.str.length; break }
  }

  // Right edge of each item (use reported width, or estimate from string length)
  const rightOf = it => it.x + (it.width > 0 ? it.width : it.str.length * charW)

  // Gaps between consecutive items
  const gaps = items.slice(1).map((it, i) => it.x - rightOf(items[i]))

  // Find the threshold: the gap value at the largest ratio jump
  // e.g. gaps [2, 5, 22, 48, 55, 162] → biggest jump is 5→22 (ratio 4.4) → threshold = 22
  const positiveGaps = gaps.filter(g => g >= 0).sort((a, b) => a - b)
  let threshold = Math.max(charW * 2.5, 8)  // absolute minimum
  if (positiveGaps.length >= 2) {
    let maxRatio = 1
    for (let i = 1; i < positiveGaps.length; i++) {
      if (positiveGaps[i - 1] > 0) {
        const r = positiveGaps[i] / positiveGaps[i - 1]
        if (r > maxRatio) { maxRatio = r; threshold = positiveGaps[i] }
      }
    }
    // Only trust the ratio analysis if it found a real jump (≥2× gap increase)
    if (maxRatio < 2) threshold = Math.max(charW * 2.5, 8)
  }

  // Group consecutive items whose inter-item gap is below the threshold
  const colGroups = []
  let cur = [items[0]]
  for (let i = 1; i < items.length; i++) {
    if (gaps[i - 1] >= threshold) { colGroups.push(cur); cur = [items[i]] }
    else cur.push(items[i])
  }
  colGroups.push(cur)

  return colGroups.map((grp, idx, arr) => ({
    text:   grp.map(it => it.str).join(' ').trim(),
    xStart: grp[0].x,
    xEnd:   idx + 1 < arr.length ? arr[idx + 1][0].x : Infinity,
  }))
}

// ── Item → column assignment ──────────────────────────────────────────────────

/**
 * Assign each text item in a data row to a column by X position.
 * An item at x belongs to column i if xStart(i) - 6 ≤ x < xEnd(i) - 6.
 * (−6 tolerance: right-aligned numbers sit at or past the column's right edge.)
 * If no column matches, assign to the nearest xStart.
 * Multiple items in the same column are joined with a space.
 */
function mapItemsToColumns(row, columns) {
  const cells = new Array(columns.length).fill('')

  for (const item of row.items) {
    let ci = -1
    for (let i = 0; i < columns.length; i++) {
      if (item.x >= columns[i].xStart - 6 && item.x < columns[i].xEnd - 6) { ci = i; break }
    }

    if (ci < 0) {
      let minDist = Infinity
      columns.forEach((c, i) => {
        const d = Math.abs(item.x - c.xStart)
        if (d < minDist) { minDist = d; ci = i }
      })
    }

    if (ci >= 0) {
      cells[ci] = cells[ci] ? cells[ci] + ' ' + item.str : item.str
    }
  }

  return cells.map(c => c.trim())
}

// ── Table reconstruction ──────────────────────────────────────────────────────

function reconstructTable(allItems) {
  const rows = groupIntoRows(allItems)

  // Find the header row (first row matching ≥2 invoice column keywords)
  let headerIdx = -1
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const rowText = rows[i].items.map(it => it.str).join(' ')
    if (looksLikeHeader(rowText)) { headerIdx = i; break }
  }

  if (headerIdx < 0) {
    return {
      tables: [], isTable: false,
      diagnostics: { headerFound: false, totalRows: rows.length },
    }
  }

  const columns   = getColumnBoundaries(rows[headerIdx])
  const tableRows = [columns.map(c => c.text)]  // header row

  const sampleRows = []
  let dataCount = 0
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const cells = mapItemsToColumns(rows[i], columns)
    if (cells.every(c => !c)) continue
    tableRows.push(cells)
    if (sampleRows.length < 3) sampleRows.push(cells.join(' | '))
    dataCount++
  }

  const diagnostics = {
    headerFound:       true,
    headerText:        rows[headerIdx].items.map(i => i.str).join(' | '),
    columnCount:       columns.length,
    columns:           columns.map(c => `${c.text}  x=${Math.round(c.xStart)}`),
    dataRowsExtracted: dataCount,
    sampleRows,
  }

  return {
    tables: [{ name: 'PDF Table', rows: tableRows }],
    isTable: true,
    diagnostics,
  }
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Extract a PDF using coordinate-based table reconstruction.
 *
 * pdf-parse is used as the pdfjs host (no new packages required).
 * A custom pagerender captures item X/Y; disableCombineTextItems=true
 * prevents cross-column merging before we ever see the text.
 */
async function extractPDFCoordinates(filePath, originalname) {
  const pdfParse   = require('pdf-parse')
  const dataBuffer = fs.readFileSync(filePath)
  const allItems   = []
  let   pageNum    = 0

  // Custom renderer: captures coordinates + builds plain-text fallback
  function renderWithCoords(pageData) {
    pageNum++
    const pg = pageNum

    return pageData.getTextContent({
      normalizeWhitespace:     false,
      disableCombineTextItems: true,   // ← the key: no cross-column merging
    }).then(tc => {
      let lastY, lastEndX = null, plainText = ''

      for (const item of tc.items) {
        const x = item.transform ? item.transform[4] : 0
        const y = item.transform ? item.transform[5] : 0

        // Capture coordinate item (non-empty strings only)
        if (item.str && item.str.trim()) {
          allItems.push({ str: item.str, x, y, width: item.width || 0, page: pg })
        }

        // Build plain text. With disableCombineTextItems every cell is a separate
        // item, so items on the same line must be separated by their visual gap —
        // otherwise "1", "Samsung A15", "40", "145.00" collapse into one token.
        if (lastY === y || lastY === undefined) {
          if (lastEndX !== null && item.str) {
            const gap = x - lastEndX
            const needsSep = !/\s$/.test(plainText) && !/^\s/.test(item.str)
            if (needsSep && gap > 4) plainText += '  '      // column break
            else if (needsSep && gap > 0.5) plainText += ' '
          }
          plainText += item.str
        } else {
          plainText += '\n' + item.str
        }
        lastY = y
        if (item.str) lastEndX = x + (item.width || 0)
      }

      return plainText
    })
  }

  let pdfData
  try {
    pdfData = await pdfParse(dataBuffer, { pagerender: renderWithCoords })
  } catch (err) {
    return {
      text: '', tables: [], method: 'pdf_error', confidence: 0, pages: 0,
      warnings: [`PDF parse error: ${err.message}`],
      diagnostics: { error: err.message },
    }
  }

  const plainText = pdfData.text || ''
  const pages     = pdfData.numpages || 1
  const density   = pages > 0 ? plainText.length / pages : 0
  const fname     = originalname || filePath.split(/[\\/]/).pop()

  // Try to reconstruct a table from coordinates
  const { tables, isTable, diagnostics } = reconstructTable(allItems)

  // ── Diagnostics log ──────────────────────────────────────────────────────
  console.log(`\n[PDF Coord] ${fname}  pages=${pages}  items=${allItems.length}`)
  console.log(`  Engine: pdfjs-via-pdf-parse v${pdfData.version || '?'}  (disableCombineTextItems=true)`)
  if (isTable) {
    console.log(`  Header row: ${diagnostics.headerText}`)
    diagnostics.columns.forEach(c => console.log(`    Column: ${c}`))
    console.log(`  Data rows extracted: ${diagnostics.dataRowsExtracted}`)
    diagnostics.sampleRows.forEach((r, i) => console.log(`  Row ${i + 1}: ${r}`))
  } else {
    console.log(`  No invoice table header detected → falling back to plain-text extraction`)
    console.log(`  (Total Y-rows in document: ${diagnostics.totalRows})`)
  }
  // ─────────────────────────────────────────────────────────────────────────

  if (isTable) {
    return {
      text: plainText, tables, method: 'pdf_coordinate',
      confidence: 95, pages, warnings: [], diagnostics,
    }
  }

  // Scanned / low-density PDF.
  // Tesseract only reads raster images, not PDF files (a PDF path passed to it crashed the
  // worker in production — a 503). So the page images are pulled out of the PDF first
  // (invoice/pdfImages.js) and only those JPEG/PNG buffers are OCR'd (invoice/ocr.js).
  if (density < 80) {
    try {
      const { extractPdfImages } = require('./pdfImages')
      const { images, warnings: imgWarnings } = extractPdfImages(dataBuffer)
      if (images.length) {
        const r = await require('./ocr').recognizeImages(images.map(i => i.buffer))
        if (r.text && r.text.trim().length > plainText.trim().length) {
          const { inferTables } = require('./extractor')
          return {
            text: r.text, tables: inferTables(r.text, 'OCR table'), method: 'pdf_ocr',
            confidence: r.confidence, pages: r.pages,
            warnings: [`Scanned PDF read by OCR (${r.pages} page image${r.pages === 1 ? '' : 's'}) — check every quantity and value`, ...imgWarnings, ...r.warnings],
            ocr_languages: r.langs, diagnostics,
          }
        }
        imgWarnings.push(...r.warnings)
      }
      if (imgWarnings.length) diagnostics.ocrWarnings = imgWarnings
    } catch (e) {
      diagnostics.ocrWarnings = [`OCR of the scanned PDF failed: ${e.message}`]
    }
  }
  return {
    text: plainText, tables: [], method: density < 80 ? 'pdf_low_density' : 'pdf_embedded',
    confidence: density < 80 ? 50 : 88, pages,
    warnings: density < 80
      ? ['This PDF looks scanned and its images could not be read by OCR. Upload a photo or image of the invoice (JPG/PNG), or paste the text.', ...(diagnostics.ocrWarnings || [])]
      : [],
    diagnostics,
  }
}

module.exports = { extractPDFCoordinates }
