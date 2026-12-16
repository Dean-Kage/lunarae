'use strict'
/**
 * Precedent storage (tables from migration 0012) + the in-memory index built from it.
 * If the tables don't exist yet the engine is simply empty and classification is unchanged.
 */
const crypto = require('crypto')
const { PrecedentIndex, normalise } = require('./precedentIndex')

const descKey = d => crypto.createHash('sha1').update(normalise(d)).digest('hex')
const isMissing = e => e && (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146)

class LearningError extends Error { constructor(msg, status = 400) { super(msg); this.status = status } }

function createPrecedentStore({ db, ttlMs = 10 * 60 * 1000, log = console }) {
  let index = null, loadedAt = 0, loading = null, tablesMissing = false

  async function load() {
    const idx = new PrecedentIndex()
    try {
      const [rows] = await db.query(
        `SELECT id, description, hs_code, occurrences, origin_country FROM hs_precedents
         WHERE status = 'active' AND in_tariff_book = 1`)
      for (const r of rows) idx.add({ id: r.id, description: r.description, hsCode: r.hs_code, occurrences: r.occurrences, origin: r.origin_country })
      tablesMissing = false
    } catch (e) {
      if (!isMissing(e)) throw e
      tablesMissing = true
    }
    index = idx.build(); loadedAt = Date.now()
    return index
  }

  /** The current index (reloaded every ttlMs, or after an import/undo). Never throws. */
  async function getIndex() {
    if (index && Date.now() - loadedAt < ttlMs) return index
    if (!loading) loading = load().catch(e => { log.warn && log.warn('[learning] load failed:', e.message); return index || new PrecedentIndex().build() }).finally(() => { loading = null })
    return loading
  }
  const invalidate = () => { loadedAt = 0 }

  /**
   * @param {object[]} records  from importers.parseFile (description, hsCode, inTariffBook, origin)
   * @param {{label?:string, sourceType:string, files:number, rowsRead:number, rejected:number, userId?:number}} meta
   */
  async function importRecords(records, meta) {
    // collapse repeats inside this import
    const byKey = new Map()
    for (const r of records) {
      const k = descKey(r.description) + ':' + r.hsCode
      const cur = byKey.get(k)
      if (cur) cur.occurrences++; else byKey.set(k, { ...r, key: descKey(r.description), occurrences: 1 })
    }
    const unique = [...byKey.values()]
    let batchId
    try {
      const [res] = await db.query(
        `INSERT INTO hs_precedent_batches (label, source_type, files, rows_read, rows_rejected, imported_by) VALUES (?, ?, ?, ?, ?, ?)`,
        [meta.label || null, meta.sourceType, meta.files || 0, meta.rowsRead || 0, meta.rejected || 0, meta.userId || null])
      batchId = res.insertId
    } catch (e) {
      if (isMissing(e)) throw new LearningError('Learning tables are not installed yet — run database migration 0012 (hs_precedents) first', 503)
      throw e
    }
    let added = 0, duplicate = 0
    for (let i = 0; i < unique.length; i += 500) {
      const chunk = unique.slice(i, i + 500)
      const [existing] = await db.query(
        `SELECT desc_key, hs_code FROM hs_precedents WHERE desc_key IN (${chunk.map(() => '?').join(',')})`, chunk.map(r => r.key))
      const have = new Set(existing.map(e => e.desc_key + ':' + e.hs_code))
      const fresh = chunk.filter(r => !have.has(r.key + ':' + r.hsCode))
      const seen = chunk.filter(r => have.has(r.key + ':' + r.hsCode))
      if (fresh.length) {
        await db.query(
          `INSERT INTO hs_precedents (batch_id, description, desc_key, hs_code, in_tariff_book, origin_country, source_type, occurrences) VALUES ${fresh.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(',')}`,
          fresh.flatMap(r => [batchId, r.description, r.key, r.hsCode, r.inTariffBook ? 1 : 0, r.origin, meta.sourceType, r.occurrences]))
      }
      for (const r of seen) {
        await db.query(`UPDATE hs_precedents SET occurrences = occurrences + ?, status = 'active' WHERE desc_key = ? AND hs_code = ?`, [r.occurrences, r.key, r.hsCode])
      }
      added += fresh.length; duplicate += seen.length
    }
    await db.query(`UPDATE hs_precedent_batches SET rows_added = ?, rows_duplicate = ? WHERE id = ?`, [added, duplicate, batchId])
    invalidate()
    return { batchId, added, duplicate, unique: unique.length }
  }

  /** Withdraws the precedents a batch created (repeats it merely counted stay). */
  async function undoBatch(id) {
    const [r] = await db.query(`UPDATE hs_precedent_batches SET status = 'undone' WHERE id = ? AND status = 'active'`, [id])
    if (!r.affectedRows) throw new LearningError('Batch not found or already undone', 404)
    const [p] = await db.query(`UPDATE hs_precedents SET status = 'undone' WHERE batch_id = ?`, [id])
    invalidate()
    return { batchId: Number(id), withdrawn: p.affectedRows }
  }

  async function stats() {
    try {
      const [[t]] = await db.query(
        `SELECT COUNT(*) AS precedents, COUNT(DISTINCT hs_code) AS codes, COALESCE(SUM(occurrences),0) AS declaration_lines,
                SUM(in_tariff_book = 0) AS not_in_book
         FROM hs_precedents WHERE status = 'active'`)
      const [chapters] = await db.query(
        `SELECT LEFT(hs_code, 2) AS chapter, COUNT(*) AS n FROM hs_precedents WHERE status = 'active' GROUP BY LEFT(hs_code, 2) ORDER BY n DESC LIMIT 15`)
      const [batches] = await db.query(`SELECT * FROM hs_precedent_batches ORDER BY id DESC LIMIT 50`)
      return { installed: true, ...t, not_in_book: Number(t.not_in_book || 0), top_chapters: chapters, batches }
    } catch (e) {
      if (isMissing(e)) return { installed: false, precedents: 0, codes: 0, declaration_lines: 0, not_in_book: 0, top_chapters: [], batches: [] }
      throw e
    }
  }

  async function allActive() {
    const [rows] = await db.query(
      `SELECT id, description, desc_key, hs_code, occurrences FROM hs_precedents WHERE status = 'active' AND in_tariff_book = 1`)
    return rows
  }

  return { getIndex, invalidate, importRecords, undoBatch, stats, allActive, get tablesMissing() { return tablesMissing } }
}

module.exports = { createPrecedentStore, descKey, LearningError }
