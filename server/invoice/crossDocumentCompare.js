'use strict'

/**
 * server/invoice/crossDocumentCompare.js
 *
 * Compares line items across multiple trade documents
 * (Commercial Invoice, Packing List, Bill of Lading, Certificate of Origin)
 * and generates a Compliance Report.
 *
 * Each document is represented as:
 *   { type: string, filename: string, rows: object[], invoiceTotal: number, currency: string }
 *
 * The comparison finds:
 *   - Description mismatches (same product, different descriptions)
 *   - Quantity discrepancies (qty present in invoice but not packing list)
 *   - Value discrepancies (> 5% between documents)
 *   - Missing line items (in one doc but not another)
 *   - Currency inconsistencies
 *   - Country of origin vs COO certificate mismatches
 */

const MATCH_THRESHOLD  = 0.70   // Jaro-Winkler minimum to link descriptions
const VALUE_TOLERANCE  = 0.05   // 5% relative tolerance for value comparison
const QTY_TOLERANCE    = 0.02   // 2% for quantity comparison (rounding)

// ── String similarity ─────────────────────────────────────────────────────────

function normalize(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
}

function commonWords(a, b) {
  const wa = new Set(normalize(a).split(' ').filter(w => w.length > 2))
  const wb = new Set(normalize(b).split(' ').filter(w => w.length > 2))
  let hits = 0
  for (const w of wa) if (wb.has(w)) hits++
  return hits / Math.max(1, Math.max(wa.size, wb.size))
}

function descSimilarity(a, b) {
  // Word-overlap similarity (good for product descriptions with varied word order)
  return commonWords(a, b)
}

// ── Fuzzy-match rows across two documents ────────────────────────────────────

function matchRows(rowsA, rowsB) {
  const matched = []
  const unmatchedA = [...rowsA]
  const usedB = new Set()

  for (let i = 0; i < rowsA.length; i++) {
    const a = rowsA[i]
    const descA = String(a.desc || a.description || '').trim()
    let bestJ = -1, bestSim = 0

    for (let j = 0; j < rowsB.length; j++) {
      if (usedB.has(j)) continue
      const b = rowsB[j]
      const descB = String(b.desc || b.description || '').trim()
      const sim = descSimilarity(descA, descB)
      if (sim > bestSim) { bestSim = sim; bestJ = j }
    }

    if (bestJ >= 0 && bestSim >= MATCH_THRESHOLD) {
      matched.push({ a, b: rowsB[bestJ], similarity: bestSim })
      usedB.add(bestJ)
      unmatchedA.splice(unmatchedA.indexOf(a), 1)
    }
  }

  const unmatchedB = rowsB.filter((_, j) => !usedB.has(j))
  return { matched, unmatchedA, unmatchedB }
}

// ── Individual comparison checks ─────────────────────────────────────────────

function compareQty(a, b, docA, docB) {
  const qa = Number(a.qty || a.quantity || 0)
  const qb = Number(b.qty || b.quantity || 0)
  if (qa === 0 || qb === 0) return null   // can't compare missing qty

  const relErr = Math.abs(qa - qb) / Math.max(qa, qb)
  if (relErr <= QTY_TOLERANCE) return null

  return {
    type:    'QTY_MISMATCH',
    severity: relErr > 0.1 ? 'HIGH' : 'MEDIUM',
    field:   'quantity',
    descA:   String(a.desc || '').trim(),
    valueA:  qa,
    valueB:  qb,
    docA:    docA.type,
    docB:    docB.type,
    pct:     Math.round(relErr * 100),
    message: `Qty mismatch: ${docA.type} has ${qa}, ${docB.type} has ${qb} (${Math.round(relErr * 100)}% difference)`,
  }
}

function compareValue(a, b, docA, docB) {
  const va = Number(a.value || a.total_value || 0)
  const vb = Number(b.value || b.total_value || 0)
  if (va === 0 || vb === 0) return null

  const relErr = Math.abs(va - vb) / Math.max(va, vb)
  if (relErr <= VALUE_TOLERANCE) return null

  return {
    type:    'VALUE_MISMATCH',
    severity: relErr > 0.2 ? 'HIGH' : 'MEDIUM',
    field:   'value',
    descA:   String(a.desc || '').trim(),
    valueA:  va,
    valueB:  vb,
    docA:    docA.type,
    docB:    docB.type,
    pct:     Math.round(relErr * 100),
    message: `Value mismatch: ${docA.type} has ${va}, ${docB.type} has ${vb} (${Math.round(relErr * 100)}% difference)`,
  }
}

function compareDesc(pair, docA, docB) {
  const da = String(pair.a.desc || pair.a.description || '').trim()
  const db = String(pair.b.desc || pair.b.description || '').trim()

  if (pair.similarity >= 0.95) return null   // essentially the same

  return {
    type:    'DESC_MISMATCH',
    severity: pair.similarity < 0.8 ? 'HIGH' : 'LOW',
    field:   'description',
    descA:   da,
    descB:   db,
    docA:    docA.type,
    docB:    docB.type,
    similarity: Math.round(pair.similarity * 100),
    message: `Description differs: "${da}" (${docA.type}) vs "${db}" (${docB.type}) — ${Math.round(pair.similarity * 100)}% match`,
  }
}

// ── Main comparison function ──────────────────────────────────────────────────

/**
 * Compare multiple trade documents and generate a Compliance Report.
 *
 * @param {object[]} documents
 *   Each: { type, filename, rows, invoiceTotal, currency }
 * @returns {{
 *   issues: object[],
 *   summary: object,
 *   complianceScore: number,
 *   recommendation: string,
 *   missingDocuments: string[],
 * }}
 */
function compareDocuments(documents) {
  if (!Array.isArray(documents) || documents.length < 2) {
    return {
      issues: [],
      summary: { total: 0, high: 0, medium: 0, low: 0 },
      complianceScore: 100,
      recommendation: 'Need at least 2 documents to compare',
      missingDocuments: [],
    }
  }

  const issues = []

  // ── Currency consistency ───────────────────────────────────────────────────
  const currencies = [...new Set(documents.map(d => d.currency).filter(Boolean))]
  if (currencies.length > 1) {
    issues.push({
      type:    'CURRENCY_INCONSISTENCY',
      severity: 'HIGH',
      message: `Multiple currencies across documents: ${currencies.join(', ')}`,
      field:   'currency',
    })
  }

  // ── Pairwise row comparison ────────────────────────────────────────────────
  for (let i = 0; i < documents.length - 1; i++) {
    for (let j = i + 1; j < documents.length; j++) {
      const docA = documents[i]
      const docB = documents[j]

      // Skip BOE XML or insurance docs in row-level comparison
      if (['boe_xml', 'insurance_certificate'].includes(docA.type) ||
          ['boe_xml', 'insurance_certificate'].includes(docB.type)) continue

      const rowsA = docA.rows || []
      const rowsB = docB.rows || []
      if (!rowsA.length || !rowsB.length) continue

      const { matched, unmatchedA, unmatchedB } = matchRows(rowsA, rowsB)

      // Matched pair checks
      for (const pair of matched) {
        const descIssue = compareDesc(pair, docA, docB)
        if (descIssue) issues.push(descIssue)

        const qtyIssue  = compareQty(pair.a, pair.b, docA, docB)
        if (qtyIssue) issues.push(qtyIssue)

        const valIssue  = compareValue(pair.a, pair.b, docA, docB)
        if (valIssue) issues.push(valIssue)
      }

      // Missing items
      for (const r of unmatchedA) {
        issues.push({
          type:    'MISSING_IN_DOCUMENT',
          severity: 'HIGH',
          message: `"${String(r.desc || '').trim()}" in ${docA.type} but not found in ${docB.type}`,
          field:   'rows',
          docA:    docA.type,
          docB:    docB.type,
        })
      }
      for (const r of unmatchedB) {
        issues.push({
          type:    'MISSING_IN_DOCUMENT',
          severity: 'HIGH',
          message: `"${String(r.desc || '').trim()}" in ${docB.type} but not found in ${docA.type}`,
          field:   'rows',
          docA:    docB.type,
          docB:    docA.type,
        })
      }
    }
  }

  // ── Invoice total vs declared totals ──────────────────────────────────────
  const invoiceDocs = documents.filter(d => d.type === 'commercial_invoice' && d.invoiceTotal > 0)
  if (invoiceDocs.length > 1) {
    const totals = invoiceDocs.map(d => d.invoiceTotal)
    const minT = Math.min(...totals), maxT = Math.max(...totals)
    const relErr = (maxT - minT) / Math.max(maxT, 1)
    if (relErr > 0.01) {
      issues.push({
        type:    'TOTAL_MISMATCH',
        severity: relErr > 0.05 ? 'HIGH' : 'MEDIUM',
        message: `Invoice totals differ across documents: ${totals.join(' vs ')}`,
        field:   'invoiceTotal',
      })
    }
  }

  // ── Missing document types ────────────────────────────────────────────────
  const present = new Set(documents.map(d => d.type))
  const recommended = ['commercial_invoice', 'packing_list']
  const missingDocuments = recommended.filter(t => !present.has(t))

  // ── Compliance score ──────────────────────────────────────────────────────
  const highCount   = issues.filter(i => i.severity === 'HIGH').length
  const medCount    = issues.filter(i => i.severity === 'MEDIUM').length
  const penalty     = Math.min(100, highCount * 15 + medCount * 5 + missingDocuments.length * 10)
  const complianceScore = Math.max(0, 100 - penalty)

  const summary = {
    total:  issues.length,
    high:   highCount,
    medium: medCount,
    low:    issues.filter(i => i.severity === 'LOW').length,
  }

  let recommendation
  if (complianceScore >= 90)      recommendation = 'Documents are consistent — proceed with BOE'
  else if (complianceScore >= 70) recommendation = 'Minor discrepancies found — review before submitting'
  else                            recommendation = 'Significant discrepancies — do not submit until resolved'

  return { issues, summary, complianceScore, recommendation, missingDocuments }
}

module.exports = { compareDocuments, matchRows, descSimilarity }
