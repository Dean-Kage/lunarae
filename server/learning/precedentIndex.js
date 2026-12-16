'use strict'
/**
 * Lunarae learning engine — "similar past declarations" matcher.
 *
 * Every precedent is a goods description that was declared under an HS code on a real past
 * BOE. For a new description we find the most similar precedents (TF-IDF cosine over words plus
 * character trigrams, so typos, plurals and word order matter little) and let them vote.
 * Pure JavaScript, in memory, no external service; ~100k precedents fit comfortably.
 */

const STOP = new Set(`a an and or of the for with without in on to from by as at per new used assorted various
other others item items goods product products pcs pc piece pieces set sets unit units pair pairs kg kgs g gm gms ton
tons mt ltr ltrs l ml m mm cm meter meters metre metres ctn ctns carton cartons box boxes bag bags pkt pkts pack packs
packet packets roll rolls bundle bundles dozen dz qty quantity no nos size sizes type model brand color colour
each lot lots x`.split(/\s+/))

function normalise(text) {
  return String(text || '').toLowerCase().normalize('NFKC')
    .replace(/(\p{L})['’](\p{L})/gu, '$1$2')            // men's → mens
    .replace(/(\p{L})-(?=\p{L})/gu, '$1')                // t-shirt → tshirt, e-bike → ebike
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/(^| )(\p{L}) (?=\p{L}{3,})/gu, '$1$2')     // "t shirt" → tshirt
    .replace(/\s+/g, ' ').trim()
}

function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 4 && /(ches|shes|xes|ses)$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

/** word tokens + character trigrams (CJK: single characters and bigrams) */
function features(text) {
  const words = normalise(text).split(' ').filter(Boolean)
  const feats = new Map()
  const add = (f, w) => feats.set(f, (feats.get(f) || 0) + w)
  for (const raw of words) {
    if (/^\d+$/.test(raw)) continue                      // bare quantities, sizes
    if (/\p{Script=Han}/u.test(raw)) {
      const chars = [...raw]
      chars.forEach((c, i) => { add('c:' + c, 0.6); if (chars[i + 1]) add('w:' + c + chars[i + 1], 1) })
      continue
    }
    const w = stem(raw)
    if (w.length < 2 || STOP.has(w)) continue
    add('w:' + w, 1)
    const p = `^${w}$`
    for (let i = 0; i + 3 <= p.length; i++) add('t:' + p.slice(i, i + 3), 0.35)
  }
  return feats
}

class PrecedentIndex {
  constructor() { this.docs = []; this.postings = new Map(); this.df = new Map(); this.built = false }

  /** doc: { description, hsCode, occurrences?, origin?, id? } */
  add(doc) { this.docs.push({ ...doc, feats: features(doc.description) }); this.built = false }

  build() {
    this.df.clear(); this.postings.clear()
    for (const d of this.docs) for (const f of d.feats.keys()) this.df.set(f, (this.df.get(f) || 0) + 1)
    const N = Math.max(1, this.docs.length)
    this.idf = f => Math.log(1 + N / (1 + (this.df.get(f) || 0)))
    this.maxDf = Math.max(50, Math.floor(N * 0.2))       // very common trigrams/words don't retrieve
    this.docs.forEach((d, i) => {
      let norm = 0
      d.vec = new Map()
      for (const [f, tf] of d.feats) {
        const v = tf * this.idf(f); d.vec.set(f, v); norm += v * v
        if ((this.df.get(f) || 0) <= this.maxDf) {
          if (!this.postings.has(f)) this.postings.set(f, [])
          this.postings.get(f).push(i)
        }
      }
      d.norm = Math.sqrt(norm) || 1
    })
    this.built = true
    return this
  }

  get size() { return this.docs.length }

  /** nearest precedents by cosine similarity */
  neighbours(description, { k = 15, minSimilarity = 0.3 } = {}) {
    if (!this.built) this.build()
    const q = new Map()
    let qn = 0
    for (const [f, tf] of features(description)) { const v = tf * this.idf(f); q.set(f, v); qn += v * v }
    qn = Math.sqrt(qn)
    if (!qn) return []
    const dots = new Map()
    for (const [f, v] of q) {
      const list = this.postings.get(f)
      if (!list) continue
      for (const i of list) dots.set(i, (dots.get(i) || 0) + v * this.docs[i].vec.get(f))
    }
    const out = []
    for (const [i, dot] of dots) {
      const sim = dot / (qn * this.docs[i].norm)
      if (sim >= minSimilarity) out.push({ i, similarity: Math.min(1, sim) })
    }
    out.sort((a, b) => b.similarity - a.similarity)
    return out.slice(0, k).map(({ i, similarity }) => {
      const d = this.docs[i]
      return { id: d.id, description: d.description, hsCode: d.hsCode, occurrences: d.occurrences || 1, similarity: +similarity.toFixed(3) }
    })
  }

  /**
   * Vote among neighbours. Weight = similarity² × (1 + ln(occurrences)).
   * confidence = agreement (share of the vote) × evidence, where evidence combines the similarities
   * of every precedent for the winning code (1 − Π(1 − sim)), capped at 0.97.
   */
  predict(description, opts = {}) {
    const nb = this.neighbours(description, opts)
    if (!nb.length) return null
    const votes = new Map()
    let total = 0
    for (const n of nb) {
      const w = n.similarity * n.similarity * (1 + Math.log(n.occurrences))
      const v = votes.get(n.hsCode) || { hsCode: n.hsCode, weight: 0, support: 0, best: 0, miss: 1 }
      v.weight += w; v.support += n.occurrences; v.best = Math.max(v.best, n.similarity)
      v.miss *= 1 - n.similarity                         // noisy-OR: several agreeing precedents add up
      votes.set(n.hsCode, v); total += w
    }
    const ranked = [...votes.values()].sort((a, b) => b.weight - a.weight)
    const top = ranked[0]
    const agreement = top.weight / total
    // same 6-digit subheading agreement (useful when 8-digit national splits differ)
    const top6 = top.hsCode.slice(0, 6)
    const agree6 = ranked.filter(r => r.hsCode.slice(0, 6) === top6).reduce((s, r) => s + r.weight, 0) / total
    return {
      hsCode: top.hsCode,
      confidence: +(agreement * Math.min(0.97, 1 - top.miss)).toFixed(3),
      agreement: +agreement.toFixed(3),
      agreement6: +agree6.toFixed(3),
      bestSimilarity: top.best,
      support: top.support,
      alternatives: ranked.slice(1, 4).map(r => ({ hsCode: r.hsCode, share: +(r.weight / total).toFixed(3) })),
      neighbours: nb.slice(0, 5),
    }
  }
}

module.exports = { PrecedentIndex, features, normalise }
