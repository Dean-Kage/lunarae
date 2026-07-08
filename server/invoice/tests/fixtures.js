'use strict'

/**
 * Test fixtures — representative invoice samples collected from real-world use.
 * Each fixture defines: text, expectedRows, expectedTotal, description.
 */

// ── Fixture 1: Chemical Packing List (original regression case) ──────────────
const CHEMICAL_INVOICE = {
  description: 'Chemical Packing List — tab-aligned with header',
  text: `
PROFORMA INVOICE

Invoice No: PI-2024-1234
Date: January 15, 2024

Exporter: CHEMICAL PRODUCTS INTERNATIONAL LTD
Address: 88 Industrial Zone, Shanghai 200000

Consignee: LUNARAE TEST COMPANY
Address: 10 Harare Drive, Harare, Zimbabwe

DESCRIPTION                QUANTITY    PACKAGES    TOTAL (USD)
POLYVINYL ALCOHOL          2           1           5200.00
WATER REDUCER              14          7           4580.31
STABILIZER                 1           1           648.95
NORMAL MODIFIED STARCH     728         364         3638.00

GRAND TOTAL USD                                    14067.26

Bank Details: ABC Bank, Account 123456
`,
  expectedRowCount: 4,
  expectedTotal:    14067.26,
  expectedDescs:    ['POLYVINYL ALCOHOL', 'WATER REDUCER', 'STABILIZER', 'NORMAL MODIFIED STARCH'],
  expectedQtys:     { 'POLYVINYL ALCOHOL': 2, 'WATER REDUCER': 14, 'STABILIZER': 1, 'NORMAL MODIFIED STARCH': 728 },
  expectedValues:   { 'POLYVINYL ALCOHOL': 5200.00, 'WATER REDUCER': 4580.31, 'STABILIZER': 648.95, 'NORMAL MODIFIED STARCH': 3638.00 },
}

// ── Fixture 2: Cosmetics Invoice — single-space alignment, $ currency ────────
const COSMETICS_INVOICE = {
  description: 'Cosmetics Invoice — single-space columns, $ prefix',
  text: `
COMMERCIAL INVOICE

Supplier: BEAUTY INTERNATIONAL CO.
Buyer: HARARE COSMETICS IMPORTERS

No.  Description           Qty  Unit Price  Total USD
1    FACE CREAM             28   $11.14      $311.92
2    BODY LOTION            50   $8.50       $425.00
3    HAND SANITIZER         100  $2.20       $220.00
4    LIP BALM               200  $1.50       $300.00
5    SHAMPOO 500ML          75   $4.80       $360.00

SUBTOTAL                                    $1616.92
`,
  expectedRowCount: 5,
  expectedTotal:    1616.92,
  expectedDescs:    ['FACE CREAM', 'BODY LOTION', 'HAND SANITIZER', 'LIP BALM', 'SHAMPOO 500ML'],
  expectedQtys:     { 'FACE CREAM': 28, 'BODY LOTION': 50, 'HAND SANITIZER': 100 },
  expectedValues:   { 'FACE CREAM': 311.92, 'BODY LOTION': 425.00, 'SHAMPOO 500ML': 360.00 },
}

// ── Fixture 3: Pipe-separated invoice ────────────────────────────────────────
const PIPE_INVOICE = {
  description: 'Pipe-separated invoice layout',
  text: `
INVOICE #INV-2024-005
Date: 2024-03-15

| Item | Description | Qty | Unit Price | Amount |
| 1 | STAINLESS STEEL POTS | 24 | 15.50 | 372.00 |
| 2 | ALUMINIUM FRYING PAN | 36 | 8.75 | 315.00 |
| 3 | WOODEN SPOON SET | 48 | 3.20 | 153.60 |
| 4 | KITCHEN KNIFE SET | 12 | 22.00 | 264.00 |

GRAND TOTAL: 1104.60
`,
  expectedRowCount: 4,
  expectedTotal:    1104.60,
  expectedDescs:    ['STAINLESS STEEL POTS', 'ALUMINIUM FRYING PAN', 'WOODEN SPOON SET', 'KITCHEN KNIFE SET'],
  expectedValues:   { 'STAINLESS STEEL POTS': 372.00, 'ALUMINIUM FRYING PAN': 315.00 },
}

// ── Fixture 4: Numbered invoice ───────────────────────────────────────────────
const NUMBERED_INVOICE = {
  description: 'Numbered item rows with HS codes',
  text: `
COMMERCIAL INVOICE

1 CHOCOLATE 18069010 510 3.59
2 FACE CREAM 33049900 28 11.14 311.92
3 BODY LOTION 33049900 50 8.50 425.00
4 SHAMPOO 33051000 75 4.80 360.00
5 HAND SANITIZER 38089190 100 2.20 220.00

TOTAL: 1316.92
`,
  expectedRowCount: 5,
  expectedDescs:    ['CHOCOLATE', 'FACE CREAM', 'BODY LOTION', 'SHAMPOO', 'HAND SANITIZER'],
}

// ── Fixture 5: Metadata exclusion test ───────────────────────────────────────
const METADATA_EXCLUSION = {
  description: 'Invoice with extensive metadata — none should appear as products',
  text: `
PROFORMA INVOICE

Invoice No: INV-2024-9999
Invoice Date: 15 January 2024
Exporter: XYZ TRADING LTD
Address: 100 Main St, Guangzhou
Phone: +86 20 1234 5678
Consignee: ABC IMPORTERS
Notify Party: SAME AS CONSIGNEE
Port of Loading: GUANGZHOU
Port of Discharge: BEITBRIDGE
Country of Origin: CHINA

Description       Qty   Unit Price   Amount USD
FACE CREAM        28    11.14        311.92
BODY LOTION       50    8.50         425.00

Grand Total USD                      736.92

Payment Terms: 30 Days
Bank Name: Bank of China
SWIFT: BKCHCNBJ
Signature: _________________
`,
  expectedRowCount: 2,
  expectedTotal:    736.92,
  expectedDescs:    ['FACE CREAM', 'BODY LOTION'],
  forbiddenDescs:   ['INVOICE NO', 'EXPORTER', 'ADDRESS', 'PHONE', 'CONSIGNEE', 'PAYMENT', 'BANK', 'SWIFT', 'SIGNATURE'],
}

// ── Fixture 6: Excel/CSV table (table objects) ────────────────────────────────
const EXCEL_TABLE = {
  description: 'Excel table objects (simulated from xlsx extractor)',
  text: '',
  tables: [{
    name: 'Invoice',
    rows: [
      ['No.', 'Description', 'HS Code', 'Qty', 'Unit Price', 'Total'],
      ['1', 'POLYESTER FABRIC', '54076900', '500', '2.50', '1250.00'],
      ['2', 'COTTON THREAD', '52010091', '200', '1.20', '240.00'],
      ['3', 'BUTTONS PLASTIC', '39262010', '1000', '0.05', '50.00'],
      ['', 'GRAND TOTAL', '', '', '', '1540.00'],
    ],
  }],
  expectedRowCount: 3,
  expectedTotal:    1540.00,
  expectedDescs:    ['POLYESTER FABRIC', 'COTTON THREAD', 'BUTTONS PLASTIC'],
  expectedValues:   { 'POLYESTER FABRIC': 1250.00, 'COTTON THREAD': 240.00, 'BUTTONS PLASTIC': 50.00 },
}

// ── Fixture 7: Luzern invoice — PDF collapses QTY+UNIT_PRICE into DESCRIPTION ─
//
// Some PDF extractors produce rows where QTY and UNIT_PRICE are concatenated
// directly after the description because column spacing is not preserved for
// data rows (only the header keeps alignment).
//
// Extracted line example: "1    face cream2811.14  311.92"
//   Expected: desc="face cream"  qty=28  unitPrice=11.14  value=311.92
//
// The Amount column (311.92) is the reliable anchor. "2811.14" is resolved:
//   split at i=2 → qty=28, unitPrice=11.14, 28×11.14=311.92 ✓
const LUZERN_INVOICE = {
  description: 'Luzern invoice — PDF-collapsed QTY+UNIT_PRICE in description (table column mapping fix)',
  text: `
LUZERN TRADING CO.
COMMERCIAL INVOICE

Invoice No: LZ-2024-0891
Date: 10 January 2024
Exporter: LUZERN TRADING CO.
Consignee: HARARE BEAUTY IMPORTS PVT LTD

NO   DESCRIPTION        QTY   UNIT PRICE   AMOUNT USD
1    face cream2811.14  311.92
2    perfume8120.30     1644.30
3    hair wax27918.53   5169.87

GRAND TOTAL USD        7126.09
`,
  expectedRowCount:   3,
  expectedTotal:      7126.09,
  expectedDescs:      ['face cream', 'perfume', 'hair wax'],
  expectedQtys:       { 'face cream': 28, 'perfume': 81, 'hair wax': 279 },
  expectedValues:     { 'face cream': 311.92, 'perfume': 1644.30, 'hair wax': 5169.87 },
  expectedUnitPrices: { 'face cream': 11.14, 'perfume': 20.30, 'hair wax': 18.53 },
}

// ── Fixture 8: Chinese export invoice (CJK characters) ───────────────────────
const CHINESE_INVOICE = {
  description: 'Chinese export invoice with CJK characters and USD values',
  text: `
COMMERCIAL INVOICE / 商业发票

Invoice No: CN-2024-5678
Exporter: 上海美华贸易有限公司  SHANGHAI MEIHUA TRADING CO., LTD
Consignee: HARARE GENERAL TRADING PVT LTD

Description       Qty   Unit Price   Amount USD
FACE CREAM 护肤霜    28    11.14        311.92
BODY LOTION 润体乳   50    8.50         425.00
SHAMPOO 洗发水       75    4.80         360.00

TOTAL USD                              1096.92
`,
  expectedRowCount: 3,
  expectedTotal:    1096.92,
  expectedDescs:    ['FACE CREAM', 'BODY LOTION', 'SHAMPOO'],
}

// ── Fixture 9: South African invoice (ZAR origin with USD billing) ────────────
const SA_INVOICE = {
  description: 'South African supplier invoice with USD total',
  text: `
PROFORMA INVOICE

Supplier: SOUTH AFRICAN PLASTICS PTY LTD
Buyer: XYZ IMPORTERS HARARE

Item  Description                 Qty   Unit Price  Total USD
1     PVC CONDUIT PIPE            500   0.85        425.00
2     ELECTRICAL CABLE 2.5MM      200   3.20        640.00
3     JUNCTION COVER PLASTIC       150   1.50        225.00
4     CABLE TIES 200MM             50   2.10        105.00

TOTAL USD                                           1395.00
`,
  expectedRowCount: 4,
  expectedDescs:    ['PVC CONDUIT PIPE', 'ELECTRICAL CABLE', 'JUNCTION COVER', 'CABLE TIES'],
  expectedQtys:     { 'PVC CONDUIT PIPE': 500, 'ELECTRICAL CABLE': 200 },
  expectedTotal:    1395.00,
}

// ── Fixture 10: Zimbabwe local invoice (ZWG currency) ─────────────────────────
const ZIMBABWE_INVOICE = {
  description: 'Zimbabwe domestic invoice denominated in ZWG',
  text: `
TAX INVOICE

Seller: HARARE WHOLESALE DISTRIBUTORS
Buyer: CORNER STORE SUPPLIERS

Description             Qty   Unit Price ZWG   Total ZWG
COOKING OIL 2L          100   850.00            85000.00
SUGAR 2KG               200   450.00            90000.00
FLOUR 10KG               50   1200.00           60000.00
SALT 500G               300   85.00             25500.00

GRAND TOTAL ZWG                                 260500.00
`,
  expectedRowCount: 4,
  expectedDescs:    ['COOKING OIL', 'SUGAR', 'FLOUR', 'SALT'],
  expectedTotal:    260500.00,
}

// ── Fixture 11: No-header invoice (fallback parser test) ──────────────────────
const NO_HEADER_INVOICE = {
  description: 'Invoice without column headers — fallback parser test',
  text: `
INVOICE INV-2024-0099

POLYESTER FABRIC     500   2.50    1250.00
COTTON THREAD        200   1.20     240.00
BUTTONS PLASTIC     1000   0.05      50.00

TOTAL                                      1540.00
`,
  expectedRowCount: 3,
  expectedDescs:    ['POLYESTER FABRIC', 'COTTON THREAD', 'BUTTONS PLASTIC'],
  expectedTotal:    1540.00,
}

// ── Fixture 12: Multi-currency invoice ───────────────────────────────────────
const MULTI_CURRENCY_INVOICE = {
  description: 'Invoice with mixed currency references (USD dominant)',
  text: `
COMMERCIAL INVOICE

Exporter: GUANGZHOU BEAUTY INTERNATIONAL
Consignee: LUSAKA BEAUTY SUPPLIES

No.  Description        Qty  Unit Price  Total
1    PERFUME EAU 50ML   100  USD 8.50    USD 850.00
2    FOUNDATION SPF30   200  USD 4.20    USD 840.00
3    LIPSTICK SET        50  USD 12.00   USD 600.00

TOTAL USD                               USD 2290.00
`,
  expectedRowCount: 3,
  expectedTotal:    2290.00,
  expectedDescs:    ['PERFUME', 'FOUNDATION', 'LIPSTICK'],
  expectedValues:   { 'PERFUME': 850.00, 'FOUNDATION': 840.00, 'LIPSTICK': 600.00 },
}

// ── Fixture 13: Wrapped-description invoice ───────────────────────────────────
const WRAPPED_DESCRIPTION_INVOICE = {
  description: 'Invoice where descriptions wrap onto a second line',
  text: `
PACKING LIST / COMMERCIAL INVOICE

Description                     HS Code    Qty  Unit Price  Total USD
PHARMACEUTICAL GRADE             3003.9010   50   15.50      775.00
SODIUM CHLORIDE NaCl 99.5%
AGRICULTURAL FERTILIZER          3105.2000  200    8.20     1640.00
AMMONIUM NITRATE GRANULAR

TOTAL                                                        2415.00
`,
  expectedRowCount: 2,
  expectedDescs:    ['PHARMACEUTICAL', 'AGRICULTURAL'],
  expectedTotal:    2415.00,
}

module.exports = {
  CHEMICAL_INVOICE,
  COSMETICS_INVOICE,
  PIPE_INVOICE,
  NUMBERED_INVOICE,
  METADATA_EXCLUSION,
  EXCEL_TABLE,
  LUZERN_INVOICE,
  CHINESE_INVOICE,
  SA_INVOICE,
  ZIMBABWE_INVOICE,
  NO_HEADER_INVOICE,
  MULTI_CURRENCY_INVOICE,
  WRAPPED_DESCRIPTION_INVOICE,
}
