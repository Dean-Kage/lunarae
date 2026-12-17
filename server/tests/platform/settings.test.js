'use strict'
/**
 * Admin → System Settings (2026-12-17).
 *  - settings: defaults, validation (bool/int range/choice/text length), only real changes written, history kept,
 *    banner can't be switched on without a message, fail-open when the table is missing (defaults, save refused)
 *  - health view: says configured yes/no, NEVER includes secret values; pending migrations reported
 *  - HTTP: public view needs no login; admin endpoints super_admin only
 *  - wired: supplier lookup honours on/off + daily limit; register + Google sign-up honour "sign-ups paused"
 * Run: node tests/platform/settings.test.js   (from server/)
 */
const H = require('../security/_harness')
const fs = require('fs')
const path = require('path')
const express = require('express')
const { createSettingsService } = require('../../settings/settingsService')
const { systemStatus } = require('../../settings/systemStatus')
const { check, section } = H

function makeDb({ missing = false } = {}) {
  const rows = new Map(), history = []
  return {
    rows, history,
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim()
      if (missing && /platform_settings/.test(s)) throw Object.assign(new Error('no table'), { code: 'ER_NO_SUCH_TABLE' })
      if (/^SELECT setting_key, value FROM platform_settings/.test(s)) return [[...rows.entries()].map(([setting_key, value]) => ({ setting_key, value }))]
      if (/^INSERT INTO platform_settings \(/.test(s)) { rows.set(p[0], p[1]); return [{}] }
      if (/^INSERT INTO platform_settings_history/.test(s)) { history.push({ id: history.length + 1, setting_key: p[0], old_value: p[1], new_value: p[2], changed_by: p[3], changed_at: new Date() }); return [{}] }
      if (/^SELECT h\.id/.test(s)) return [history.slice().reverse().map(h => ({ ...h, changed_by_name: 'Admin' }))]
      if (/^SELECT 1/.test(s)) return [[{ 1: 1 }]]
      return [[]]
    },
  }
}

;(async () => {
  section('Settings service')
  {
    const db = makeDb(); const S = createSettingsService({ db, env: { SUPPLIER_LOOKUP_DAILY_LIMIT: '40' } })
    const v = await S.all()
    check(v['signups.enabled'] === true && v['announcement.enabled'] === false && v['supplier_lookup.enabled'] === true, 'defaults: sign-ups on, banner off, lookups on')
    check(v['supplier_lookup.daily_limit'] === 40, 'daily limit defaults to the env value (40)')
    const bad = async (changes, re, msg) => { try { await S.update(changes, 1); check(false, msg) } catch (e) { check(e.status === 400 && re.test(e.message), msg) } }
    await bad({ 'supplier_lookup.daily_limit': 0 }, /1 to 500/, 'limit below 1 rejected')
    await bad({ 'supplier_lookup.daily_limit': 2.5 }, /whole number/, 'non-whole limit rejected')
    await bad({ 'announcement.tone': 'red' }, /one of/, 'unknown banner colour rejected')
    await bad({ 'announcement.text': 'x'.repeat(281) }, /280/, 'banner over 280 characters rejected')
    await bad({ 'JWT_SECRET': 'x' }, /Unknown setting/, 'unknown key (e.g. a secret) rejected')
    await bad({ 'announcement.enabled': true }, /message/, 'banner cannot be turned on without a message')
    check(db.rows.size === 0 && db.history.length === 0, 'nothing written after rejected saves')
    const r = await S.update({ 'announcement.text': '  Maintenance Sunday 22:00–23:00  ', 'announcement.enabled': true, 'signups.enabled': true }, 7)
    check(r.changed.sort().join() === 'announcement.enabled,announcement.text', 'only real changes saved (sign-ups already on → skipped)')
    check(r.values['announcement.text'] === 'Maintenance Sunday 22:00–23:00', 'text trimmed')
    check(db.history.length === 2 && db.history.every(h => h.changed_by === 7) && JSON.parse(db.history.find(h => h.setting_key === 'announcement.enabled').old_value) === false, 'history: old → new, by whom')
    const pub = await S.publicView()
    check(pub.announcement && pub.announcement.text.startsWith('Maintenance') && pub.signups_enabled === true && Object.keys(pub).length === 2, 'public view: banner + sign-ups only')
    await S.update({ 'signups.enabled': false, 'supplier_lookup.daily_limit': '12' }, 7)
    check((await S.get('signups.enabled')) === false && (await S.get('supplier_lookup.daily_limit')) === 12, 'values read back (string "12" → 12)')
    const h = await S.history()
    check(h.length === 4 && h[0].label && h[0].changed_by_name === 'Admin', 'history list has labels')
    db.rows.set('supplier_lookup.daily_limit', '"oops"')
    S.clearCache()
    check((await S.get('supplier_lookup.daily_limit')) === 40, 'bad stored value → default')
  }
  {
    const S = createSettingsService({ db: makeDb({ missing: true }), env: {} })
    check((await S.get('signups.enabled')) === true && /0017/.test(S.status() || ''), 'table missing → defaults (sign-ups open) + warning names migration 0017')
    try { await S.update({ 'signups.enabled': false }, 1); check(false, 'save refused when table missing') } catch (e) { check(e.status === 503, 'save refused when table missing (503)') }
  }

  section('Health view never shows secrets')
  {
    const SECRETS = { OPENROUTER_API_KEY: 'sk-or-v1-SECRETSECRET', SMTP_PASSWORD: 'smtp-SECRET-pw', JWT_SECRET: 'j'.repeat(40) + 'SECRETJWT',
      PAYNOW_INTEGRATION_KEY: 'paynow-SECRET-key', GOOGLE_CLIENT_ID: 'gid-123.apps', WHATSAPP_APP_SECRET: 'wa-SECRET' }
    const env = { ...SECRETS, SMTP_HOST: 'mail.example.com', SMTP_USER: 'noreply@example.com', PAYNOW_INTEGRATION_ID: '1234', PAYNOW_SANDBOX: 'false', NODE_ENV: 'production', CORS_ORIGINS: 'https://x' }
    const runner = { status: async () => [{ id: '0016', applied: true }, { id: '0017', applied: false }] }
    const st = await systemStatus({ db: makeDb(), env, runner })
    const text = JSON.stringify(st)
    check(Object.values(SECRETS).every(s => !text.includes(s)) && !text.includes('SECRET'), 'no key, password or secret value appears')
    const find = n => st.items.find(i => i.name === n)
    check(find('Email (SMTP)').state === 'ok' && find('AI (OpenRouter)').state === 'ok' && find('Paynow payments').detail === 'Live', 'configured services shown as OK / Live')
    check(find('Migrations').state === 'warn' && /0017/.test(find('Migrations').detail), 'pending migration 0017 reported')
    const st2 = await systemStatus({ db: makeDb(), env: { JWT_SECRET: 'short' }, runner })
    const f2 = n => st2.items.find(i => i.name === n)
    check(f2('Email (SMTP)').state === 'off' && f2('Paynow payments').state === 'warn' && f2('Login secret strength').state === 'warn' && f2('Environment').state === 'warn', 'missing config shown as Off / Check')
  }

  section('HTTP')
  {
    const { createSettingsRouters } = require('../../settings/routes')
    const db = makeDb(); const settings = createSettingsService({ db, env: {} })
    const r = createSettingsRouters({ db, verify: H.verify, requireRole: H.taggedRequireRole, settings, env: {}, runner: { status: async () => [] } })
    const app = express(); app.use(express.json())
    app.use('/api/settings', r.publicRouter); app.use('/api/admin/settings', r.adminRouter)
    const srv = await H.listen(app)
    const admin = { id: 1, role: 'super_admin' }, owner = { id: 2, role: 'company_owner', company_id: 5 }
    const req = (m, p, u, body) => fetch(srv.base + p, { method: m, headers: { 'Content-Type': 'application/json', ...H.auth(u) }, body: body ? JSON.stringify(body) : undefined })
    try {
      const pub = await req('GET', '/api/settings/public')
      check(pub.status === 200 && (await pub.json()).signups_enabled === true, 'public view needs no login')
      check((await req('GET', '/api/admin/settings')).status === 401, 'admin GET signed out → 401')
      check((await req('GET', '/api/admin/settings', owner)).status === 403, 'admin GET company owner → 403')
      check((await req('PUT', '/api/admin/settings', owner, { changes: { 'signups.enabled': false } })).status === 403, 'admin PUT company owner → 403')
      const g = await (await req('GET', '/api/admin/settings', admin)).json()
      check(g.definitions.length === 6 && g.values['signups.enabled'] === true && Array.isArray(g.status.items), 'super_admin sees settings + health')
      const bad = await req('PUT', '/api/admin/settings', admin, { changes: { 'supplier_lookup.daily_limit': 9999 } })
      check(bad.status === 400, 'invalid value → 400')
      const ok = await req('PUT', '/api/admin/settings', admin, { changes: { 'signups.enabled': false } })
      check(ok.status === 200 && (await ok.json()).changed.join() === 'signups.enabled', 'super_admin saves a change')
      check((await (await req('GET', '/api/settings/public')).json()).signups_enabled === false, 'public view reflects the change')
      const hist = await (await req('GET', '/api/admin/settings/history', admin)).json()
      check(hist.history.length === 1 && hist.history[0].setting_key === 'signups.enabled', 'history endpoint lists the change')
    } finally { await srv.close() }
  }

  section('Wired into the app')
  {
    const sup = fs.readFileSync(path.join(__dirname, '../../suppliers/routes.js'), 'utf8')
    check(/supplier_lookup\.enabled/.test(sup) && /LOOKUP_DISABLED/.test(sup) && /supplier_lookup\.daily_limit/.test(sup), 'supplier lookup honours on/off and the daily limit')
    const authSrc = fs.readFileSync(path.join(__dirname, '../../routes/auth.js'), 'utf8')
    const ssoSrc = fs.readFileSync(path.join(__dirname, '../../routes/sso.js'), 'utf8')
    check(/settingOr\('signups\.enabled', true\)/.test(authSrc) && /SIGNUPS_PAUSED/.test(authSrc), 'email sign-up honours "sign-ups paused" (fail-open)')
    const ssoGate = ssoSrc.indexOf('SIGNUPS_PAUSED'), ssoCreate = ssoSrc.indexOf('INSERT INTO companies')
    check(ssoGate > 0 && ssoGate < ssoCreate && ssoSrc.indexOf("UPDATE users SET last_login") < ssoGate, 'Google: existing users still sign in; only new accounts are paused')
    const idx = fs.readFileSync(path.join(__dirname, '../../index.js'), 'utf8')
    check(idx.indexOf("'/api/admin/settings'") > 0 && idx.indexOf("'/api/admin/settings'") < idx.indexOf("app.use('/api/admin',        adminRoutes)"), 'mounted before the generic /api/admin router')

    // Supplier router with lookups off → 503 before any web call
    const { createSupplierLookupRouter } = require('../../suppliers/routes')
    const db = { async query(sql) { if (/FROM suppliers/.test(sql)) return [[{ id: 3, company_id: 5, name: 'JinkoSolar', country: 'China' }]]; return [[]] } }
    let fetched = 0
    const off = { get: async k => (k === 'supplier_lookup.enabled' ? false : 25) }
    const app = express(); app.use(express.json())
    app.use('/api/suppliers', createSupplierLookupRouter({ db, verify: H.verify, env: { OPENROUTER_API_KEY: 'x' }, settings: off, fetchImpl: async () => { fetched++; throw new Error('no') } }))
    const srv = await H.listen(app)
    try {
      const r = await fetch(srv.base + '/api/suppliers/3/web-lookup', { method: 'POST', headers: { 'Content-Type': 'application/json', ...H.auth({ id: 9, role: 'company_owner', company_id: 5 }) }, body: '{"refresh":true}' })
      const d = await r.json()
      check(r.status === 503 && d.code === 'LOOKUP_DISABLED' && fetched === 0, 'lookups off → 503, no web search made')
    } finally { await srv.close() }
  }

  process.exitCode = H.summary('System settings') ? 1 : 0   // not process.exit(): on Windows it can abort while closed sockets are still shutting down
})().catch(e => { console.error(e); process.exit(1) })
