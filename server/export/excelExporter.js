'use strict'

const XLSX = require('xlsx')

/* ── Formatting helpers ─────────────────────────────────────────────────── */
const fmtUSD = (v) => (v != null && v !== '' ? `$${Number(v).toFixed(2)}` : '')
const fmtPct = (v) => (v != null && v !== '' ? `${(Number(v) * 100).toFixed(1)}%` : '')
const fmtNum = (v) => (v != null && v !== '' ? Number(v) : '')
const fmtDate = (v) => {
  if (!v) return ''
  try { return new Date(v).toLocaleDateString('en-GB') } catch { return String(v) }
}
const fmtStr = (v) => (v != null ? String(v) : '')

/* ── Cell style presets (xlsx-style compatible, works with SheetJS CE) ───── */
// SheetJS Community Edition doesn't support full cell styles, but we can apply
// column widths, freeze panes, and AutoFilter — the most useful features.

function colWidths(ws, widths) {
  ws['!cols'] = widths.map(w => ({ wch: w }))
}

/* ── Section header row helper ──────────────────────────────────────────── */
function sectionRow(label) {
  return [label, '', '', '', '', '', '', '', '', '', '', '']
}

/**
 * Build an Excel workbook Buffer for the given worksheet data object.
 * @param {object} ws — worksheet row from DB (line_items already parsed as array)
 * @returns {Buffer} — xlsx file buffer
 */
function buildWorkbook(ws) {
  const wb = XLSX.utils.book_new()

  const items    = Array.isArray(ws.line_items) ? ws.line_items : []
  const today    = new Date().toLocaleDateString('en-GB')
  const company  = fmtStr(ws.company_name)
  const genBy    = fmtStr(ws.created_by_name)

  /* ════════════════════════════════════════════════════════════
     SHEET 1 — CUSTOMS WORKSHEET (overview)
  ════════════════════════════════════════════════════════════ */
  const sheet1 = [
    ['LUNARAE CUSTOMS INTELLIGENCE PLATFORM', '', '', ''],
    [company, '', 'Generated:', today],
    ['CUSTOMS DECLARATION WORKSHEET', '', '', ''],
    ['', '', '', ''],

    ['SHIPMENT DETAILS', '', '', ''],
    ['Field',             'Value', 'Field',              'Value'],
    ['Importer',          fmtStr(ws.importer),    'Exporter',      fmtStr(ws.exporter)],
    ['Consignee',         fmtStr(ws.consignee),   'Supplier',      fmtStr(ws.supplier)],
    ['Invoice No.',       fmtStr(ws.invoice_number), 'Invoice Date', fmtDate(ws.invoice_date)],
    ['Transport Mode',    fmtStr(ws.transport_mode), 'Incoterms',   fmtStr(ws.incoterms)],
    ['Origin Country',    fmtStr(ws.country_of_origin), 'Export Country', fmtStr(ws.country_of_export)],
    ['Destination',       fmtStr(ws.destination), 'Currency',      fmtStr(ws.currency)],
    ['', '', '', ''],

    ['FINANCIAL SUMMARY', '', '', ''],
    ['Item',              'USD', 'ZWG', 'Notes'],
    ['Invoice Value',     fmtUSD(ws.invoice_value_usd), '', ''],
    ['Freight',           fmtUSD(ws.freight_usd),       '', ''],
    ['Insurance',         fmtUSD(ws.insurance_usd),     '', ''],
    ['CIF Value',         fmtUSD(ws.cif_value_usd),     '', 'Cost + Insurance + Freight'],
    ['Total Customs Duty',fmtUSD(ws.total_duty_usd),    '', ''],
    ['Total VAT',         fmtUSD(ws.total_vat_usd),     '', ''],
    ['Total Surtax',      fmtUSD(ws.total_surtax_usd),  '', ''],
    ['TOTAL PAYABLE',     fmtUSD(ws.total_payable_usd), fmtStr(ws.total_payable_zwg ? `ZWG ${Number(ws.total_payable_zwg).toFixed(2)}` : ''), 'Duties + VAT + Surtax'],
    ['RBZ Exchange Rate', fmtStr(ws.exchange_rate ? `1 USD = ZWG ${Number(ws.exchange_rate).toFixed(4)}` : 'N/A'), '', ''],
    ['', '', '', ''],

    ['REVIEW STATUS', '', '', ''],
    ['Status',            fmtStr(ws.status?.toUpperCase()), '', ''],
    ['Prepared by',       genBy, 'Date', fmtDate(ws.created_at)],
    ['Reviewed by',       fmtStr(ws.reviewed_by_name), 'Date', fmtDate(ws.reviewed_at)],
    ['Approved by',       fmtStr(ws.approved_by_name), 'Date', fmtDate(ws.approved_at)],
    ['Notes',             fmtStr(ws.notes), '', ''],
  ]

  const ws1 = XLSX.utils.aoa_to_sheet(sheet1)
  ws1['!cols'] = [{ wch: 22 }, { wch: 28 }, { wch: 22 }, { wch: 28 }]
  ws1['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 3 } },
    { s: { r: 4, c: 0 }, e: { r: 4, c: 3 } },
    { s: { r: 13, c: 0 }, e: { r: 13, c: 3 } },
    { s: { r: 25, c: 0 }, e: { r: 25, c: 3 } },
  ]
  XLSX.utils.book_append_sheet(wb, ws1, 'Worksheet')

  /* ════════════════════════════════════════════════════════════
     SHEET 2 — CARGO LINES
  ════════════════════════════════════════════════════════════ */
  const cargoHeader = [
    'Line',
    'Description',
    'HS Code',
    'HS Description / Classification',
    'Qty',
    'Unit',
    'Unit Value (USD)',
    'FOB Value (USD)',
    'CIF Value (USD)',
    'Origin',
    'Weight (kg)',
    'CBCA Required',
    'Import Licence',
    'Compliance',
    'AI Confidence (%)',
    'Review Required',
    'Source',
  ]

  const cargoRows = items.map((item, i) => [
    fmtNum(item.line_no || i + 1),
    fmtStr(item.description || item.desc || ''),
    fmtStr(item.hs_code || ''),
    fmtStr(item.hs_description || item.desc_from_kb || ''),
    fmtNum(item.quantity || item.qty || ''),
    fmtStr(item.unit || 'units'),
    fmtNum(item.unit_value_usd || ''),
    fmtNum(item.fob_value_usd || item.value || ''),
    fmtNum(item.cif_value_usd || ''),
    fmtStr(item.origin || ws.country_of_origin || ''),
    fmtNum(item.weight || ''),
    item.cbca_required ? 'YES' : 'NO',
    item.import_licence_required ? 'YES' : 'NO',
    fmtStr(item.compliance_status || 'CLEAR'),
    fmtNum(item.confidence != null ? Number(item.confidence).toFixed(0) : ''),
    item.review_required ? 'YES' : '',
    fmtStr(item._source || item.source || ''),
  ])

  const ws2 = XLSX.utils.aoa_to_sheet([cargoHeader, ...cargoRows])
  ws2['!cols'] = [
    { wch: 6 }, { wch: 40 }, { wch: 12 }, { wch: 30 },
    { wch: 8 }, { wch: 8 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
    { wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 14 },
    { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 10 },
  ]
  ws2['!freeze'] = { xSplit: 0, ySplit: 1 } // freeze header row
  if (items.length) {
    ws2['!autofilter'] = { ref: `A1:Q${items.length + 1}` }
  }
  XLSX.utils.book_append_sheet(wb, ws2, 'Cargo Lines')

  /* ════════════════════════════════════════════════════════════
     SHEET 3 — TAX CALCULATION
  ════════════════════════════════════════════════════════════ */
  const taxHeader = [
    'Line', 'Description', 'HS Code',
    'CIF (USD)', 'Duty Rate', 'Customs Duty (USD)', 'Excise (USD)',
    'VAT Base (USD)', 'VAT (USD)',
    'Surtax (USD)', 'Total Tax (USD)',
  ]

  const taxRows = items.map((item, i) => {
    const cif      = Number(item.cif_value_usd || 0)
    const duty     = Number(item.customs_duty_usd || 0)
    const excise   = Number(item.excise_usd || 0)
    const vat      = Number(item.vat_usd || 0)
    const surtax   = Number(item.surtax_usd || 0)
    const total    = duty + excise + vat + surtax
    return [
      fmtNum(item.line_no || i + 1),
      fmtStr(item.description || item.desc || ''),
      fmtStr(item.hs_code || ''),
      cif     || '',
      fmtPct(item.duty_rate),
      duty    || '',
      excise  || '',
      fmtNum(item.vat_base_usd || ''),
      vat     || '',
      surtax  || '',
      total   || '',
    ]
  })

  // Totals row
  if (taxRows.length) {
    const sumCol = (col) => taxRows.reduce((s, r) => s + (Number(r[col]) || 0), 0)
    taxRows.push([
      '', 'TOTALS', '',
      sumCol(3).toFixed(2),
      '',
      sumCol(5).toFixed(2),
      sumCol(6).toFixed(2),
      sumCol(7) || '',
      sumCol(8).toFixed(2),
      sumCol(9).toFixed(2),
      sumCol(10).toFixed(2),
    ])
  }

  const ws3 = XLSX.utils.aoa_to_sheet([taxHeader, ...taxRows])
  ws3['!cols'] = [
    { wch: 6 }, { wch: 35 }, { wch: 12 },
    { wch: 12 }, { wch: 10 }, { wch: 16 },
    { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 },
  ]
  ws3['!freeze'] = { xSplit: 0, ySplit: 1 }
  XLSX.utils.book_append_sheet(wb, ws3, 'Tax Calculation')

  /* ════════════════════════════════════════════════════════════
     SHEET 4 — CLASSIFICATION DETAILS
  ════════════════════════════════════════════════════════════ */
  const classHeader = [
    'Line', 'Description', 'HS Code', 'Confidence (%)',
    'Source', 'AI HS', 'Approved HS', 'Review Status', 'Reviewer', 'Reasoning',
    'Needs AI Review', 'CBCA', 'Licence', 'Compliance', 'Tariff Notes',
  ]

  const classRows = items.map((item, i) => [
    fmtNum(item.line_no || i + 1),
    fmtStr(item.description || item.desc || ''),
    fmtStr(item.hs_code || ''),
    item.confidence != null ? Number(item.confidence).toFixed(0) : '',
    fmtStr(item._source || item.source || 'engine'),
    fmtStr(item.original_ai_hs || item.ai_hs_code || ''),
    fmtStr(item.approved_hs || ''),
    fmtStr(item.review_status || ''),
    fmtStr(item.reviewer || ''),
    fmtStr(item.classification_reasoning || item.ai_reasoning || ''),
    item.review_required ? 'YES' : 'NO',
    item.cbca_required   ? 'YES' : 'NO',
    item.import_licence_required ? 'YES' : 'NO',
    fmtStr(item.compliance_status || 'CLEAR'),
    fmtStr(item.permit_notes || ''),
  ])

  const ws4 = XLSX.utils.aoa_to_sheet([classHeader, ...classRows])
  ws4['!cols'] = [
    { wch: 6 }, { wch: 40 }, { wch: 12 }, { wch: 14 },
    { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 48 },
    { wch: 14 }, { wch: 8 }, { wch: 10 }, { wch: 18 }, { wch: 30 },
  ]
  ws4['!freeze'] = { xSplit: 0, ySplit: 1 }
  XLSX.utils.book_append_sheet(wb, ws4, 'Classification')

  /* ════════════════════════════════════════════════════════════
     SHEET 5 — FINANCIAL SUMMARY
  ════════════════════════════════════════════════════════════ */
  const exchangeRate = Number(ws.exchange_rate) || null
  const finRows = [
    ['FINANCIAL SUMMARY', ''],
    ['Company',           company],
    ['Invoice No.',       fmtStr(ws.invoice_number)],
    ['Date Generated',    today],
    ['', ''],
    ['CUSTOMS VALUE CALCULATION', ''],
    ['Invoice Value (USD)',    fmtUSD(ws.invoice_value_usd)],
    ['+ Freight (USD)',        fmtUSD(ws.freight_usd)],
    ['+ Insurance (USD)',      fmtUSD(ws.insurance_usd)],
    ['= CIF Value (USD)',      fmtUSD(ws.cif_value_usd)],
    ['', ''],
    ['DUTY CALCULATION', ''],
    ['Customs Duty (USD)',     fmtUSD(ws.total_duty_usd)],
    ['Excise (USD)',           fmtUSD(items.reduce((sum, item) => sum + Number(item.excise_usd || 0), 0))],
    ['VAT (USD)',              fmtUSD(ws.total_vat_usd)],
    ['Surtax (USD)',           fmtUSD(ws.total_surtax_usd)],
    ['TOTAL PAYABLE (USD)',    fmtUSD(ws.total_payable_usd)],
    ['', ''],
    ['ZWG EQUIVALENT', ''],
    ['RBZ Exchange Rate',      exchangeRate ? `1 USD = ZWG ${exchangeRate.toFixed(4)}` : 'Not set'],
    ['TOTAL PAYABLE (ZWG)',    ws.total_payable_zwg ? `ZWG ${Number(ws.total_payable_zwg).toFixed(2)}` : 'N/A'],
    ['', ''],
    ['CARGO SUMMARY', ''],
    ['Total Lines',            items.length],
    ['Lines Needing Review',   items.filter(it => it.review_required).length],
    ['CBCA Required Lines',    items.filter(it => it.cbca_required).length],
    ['Licence Required Lines', items.filter(it => it.import_licence_required).length],
    ['', ''],
    ['DISCLAIMER', ''],
    ['', 'This worksheet is generated by Lunarae AI for guidance only.'],
    ['', 'Final classification and duty assessment is the responsibility of the clearing agent.'],
    ['', 'Verify all HS codes and duty rates against the current Zimbabwe tariff schedule.'],
  ]

  const ws5 = XLSX.utils.aoa_to_sheet(finRows)
  ws5['!cols'] = [{ wch: 28 }, { wch: 32 }]
  XLSX.utils.book_append_sheet(wb, ws5, 'Financial Summary')

  /* ── Write to buffer ──────────────────────────────────────────────────── */
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
}

module.exports = { buildWorkbook }
