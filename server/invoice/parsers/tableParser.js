'use strict'

const {
  TOTAL_BOUNDARY_RE, META_RE,
  findHeaderLine, classifyColumn,
  extractCells, mapCellsToRow,
  parseNum, parseInt2, scoreRow, calcCoverage,
} = require('./shared')

/**
 * Header-aligned table parser with CHARACTER-POSITION column extraction.
 *
 * Primary strategy: parse the header row to find X-coordinate (character start)
 * of each column, then slice every data row at those positions.
 * Fallback: adaptive whitespace splitting via extractCells().
 *
 * Post-processing: if the description cell still ends with embedded decimals
 * (PDF collapsed QTY + UNIT PRICE into DESCRIPTION), resolveEmbeddedRow()
 * uses the Amount column to split them back out.
 */

// ─── Column position parser ───────────────────────────────────────────────────

/**
 * Parse a header line into column descriptors with character start positions.
 * Multi-word headers connected by a SINGLE space ("UNIT PRICE") are kept as
 * one token. Columns are separated by 2+ spaces.
 */
function parseHeaderPositions(headerLine) {
  const cols = []
  // Matches: single word OR multi-word (words joined by a single space, not 2+)
  const re = /\S+(?:\s(?!\s)\S+)*/g
  let m
  while ((m = re.exec(headerLine)) !== null) {
    cols.push({
      text:    m[0].trim(),
      start:   m.index,
      colType: classifyColumn(m[0]),
    })
  }
  return cols
}

/**
 * Extract cells from a data line using column start positions from the header.
 * Each cell spans from this column's start to the next column's start.
 */
function extractByPosition(line, headerCols) {
  if (!headerCols || headerCols.length === 0) return null

  const cells = []
  for (let i = 0; i < headerCols.length; i++) {
    const start = headerCols[i].start
    const end   = i + 1 < headerCols.length
      ? headerCols[i + 1].start
      : line.length
    cells.push(line.slice(start, Math.min(end, line.length)).trim())
  }
  return cells
}

// ─── Embedded numeric resolver ────────────────────────────────────────────────

/**
 * Resolve rows where the PDF collapsed QTY + UNIT_PRICE into the DESCRIPTION cell.
 *
 * Example (Luzern invoice):
 *   PDF extracts: "face cream2811.14  311.92"
 *   extractCells → ['face cream2811.14', '311.92']
 *   The string "2811.14" = qty(28) concatenated with unitPrice(11.14).
 *
 * Algorithm:
 *   1. Find a cell containing text + embedded decimal (letters then 3+ digits + decimal)
 *   2. Find the amount value from the last numeric cell
 *   3. Try all splits of the integer-before-decimal part as (qty)(unitPrice integer)
 *   4. Pick the candidate where qty × unitPrice ≈ amount (within floating-point tolerance)
 *   5. Return a complete row object if a confident match is found, null otherwise
 *
 * The amount validation makes this reliable even when multiple splits are possible.
 */
function tryResolveEmbeddedRow(cells) {
  // Find a cell with text + embedded decimal (3+ digits before dot ensures it's a merge)
  let embedded = null
  for (let ci = 0; ci < cells.length; ci++) {
    const cell = cells[ci].trim()
    const m    = cell.match(/^([\s\S]*[A-Za-z])\s*(\d[\d.]*)$/)
    if (!m) continue
    const numPart = m[2]
    const dotIdx  = numPart.indexOf('.')
    // Need at least 2 digits before decimal (so there's something to split off as qty)
    if (dotIdx < 2 || dotIdx >= numPart.length - 1) continue
    embedded = { cellIdx: ci, textPart: m[1].trim(), numPart }
    break
  }
  if (!embedded) return null

  // Amount = last positive numeric cell after the embedded cell
  let amountValue = null
  for (let i = cells.length - 1; i > embedded.cellIdx; i--) {
    const n = parseNum(cells[i])
    if (n !== null && n > 0) { amountValue = n; break }
  }
  if (!amountValue) return null

  // Try all ways to split: numPart → (qtyStr)(unitPriceStr.fraction)
  const { numPart } = embedded
  const dotIdx     = numPart.indexOf('.')
  const beforeDot  = numPart.slice(0, dotIdx)
  const fromDot    = numPart.slice(dotIdx)  // e.g. ".14"

  if (beforeDot.length < 2) return null  // nothing to split

  const candidates = []
  for (let i = 1; i < beforeDot.length; i++) {
    const qtyStr = beforeDot.slice(0, i)
    const upInt  = beforeDot.slice(i)
    if (upInt.length > 0 && upInt[0] === '0') continue  // reject leading zero in unit price
    const qty       = parseInt(qtyStr, 10)
    const unitPrice = parseFloat((upInt || '0') + fromDot)
    if (qty > 0 && qty < 1e6 && unitPrice > 0 && unitPrice < 1e6) {
      candidates.push({ qty, unitPrice, diff: Math.abs(qty * unitPrice - amountValue) })
    }
  }

  if (candidates.length === 0) return null
  candidates.sort((a, b) => a.diff - b.diff)
  const best = candidates[0]

  // Only accept if the product matches the amount within a penny (floating-point noise)
  if (best.diff > 0.015) return null

  return {
    desc:      embedded.textPart,
    qty:       best.qty,
    unitPrice: best.unitPrice,
    value:     amountValue,
    hs:        null,
    packages:  null,
    unit:      null,
  }
}

// ─── Parser entry point ───────────────────────────────────────────────────────

function parse(text, _tables, layoutInfo) {
  const lines      = (text || '').split(/\r?\n/)
  const headerIdx  = findHeaderLine(lines)
  const headerLine = headerIdx >= 0 ? lines[headerIdx] : null

  // Parse column types AND character positions from header
  let colTypes   = []
  let headerCols = []

  if (headerLine) {
    headerCols = parseHeaderPositions(headerLine)
    colTypes   = headerCols.map(c => c.colType)
  } else if (layoutInfo && layoutInfo.headers && layoutInfo.headers.length > 0) {
    colTypes = layoutInfo.headers.map(h => h.colType || classifyColumn(h.name || ''))
  }

  const start  = headerIdx >= 0 ? headerIdx + 1 : 0
  const result = []
  let no = 1

  for (let i = start; i < lines.length; i++) {
    const line    = lines[i]
    const trimmed = line.trim()
    if (!trimmed) continue
    if (TOTAL_BOUNDARY_RE.test(trimmed)) break
    if (META_RE.test(trimmed)) continue
    if (/^\s*page\s+\d/i.test(trimmed)) continue

    // ── Step 1: Extract cells ────────────────────────────────────────────────
    //
    // PRIMARY: character-position extraction using header X-coordinates.
    //   Only used when the data line reaches the last column's start position —
    //   short lines indicate the PDF compressed/collapsed columns, in which
    //   case extractCells() (whitespace-based) is more reliable.
    // FALLBACK: adaptive whitespace-based extraction via extractCells().
    let cells = null

    if (headerCols.length >= 2) {
      const lastColStart = headerCols[headerCols.length - 1].start
      if (line.length >= lastColStart) {
        const posCells = extractByPosition(line, headerCols)
        if (posCells && posCells.some(c => /[A-Za-z]{2,}/.test(c))) {
          cells = posCells
        }
      }
    }

    if (!cells || cells.length === 0) {
      cells = extractCells(line)
    }
    if (!cells || cells.length === 0) continue

    // Skip lines where the majority of cells look like header keywords
    if (cells.filter(c => /^[A-Z][a-z]+$/.test(c)).length >= cells.length * 0.75) continue

    // ── Step 2: Map cells → row fields ───────────────────────────────────────
    let mapped = mapCellsToRow(cells, colTypes)

    // ── Step 3: Resolve embedded numerics ────────────────────────────────────
    //
    // Trigger condition: description ends with 3+ digits, a decimal, then digits.
    // Pattern: "face cream2811.14" → textPart="face cream", numPart="2811.14"
    // This is the signature of PDF collapsing QTY + UNIT_PRICE into DESCRIPTION.
    if (mapped.desc && /[A-Za-z]\s*\d{3,}\.\d+$/.test(mapped.desc.trim())) {
      const resolved = tryResolveEmbeddedRow(cells)
      if (resolved) mapped = resolved
    }

    if (!mapped.desc || mapped.desc.trim().length === 0) continue
    // Purely numeric description = row number or HS code, skip
    if (/^\d+$/.test(mapped.desc.trim())) continue

    const r = {
      no,
      desc:            mapped.desc,
      hs:              mapped.hs    || null,
      qty:             mapped.qty   > 0 ? mapped.qty : 1,
      packages:        mapped.packages ?? null,
      unit:            mapped.unit  || null,
      unitPrice:       mapped.unitPrice ?? null,
      value:           mapped.value ?? 0,
      parseConfidence: 0,
      reviewRequired:  !mapped.value || mapped.value <= 0,
      rawLine:         trimmed,
    }
    r.parseConfidence = scoreRow(r)
    result.push(r)
    no++
  }

  const coverage = calcCoverage(result)
  const avg      = result.length
    ? Math.round(result.reduce((s, r) => s + r.parseConfidence, 0) / result.length)
    : 0

  return {
    rows:            result,
    parserName:      'column_aligned',
    confidence:      avg,
    parsedBy:        'table',
    coverage,
    parseConfidence: avg,
    stats: {
      headerFound:    headerIdx >= 0,
      headerLine:     headerLine ? headerLine.trim().slice(0, 80) : null,
      colTypes:       colTypes.join(', '),
      colPositions:   headerCols.map(c => `${c.text}@${c.start}`).join(', '),
      attempted:      lines.length - start,
      extracted:      result.length,
      reviewRequired: result.filter(r => r.reviewRequired).length,
    },
  }
}

module.exports = { parse }
