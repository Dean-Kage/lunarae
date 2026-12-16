'use strict'
// ASYCUDA taxation lines: 101/102/103 by default; other taxes only once an admin sets their code.
const { generateXml, taxationLines } = require('../../export/asycudaXmlExporter')
const { cleanCodes, DEFAULT_TAX_CODES } = require('../../export/asycudaTaxCodes')
let pass = 0, fail = 0
const check = (ok, msg) => { ok ? pass++ : fail++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`) }
const codesIn = x => (x.match(/<Duty_tax_code>([^<]+)/g) || []).map(s => s.replace('<Duty_tax_code>', ''))

const item = { hs_code: '04032000', description: 'Yoghurt', quantity: 10, fob_value_usd: 1000, cif_value_usd: 1100,
  duty_rate: 0.4, customs_duty_usd: 440, surtax_rate: 0.3, surtax_usd: 330, vat_base_usd: 1540, vat_usd: 238.7, presumptive_tax_usd: 220 }
const ws = { id: 1, currency: 'USD', invoice_value_usd: 1000, cif_value_usd: 1100, line_items: [item] }

console.log('\nASYCUDA tax codes')
let x = generateXml(ws, 1)
check(codesIn(x).join() === '101,102,103', 'defaults: duty 101, VAT 102, then surtax 103')
check(/<Item_taxes_amount>1008.70</.test(x), 'item tax total = emitted lines only (presumptive tax has no code)')
x = generateXml(ws, 1, { ...DEFAULT_TAX_CODES, presumptive_tax: 'PTX' })
check(codesIn(x).join() === '101,102,103,PTX' && /<Item_taxes_amount>1228.70</.test(x), 'presumptive tax code set → line emitted and totalled')
check(taxationLines(item, 1).omitted.join() === 'presumptive_tax', 'omitted taxes are reported')
const t = taxationLines({ ...item, surtax_usd: 0 }, 2)
check(!/>103</.test(t.xml) && /<Duty_tax_Base>2200.00</.test(t.xml), 'no surtax → no 103 line; bases in national currency')
check(cleanCodes({ excise: ' ex1 ' }).excise === 'EX1', 'codes are trimmed and upper-cased')
let err = ''; try { cleanCodes({ duty: '' }) } catch (e) { err = e.message }
check(/required/.test(err), 'duty code cannot be blank')
err = ''; try { cleanCodes({ vehicle_surcharge: '102' }) } catch (e) { err = e.message }
check(/more than one/.test(err), 'one code cannot be used for two taxes')
err = ''; try { cleanCodes({ stamp: '9' }) } catch (e) { err = e.message }
check(/Unknown/.test(err), 'unknown tax rejected')
console.log(`\nASYCUDA tax codes: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
