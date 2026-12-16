'use strict'
// Learning engine: precedent matching, importers, store (fake DB), gate, evaluation.
const XLSX = require('xlsx')
const { PrecedentIndex } = require('../../learning/precedentIndex')
const { parseFile, clean } = require('../../learning/importers')
const { createPrecedentStore } = require('../../learning/precedentStore')
const engine = require('../../learning')
let pass = 0, fail = 0
const check = (ok, msg) => { ok ? pass++ : fail++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`) }

// ── fake MySQL for the two 0012 tables ──────────────────────────────────────
function fakeDb({ missing = false } = {}) {
  const batches = [], prec = []
  return {
    prec, batches,
    async query(sql, p = []) {
      if (missing) { const e = new Error('no table'); e.code = 'ER_NO_SUCH_TABLE'; throw e }
      const s = sql.replace(/\s+/g, ' ').trim()
      if (s.startsWith('INSERT INTO hs_precedent_batches')) { batches.push({ id: batches.length + 1, label: p[0], source_type: p[1], status: 'active' }); return [{ insertId: batches.length }] }
      if (s.startsWith('SELECT desc_key, hs_code FROM hs_precedents')) return [prec.filter(r => p.includes(r.desc_key))]
      if (s.startsWith('INSERT INTO hs_precedents')) {
        for (let i = 0; i < p.length; i += 8) prec.push({ id: prec.length + 1, batch_id: p[i], description: p[i + 1], desc_key: p[i + 2], hs_code: p[i + 3], in_tariff_book: p[i + 4], origin_country: p[i + 5], source_type: p[i + 6], occurrences: p[i + 7], status: 'active' })
        return [{ affectedRows: p.length / 8 }]
      }
      if (s.startsWith('UPDATE hs_precedents SET occurrences')) { const r = prec.find(x => x.desc_key === p[1] && x.hs_code === p[2]); r.occurrences += p[0]; r.status = 'active'; return [{ affectedRows: 1 }] }
      if (s.startsWith('UPDATE hs_precedent_batches SET rows_added')) return [{ affectedRows: 1 }]
      if (s.startsWith("UPDATE hs_precedent_batches SET status = 'undone'")) { const b = batches.find(x => x.id === p[0] && x.status === 'active'); if (b) b.status = 'undone'; return [{ affectedRows: b ? 1 : 0 }] }
      if (s.startsWith("UPDATE hs_precedents SET status = 'undone'")) { let n = 0; for (const r of prec) if (r.batch_id === p[0]) { r.status = 'undone'; n++ } return [{ affectedRows: n }] }
      if (s.startsWith('SELECT id, description, hs_code, occurrences, origin_country')) return [prec.filter(r => r.status === 'active' && r.in_tariff_book)]
      if (s.startsWith('SELECT id, description, desc_key, hs_code, occurrences')) return [prec.filter(r => r.status === 'active' && r.in_tariff_book)]
      throw new Error('unexpected SQL: ' + s.slice(0, 80))
    },
  }
}

;(async () => {
  console.log('\nMatching')
  const idx = new PrecedentIndex()
  const add = (d, h, n = 1) => idx.add({ description: d, hsCode: h, occurrences: n })
  add("Men's cotton T-shirts, knitted", '61091000', 3)
  add('Cotton t-shirts for women', '61091000', 2)
  add('T shirts 100% cotton assorted sizes', '61091000')
  add('Polyester T-shirts sports', '61099000', 2)
  add('Samsung Galaxy A15 smartphones', '85171300', 4)
  add('Mobile phones smartphones Tecno Spark', '85171300', 3)
  add('Solar panels 450W monocrystalline', '85414300', 2)
  add('Stainless steel electric kettle 1.7L', '85167100', 2)
  add('不锈钢电水壶', '85167100', 2)
  idx.build()
  let p = idx.predict('cotton tshirts mens')
  check(p.hsCode === '61091000' && engine.usable(p), `reworded + typo "cotton tshirts mens" → 6109.10.00 (confidence ${p && p.confidence})`)
  p = idx.predict('Tecno smartphone Spark 20')
  check(p.hsCode === '85171300' && engine.usable(p), 'smartphone of a known brand → 8517.13.00')
  p = idx.predict('monocrystalline solar panel 550w')
  check(p.hsCode === '85414300', 'solar panel with different wattage → 8541.43.00')
  p = idx.predict('电水壶 不锈钢')
  check(p && p.hsCode === '85167100', 'Chinese description matched on characters')
  p = idx.predict('frozen chicken quarters')
  check(!engine.usable(p), 'nothing similar → no suggestion (left to the other classifiers)')

  const split = new PrecedentIndex()
  split.add({ description: 'plastic storage box', hsCode: '39241000' }); split.add({ description: 'plastic storage box', hsCode: '39269090' })
  split.build()
  check(!engine.usable(split.predict('plastic storage box')), 'split evidence (two codes 50/50) → not used')
  const single = new PrecedentIndex(); single.add({ description: 'garden hose pipe green 20m', hsCode: '39173900' }); single.build()
  check(!engine.usable(single.predict('hose for garden watering')), 'one loosely similar precedent → not used')
  check(engine.usable(single.predict('Garden hose pipe green 20m')), 'one near-identical precedent → used')

  console.log('\nImporters')
  check(clean({ description: 'As per invoice', hsCode: '61091000' }).reason.startsWith('generic'), 'generic description rejected')
  check(/shorter/.test(clean({ description: 'Cotton shirts', hsCode: '6109' }).reason), 'code shorter than 8 digits rejected')
  check(clean({ description: 'Cotton shirts', hsCode: '6109.10.00' }).record.hsCode === '61091000', 'dotted code normalised')
  check(clean({ description: 'Old phones', hsCode: '85252010' }).record.inTariffBook === false, 'code not in the SI 203/2022 book flagged')
  const asy = `<?xml version="1.0"?><ASYCUDA><Item><Tarification><HScode><Commodity_code>61091000</Commodity_code><Precision_1>000</Precision_1></HScode></Tarification>
    <Goods_description><Country_of_origin_code>CN</Country_of_origin_code><Description_of_goods>T-SHIRTS</Description_of_goods><Commercial_Description>Mens cotton T-shirts</Commercial_Description></Goods_description></Item>
    <Item><Tarification><HScode><Commodity_code>85171300</Commodity_code></HScode></Tarification><Goods_description><Commercial_Description>Smartphones</Commercial_Description></Goods_description></Item></ASYCUDA>`
  let f = parseFile({ name: 'a.xml', buffer: Buffer.from(asy) })
  check(f.read === 2 && f.records[0].hsCode === '61091000' && f.records[0].description === 'Mens cotton T-shirts' && f.records[0].origin === 'CN', 'ASYCUDA XML: code, commercial description, origin')
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Worksheet 12'], [], ['Line', 'Description of Goods', 'Tariff Code', 'Origin', 'Value'],
    [1, 'Cooking oil sunflower 5L', '1512.19.10', 'ZA', 500], [2, 'See invoice', '39269090', 'ZA', 10], [3, 'Rice parboiled 25kg', '10063000', 'PK', 300]]), 'S1')
  f = parseFile({ name: 'w.xlsx', buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) })
  check(f.read === 3 && f.records.length === 2 && f.records[0].hsCode === '15121910' && f.rejected['generic description (e.g. "as per invoice")'] === 1, 'Excel: header found below a title row; generic line rejected; values ignored')
  check(!('value' in f.records[0]) && !('importer' in f.records[0]), 'only description, code and origin are kept')
  check(/Unsupported/.test(parseFile({ name: 'x.pdf', buffer: Buffer.from('x') }).error), 'unsupported file type explained')

  console.log('\nStore')
  const db = fakeDb()
  const st = createPrecedentStore({ db })
  let r = await st.importRecords([
    { description: 'Mens cotton T-shirts', hsCode: '61091000', inTariffBook: true, origin: 'CN' },
    { description: 'mens  COTTON t-shirts', hsCode: '61091000', inTariffBook: true, origin: 'CN' },
    { description: 'Smartphones Samsung', hsCode: '85171300', inTariffBook: true, origin: null },
    { description: 'Old phone code', hsCode: '85252010', inTariffBook: false, origin: null },
  ], { sourceType: 'asycuda_xml', files: 1, rowsRead: 4 })
  check(r.added === 3 && db.prec.find(x => x.hs_code === '61091000').occurrences === 2, 'same description (case/space) counted once with occurrences 2')
  r = await st.importRecords([{ description: 'Mens cotton t-shirts', hsCode: '61091000', inTariffBook: true }], { sourceType: 'worksheet' })
  check(r.added === 0 && r.duplicate === 1 && db.prec.find(x => x.hs_code === '61091000').occurrences === 3, 'second import of a known line adds evidence, not a duplicate row')
  let ix = await st.getIndex()
  check(ix.size === 2, 'index holds active, in-book precedents only')
  await st.undoBatch(1)
  ix = await st.getIndex()
  check(ix.size === 0, 'undo batch withdraws what it added')
  const missing = createPrecedentStore({ db: fakeDb({ missing: true }) })
  check((await missing.getIndex()).size === 0 && (await missing.stats()).installed === false, 'tables not installed → empty engine, no error')
  let err = null; try { await missing.importRecords([{ description: 'x y z', hsCode: '61091000', inTariffBook: true }], { sourceType: 'worksheet' }) } catch (e) { err = e }
  check(err && err.status === 503 && /migration 0012/.test(err.message), 'import without tables → clear "run migration 0012"')

  console.log('\nGate + review integration')
  engine.setStore({ getIndex: async () => idx })
  let pf = await engine.precedentFor('cotton tshirts mens')
  check(pf && pf.hsCode === '61091000' && pf.similarity === pf.precedent.confidence, 'precedentFor returns the shape _applyLearning expects')
  process.env.LEARNING_PRECEDENTS = 'off'
  check(await engine.precedentFor('cotton tshirts mens') === null, 'LEARNING_PRECEDENTS=off disables it')
  delete process.env.LEARNING_PRECEDENTS
  engine.setStore({ getIndex: async () => { throw new Error('db down') } })
  check(await engine.precedentFor('cotton tshirts mens') === null, 'store failure → null (classification carries on)')
  engine.setStore({ getIndex: async () => new PrecedentIndex().build() })
  check(await engine.precedentFor('cotton tshirts mens') === null, 'empty engine → null (behaviour unchanged)')

  console.log('\nEvaluation')
  const rows = []
  const items = [['cotton t-shirts', '61091000'], ['smartphone', '85171300'], ['solar panel', '85414300'], ['electric kettle', '85167100'], ['sunflower cooking oil', '15121910']]
  let id = 1
  for (const [d, h] of items) for (const v of ['', ' assorted', ' new stock', ' brand A', ' 2025 model', ' export grade', ' premium', ' lot 7', ' grade 1', ' retail pack']) rows.push({ id: id++, description: d + v, hs_code: h, occurrences: 1 })
  const ev = await engine.evaluate({ rows })
  check(ev.tested === 10 && ev.answered > 0 && ev.accuracy8_pct === 100 && ev.note, `hold-out: ${ev.answered}/${ev.tested} answered, ${ev.accuracy8_pct}% exact; small-sample note shown`)

  console.log(`\nLearning engine: ${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
})()
