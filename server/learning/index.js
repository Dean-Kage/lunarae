'use strict'
/**
 * Lunarae learning engine — entry point.
 *
 *   precedentFor(description)  used by customs/review/reviewWorkflow.js. Returns
 *       { hsCode, similarity, precedent } for _applyLearning, or null. Never throws.
 *   evaluate()  hold-out accuracy test: every 5th precedent is hidden, the rest predict it.
 *
 * Off switch: LEARNING_PRECEDENTS=off.
 */
const { createPrecedentStore } = require('./precedentStore')
const { PrecedentIndex } = require('./precedentIndex')

// Gate for using a prediction at all (conservative: weak or split evidence is ignored)
const MIN_CONFIDENCE = 0.55
const MIN_SUPPORT = 2
const STRONG_SIMILARITY = 0.85

let store = null
function getStore() {
  if (!store) store = createPrecedentStore({ db: require('../db') })
  return store
}
function setStore(s) { store = s }      // tests

const enabled = () => String(process.env.LEARNING_PRECEDENTS || 'on').toLowerCase() !== 'off'

function usable(p) {
  return !!(p && p.confidence >= MIN_CONFIDENCE && (p.support >= MIN_SUPPORT || p.bestSimilarity >= STRONG_SIMILARITY))
}

async function precedentFor(description) {
  if (!enabled() || !description) return null
  try {
    const index = await getStore().getIndex()
    if (!index || !index.size) return null
    const p = index.predict(description)
    if (!usable(p)) return null
    return { hsCode: p.hsCode, similarity: p.confidence, precedent: p }
  } catch {
    return null
  }
}

/**
 * Hold-out test. Every 5th precedent (by id) is hidden; the rest form the index and predict it.
 * Also scores the built-in keyword classifier on the same lines for comparison.
 */
async function evaluate({ rows, maxTest = 2000 } = {}) {
  const all = rows || await getStore().allActive()
  const test = [], idx = new PrecedentIndex()
  all.forEach((r, i) => {
    const doc = { id: r.id, description: r.description, hsCode: r.hs_code || r.hsCode, occurrences: r.occurrences || 1 }
    if (i % 5 === 4 && test.length < maxTest) test.push(doc); else idx.add(doc)
  })
  idx.build()
  const { classify } = require('../customs/classifier')
  const m = { tested: test.length, answered: 0, correct8: 0, correct6: 0, correct4: 0, wrong: 0, keyword_correct8: 0 }
  const mistakes = []
  for (const t of test) {
    const p = idx.predict(t.description)
    if (usable(p)) {
      m.answered++
      if (p.hsCode === t.hsCode) m.correct8++
      else { m.wrong++; if (mistakes.length < 20) mistakes.push({ description: t.description, declared: t.hsCode, predicted: p.hsCode, confidence: p.confidence }) }
      if (p.hsCode.slice(0, 6) === t.hsCode.slice(0, 6)) m.correct6++
      if (p.hsCode.slice(0, 4) === t.hsCode.slice(0, 4)) m.correct4++
    }
    try {
      const k = (classify({ description: t.description }) || [])[0]
      if (k && String(k.hsCode).replace(/\D/g, '') === t.hsCode) m.keyword_correct8++
    } catch { /* keyword classifier unavailable */ }
  }
  const pct = (a, b) => (b ? +(100 * a / b).toFixed(1) : null)
  return {
    ...m,
    training_size: idx.size,
    coverage_pct: pct(m.answered, m.tested),                 // lines the engine was confident enough to answer
    accuracy8_pct: pct(m.correct8, m.answered),              // of those, exact 8-digit code right
    accuracy6_pct: pct(m.correct6, m.answered),
    accuracy4_pct: pct(m.correct4, m.answered),
    keyword_accuracy8_pct: pct(m.keyword_correct8, m.tested), // built-in keyword classifier, all test lines
    note: m.tested < 200 ? 'Fewer than 200 test lines — import more declarations before relying on these figures' : null,
    mistakes,
  }
}

module.exports = { precedentFor, evaluate, getStore, setStore, usable, MIN_CONFIDENCE, MIN_SUPPORT, STRONG_SIMILARITY }
