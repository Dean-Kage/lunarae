'use strict'
/**
 * Platform settings (Admin → System Settings). Values live in platform_settings (migration 0017);
 * every change is kept in platform_settings_history.
 *
 * Fail-open: if the table is missing or the database errors, every setting reads as its default,
 * so nothing is blocked by a settings outage (sign-ups stay open, lookups keep their env limit).
 * Secrets (API keys, passwords) are never settings — they stay in server/.env.
 */

function definitions(env = process.env) {
  const envLimit = Math.max(1, parseInt(env.SUPPLIER_LOOKUP_DAILY_LIMIT || '25', 10) || 25)
  return [
    { key: 'announcement.enabled', group: 'Announcement banner', type: 'bool', default: false,
      label: 'Show a banner to everyone who is signed in', help: 'Use it for planned downtime or important news.' },
    { key: 'announcement.text', group: 'Announcement banner', type: 'text', max: 280, default: '',
      label: 'Banner message', help: 'Up to 280 characters. Plain text.' },
    { key: 'announcement.tone', group: 'Announcement banner', type: 'choice', choices: ['info', 'warning'], default: 'info',
      label: 'Banner colour', help: 'info = blue, warning = amber.' },
    { key: 'signups.enabled', group: 'Sign-ups', type: 'bool', default: true,
      label: 'Allow new accounts', help: 'When off, the sign-up form and first-time Google sign-in are paused. People who already have an account can still sign in.' },
    { key: 'supplier_lookup.enabled', group: 'Supplier "Look up online"', type: 'bool', default: true,
      label: 'Allow online supplier lookups', help: 'Each lookup is an AI web search and costs OpenRouter credit.' },
    { key: 'supplier_lookup.daily_limit', group: 'Supplier "Look up online"', type: 'int', min: 1, max: 500, default: envLimit,
      label: 'Lookups per company per day', help: `Default ${envLimit} (from the server settings).` },
  ]
}

const httpError = (status, message) => Object.assign(new Error(message), { status })

function normalise(def, v) {
  switch (def.type) {
    case 'bool':
      if (typeof v === 'boolean') return v
      if (v === 'true' || v === 1 || v === '1') return true
      if (v === 'false' || v === 0 || v === '0') return false
      throw httpError(400, `${def.label}: must be on or off`)
    case 'int': {
      const n = Number(v)
      if (!Number.isInteger(n) || n < def.min || n > def.max) throw httpError(400, `${def.label}: a whole number from ${def.min} to ${def.max}`)
      return n
    }
    case 'choice':
      if (!def.choices.includes(v)) throw httpError(400, `${def.label}: one of ${def.choices.join(', ')}`)
      return v
    case 'text': {
      const t = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim()
      if (t.length > def.max) throw httpError(400, `${def.label}: at most ${def.max} characters`)
      return t
    }
    default: throw httpError(400, 'Unknown setting type')
  }
}

function createSettingsService({ db, env = process.env, ttlMs = 30000, now = () => Date.now() } = {}) {
  const defs = definitions(env)
  const byKey = new Map(defs.map(d => [d.key, d]))
  let cache = null, cachedAt = 0, lastError = null

  const defaults = () => Object.fromEntries(defs.map(d => [d.key, d.default]))

  async function all() {
    if (cache && now() - cachedAt < ttlMs) return { ...cache }
    const values = defaults()
    try {
      const [rows] = await db.query('SELECT setting_key, value FROM platform_settings')
      for (const r of rows || []) {
        const def = byKey.get(r.setting_key)
        if (!def) continue
        try { values[r.setting_key] = normalise(def, JSON.parse(r.value)) } catch { /* bad stored value → default */ }
      }
      lastError = null
    } catch (e) {
      lastError = e.code === 'ER_NO_SUCH_TABLE' ? 'Settings table not created yet (run migration 0017)' : 'Settings could not be read — using defaults'
    }
    cache = values; cachedAt = now()
    return { ...values }
  }

  async function get(key) {
    const def = byKey.get(key)
    if (!def) throw new Error(`Unknown setting ${key}`)
    try { return (await all())[key] } catch { return def.default }
  }

  /** changes: { key: value }. Validates everything first; writes only what actually changed. */
  async function update(changes, userId) {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw httpError(400, 'Send the settings to change')
    const current = await all()
    if (lastError) throw httpError(503, lastError)
    const next = {}
    for (const [k, v] of Object.entries(changes)) {
      const def = byKey.get(k)
      if (!def) throw httpError(400, `Unknown setting: ${k}`)
      const val = normalise(def, v)
      if (JSON.stringify(val) !== JSON.stringify(current[k])) next[k] = val
    }
    const merged = { ...current, ...next }
    if (merged['announcement.enabled'] && !merged['announcement.text']) throw httpError(400, 'Write the banner message before turning the banner on')
    for (const [k, val] of Object.entries(next)) {
      await db.query(
        `INSERT INTO platform_settings (setting_key, value, updated_by) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)`,
        [k, JSON.stringify(val), userId || null])
      await db.query('INSERT INTO platform_settings_history (setting_key, old_value, new_value, changed_by) VALUES (?, ?, ?, ?)',
        [k, JSON.stringify(current[k]), JSON.stringify(val), userId || null])
    }
    cache = null
    return { changed: Object.keys(next), values: await all() }
  }

  async function history(limit = 50) {
    try {
      const [rows] = await db.query(
        `SELECT h.id, h.setting_key, h.old_value, h.new_value, h.changed_at, u.full_name AS changed_by_name
         FROM platform_settings_history h LEFT JOIN users u ON u.id = h.changed_by
         ORDER BY h.id DESC LIMIT ?`, [Math.min(200, Math.max(1, Number(limit) || 50))])
      return (rows || []).map(r => {
        const parse = v => { try { return JSON.parse(v) } catch { return v } }
        return { ...r, old_value: parse(r.old_value), new_value: parse(r.new_value), label: (byKey.get(r.setting_key) || {}).label || r.setting_key }
      })
    } catch { return [] }
  }

  /** What anyone may see (no auth): the banner and whether sign-ups are open. */
  async function publicView() {
    const v = await all()
    return {
      announcement: v['announcement.enabled'] && v['announcement.text'] ? { text: v['announcement.text'], tone: v['announcement.tone'] } : null,
      signups_enabled: v['signups.enabled'] !== false,
    }
  }

  return { definitions: defs, all, get, update, history, publicView, status: () => lastError, clearCache: () => { cache = null } }
}

// One shared instance for modules that are not factories (routes/auth.js, routes/sso.js).
let shared = null
function sharedSettings() {
  if (!shared) shared = createSettingsService({ db: require('../db') })
  return shared
}
/** Safe read for request paths: never throws, falls back to the default. */
async function settingOr(key, fallback) {
  try { const v = await sharedSettings().get(key); return v === undefined ? fallback : v } catch { return fallback }
}

module.exports = { createSettingsService, definitions, normalise, sharedSettings, settingOr,
  _setShared: s => { shared = s } }
