'use strict'
// Exporter / importer read from invoice text (invoice/parties.js) and the Incoterm on the same invoices.
const { extractParties, countryIn } = require('../../invoice/parties')
const { detectIncoterm } = require('../../customs/valuation')
let pass = 0, fail = 0
const check = (ok, msg) => { ok ? pass++ : fail++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`) }

// Text as the PDF extractor returns it for a real Yiwu → Bulawayo invoice (two columns merged per line)
const YIWU = `
CONSIGNEE
Date:2026/02/02
LUZERN  ENTERPRISES PRIVATE LIMITED  INVOICE NO:PX80415
28 JOSAIH CHINAMANO ROAD BELMONT  BULAWAYO,ZIMBABWE
CONTAINER  NUMBER
ECMU5137251
TEL：+263784006317  CIF to Beira
NO.  ITEMS
QUANTITY   (PKG)  UNIT PRICE (USD)  AMOUNT (USD)
1
face cream  28  $11.14 $311.92
$10,075.71
INVOICE
EXPORTER
CERTAIN HARVEST LIMITED
NO.1205 FUTIAN BUILDING FUTIAN ROAD YIWU ZHEJIANG CHINA
TEL:15024551445`

console.log('\nReal invoice layout (Yiwu → Bulawayo)')
const y = extractParties(YIWU)
check(y.importer && y.importer.name === 'LUZERN ENTERPRISES PRIVATE LIMITED', `consignee name, invoice number cut off (${y.importer && y.importer.name})`)
check(y.importer && /BULAWAYO/.test(y.importer.address) && y.importer.country === 'ZW', 'consignee address and country ZW')
check(y.exporter && y.exporter.name === 'CERTAIN HARVEST LIMITED', 'exporter name')
check(y.exporter && /^NO\.1205 FUTIAN/.test(y.exporter.address) && y.exporter.country === 'CN', 'exporter address kept ("NO.1205" is not the table\'s NO. column) and country CN')
const inc = detectIncoterm(YIWU)
check(inc.incoterm === 'CIF' && /Beira/.test(inc.match), 'Incoterm CIF read from "CIF to Beira"')

console.log('\nOther layouts')
const a = extractParties('COMMERCIAL INVOICE\nShipper: Guangzhou Bright Trading Co., Ltd\nRoom 501, Baiyun District, Guangzhou, China\nTel: 020-1234\n\nConsignee: Harare Hardware (Pvt) Ltd\n12 Kenneth Kaunda Ave, Harare, Zimbabwe\nNotify party: Same as consignee\nNO. DESCRIPTION QTY')
check(a.exporter.name === 'Guangzhou Bright Trading Co., Ltd' && a.exporter.country === 'CN', 'label and name on one line (Shipper:)')
check(a.importer.name === 'Harare Hardware (Pvt) Ltd' && a.importer.country === 'ZW', 'Consignee: on one line; notify party ignored')
const b = extractParties('Seller / Exporter\nSHREE EXPORTS PVT LTD\nMumbai, India\nBuyer\nMESSRS ZIMTRADE LTD   P.O. No: 4455\nBulawayo\nItem Description Qty')
check(b.exporter.name === 'SHREE EXPORTS PVT LTD' && b.exporter.country === 'IN', '"Seller / Exporter" label')
check(b.importer.name === 'ZIMTRADE LTD', '"Messrs" dropped and P.O. number cut off')
const c = extractParties('发货人：义乌市星辰贸易有限公司\n浙江省义乌市\n收货人: ABC LTD\nHarare ZIMBABWE')
check(c.exporter.name === '义乌市星辰贸易有限公司' && c.importer.name === 'ABC LTD', 'Chinese labels 发货人 / 收货人')
const d = extractParties('Bill to: Small Shop\nHarare\n\nConsignee: Real Importer Ltd\nMutare, Zimbabwe')
check(d.importer.name === 'Real Importer Ltd', 'an explicit Consignee wins over "Bill to"')
const e = extractParties('INVOICE\nface cream 28 11.14\nTotal 311.92')
check(e.exporter === null && e.importer === null, 'no labelled party → nothing guessed')
check(extractParties('').exporter === null, 'empty text is safe')

console.log('\nCountry from address')
check(countryIn('Bulawayo, Zimbabwe') === 'ZW', 'Zimbabwe → ZW (not the retired RH code)')
check(countryIn('Johannesburg, South Africa') === 'ZA', 'South Africa → ZA')
check(countryIn('Dubai, U.A.E') === 'AE' || countryIn('Dubai, UAE') === 'AE', 'UAE / Dubai → AE')
check(countryIn('Unit 4, Industrial Park') === null, 'no country named → null')

console.log(`\nInvoice parties: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
