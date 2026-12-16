'use strict'
/**
 * Public-site content management (super_admin edits, public reads).
 *  - Every save is validated against the shape of DEFAULTS: unknown fields are
 *    dropped, strings length-capped, URLs must be http(s)/WhatsApp, prices can
 *    never be set here (they come from config/plans.js).
 *  - A testimonial can only be published when marked verified AND the customer's
 *    permission is recorded; the public view returns nothing else.
 *  - If the site_content table is missing/unavailable, reads fall back to DEFAULTS.
 */
const { DEFAULTS, EDITABLE, SECTION_KEYS } = require('./defaults')
const { PLANS } = require('../config/plans')

class ContentError extends Error { constructor(m, status = 400) { super(m); this.status = status } }
const clone = o => JSON.parse(JSON.stringify(o))
const str = (v, max = 400) => (v == null ? '' : String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max))
const bool = v => v === true || v === 'true' || v === 1
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)
function url(v) {
  const s = str(v, 300)
  if (!s) return ''
  if (!/^(https?:\/\/|mailto:)/i.test(s)) throw new ContentError(`Links must start with https:// (got "${s.slice(0, 40)}")`)
  return s
}
const list = (v, max, fn) => (Array.isArray(v) ? v.slice(0, max).map(fn) : [])

const SANITIZE = {
  announcement: v => ({ enabled: bool(v.enabled), text: str(v.text, 200), link_url: url(v.link_url), link_label: str(v.link_label, 40) }),
  hero: v => ({
    eyebrow: str(v.eyebrow, 60), title_lines: list(v.title_lines, 3, s => str(s, 40)).filter(Boolean),
    title_highlight: str(v.title_highlight, 40), subtitle: str(v.subtitle, 400),
    badges: list(v.badges, 4, s => str(s, 40)).filter(Boolean),
    stats: list(v.stats, 6, s => ({ value: num(s.value), suffix: str(s.suffix, 8), label: str(s.label, 30) })),
  }),
  stats: v => ({ heading: str(v.heading, 80),
    items: list(v.items, 6, s => ({ value: num(s.value), suffix: str(s.suffix, 8), label: str(s.label, 40), desc: str(s.desc, 120) })) }),
  sections: v => Object.fromEntries(SECTION_KEYS.map(k => [k, v[k] === undefined ? true : bool(v[k])])),
  testimonials: v => (Array.isArray(v) ? v : []).slice(0, 12).map(t => {
    const item = { quote: str(t.quote, 400), name: str(t.name, 60), role: str(t.role, 60), company: str(t.company, 60),
                   verified: bool(t.verified), permission: bool(t.permission), published: bool(t.published) }
    if (!item.quote || !item.name) throw new ContentError('Each testimonial needs a quote and a name')
    if (item.published && !(item.verified && item.permission)) {
      throw new ContentError(`"${item.name}": a testimonial can only be published when it is verified and the customer's permission is recorded`)
    }
    return item
  }),
  pricing: v => {
    const plans = {}
    for (const k of Object.keys(DEFAULTS.pricing.plans)) {
      const p = (v.plans && v.plans[k]) || DEFAULTS.pricing.plans[k]
      plans[k] = { visible: bool(p.visible), highlight: bool(p.highlight), desc: str(p.desc, 160),
                   features: list(p.features, 8, s => str(s, 60)).filter(Boolean), cta: str(p.cta, 30) }
    }
    const c = v.custom || DEFAULTS.pricing.custom
    return { heading: str(v.heading, 80), subheading: str(v.subheading, 160), plans,
             custom: { visible: bool(c.visible), name: str(c.name, 40), price_label: str(c.price_label, 20), desc: str(c.desc, 160),
                       features: list(c.features, 8, s => str(s, 60)).filter(Boolean), cta: str(c.cta, 30), contact_url: url(c.contact_url) } }
  },
  contact: v => ({ whatsapp: str(v.whatsapp, 30), email: str(v.email, 120), website: str(v.website, 80) }),
}

function createSiteContentService({ db, now = () => new Date() }) {
  const isMissing = e => e && (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146)
  async function stored() {
    try {
      const [rows] = await db.query('SELECT section, content, updated_by, updated_at FROM site_content')
      const out = {}
      for (const r of rows) out[r.section] = { content: typeof r.content === 'string' ? JSON.parse(r.content) : r.content, updated_by: r.updated_by, updated_at: r.updated_at }
      return out
    } catch (e) { if (isMissing(e)) return {}; throw e }
  }
  async function full() {
    const s = await stored(), merged = clone(DEFAULTS), meta = {}
    for (const k of EDITABLE) if (s[k]) { merged[k] = s[k].content; meta[k] = { updated_by: s[k].updated_by, updated_at: s[k].updated_at } }
    return { content: merged, meta }
  }
  return {
    SANITIZE, full,
    /** Public view: verified+published testimonials only; prices merged from config/plans.js. */
    async publicView() {
      let content
      try { content = (await full()).content } catch { content = clone(DEFAULTS) }
      content.testimonials = (content.testimonials || []).filter(t => t.published && t.verified && t.permission)
        .map(({ quote, name, role, company }) => ({ quote, name, role, company }))
      for (const [k, p] of Object.entries(content.pricing.plans)) {
        const plan = PLANS[k]
        if (plan) Object.assign(p, { name: plan.label, price: plan.price, boes_per_month: plan.boes_per_month, max_users: plan.max_users })
      }
      return content
    },
    async save(section, value, { userId } = {}) {
      if (!SANITIZE[section]) throw new ContentError(`Unknown section "${section}"`, 404)
      const clean = SANITIZE[section](value && typeof value === 'object' ? value : {})
      try {
        await db.query(`INSERT INTO site_content (section, content, updated_by) VALUES (?, ?, ?)
                        ON DUPLICATE KEY UPDATE content = VALUES(content), updated_by = VALUES(updated_by)`,
          [section, JSON.stringify(clean), userId || null])
      } catch (e) {
        if (isMissing(e)) throw new ContentError('Public-site content storage is not installed yet (run migration 0007).', 503)
        throw e
      }
      return clean
    },
    async reset(section) {
      if (!SANITIZE[section]) throw new ContentError(`Unknown section "${section}"`, 404)
      try { await db.query('DELETE FROM site_content WHERE section = ?', [section]) } catch (e) { if (!isMissing(e)) throw e }
      return clone(DEFAULTS[section])
    },
  }
}

module.exports = { createSiteContentService, ContentError }
