'use strict'
// Route suggestion (customs/entryRoute.js): gateway port → usual Zimbabwe port of entry and mode at the border.
const { suggestRoute, GATEWAYS } = require('../../customs/entryRoute')
const { detectIncoterm } = require('../../customs/valuation')
let pass = 0, fail = 0
const check = (ok, msg) => { ok ? pass++ : fail++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`) }
const PORTS = ['Beitbridge', 'Forbes (Mutare)', 'Chirundu', 'Plumtree', 'Victoria Falls', 'Harare Airport', 'Bulawayo Airport', 'Joshua Nkomo Airport']

console.log('\nCorridors')
const yiwu = 'CONSIGNEE\nLUZERN ENTERPRISES PRIVATE LIMITED\nCONTAINER  NUMBER\nECMU5137251\nTEL：+263784006317  CIF to Beira\nNO.  ITEMS'
const inc = detectIncoterm(yiwu)
const b = suggestRoute(yiwu, { incotermMatch: inc.match })
check(b && b.gateway === 'Beira' && b.portOfEntry === 'Forbes (Mutare)', 'CIF to Beira → Forbes (Mutare)')
check(b && b.borderMode === 'Road' && b.altBorderMode === 'Rail' && b.legs.join('>') === 'Sea>Road', 'Beira: sea then road (or rail) — multimodal')
check(b && /Incoterm place/.test(b.reason) && b.seaEvidence === true, 'reason cites the Incoterm; container number is sea evidence')
const d = suggestRoute('Port of loading: Ningbo\nPort of discharge: Durban\nFinal destination: Harare')
check(d && d.gateway === 'Durban' && d.portOfEntry === 'Beitbridge' && d.confidence === 'high', 'discharge Durban → Beitbridge')
const jt = 'DAP Johannesburg\nTruck: ABC123'
const j = suggestRoute(jt, { incotermMatch: detectIncoterm(jt).match })
check(j && j.portOfEntry === 'Beitbridge' && j.legs.join() === 'Road', 'Johannesburg by road → Beitbridge, single mode')
check(suggestRoute('Delivery: Lusaka, Zambia').portOfEntry === 'Chirundu', 'Lusaka → Chirundu')
check(suggestRoute('From Gaborone').portOfEntry === 'Plumtree', 'Gaborone → Plumtree')
check(suggestRoute('POD: Walvis Bay').confidence === 'check', 'Walvis Bay: several routes → asks to confirm')
check(suggestRoute('POD: Dar es Salaam').portOfEntry === 'Chirundu', 'Dar es Salaam → Chirundu (confirm)')
const a = suggestRoute('AIR WAYBILL 176-12345678\nHarare')
check(a && a.borderMode === 'Air' && a.portOfEntry === null, 'air waybill → Air, airport left to the user')
check(suggestRoute('face cream 28 11.14\nTotal 311.92') === null, 'no route clue → no suggestion')
check(suggestRoute('') === null, 'empty text is safe')
check(GATEWAYS.every(g => PORTS.includes(g.port)), 'every suggested port is one the BOE page offers')
check(GATEWAYS.every(g => ['Road', 'Rail'].includes(g.border)), 'mode at the border is always road or rail for land/sea gateways')

console.log('\nAddresses are not routes')
check(suggestRoute('EDA HOME (PTY)LTD\nSHOP 33 PLOT 64261 UNIT 2 BLOCK 3\nINDUSTRIAL GABORONE\nTEL:0026776095596') === null, 'a company address in Gaborone → no Plumtree suggestion')
check(suggestRoute('Supplier: ABC Trading, 12 Main Road, Johannesburg') === null, 'supplier address in Johannesburg → no route guessed')
check(suggestRoute('Final destination: Gaborone').portOfEntry === 'Plumtree', 'a labelled destination still counts')
check(suggestRoute('Shipment via Durban, trucked to Harare').portOfEntry === 'Beitbridge', 'a seaport named in plain text still counts')
console.log(`\nEntry route: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
