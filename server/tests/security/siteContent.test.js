'use strict'
/**
 * Admin-managed public site content (server/siteContent/*, migration 0007).
 *  - only super_admin can read the full content or change it
 *  - saves are sanitised (unknown fields dropped, links must be https/mailto, prices not settable)
 *  - testimonials can only be published if verified + permission; the public view shows nothing else
 *  - the public view takes prices from config/plans.js
 *  - a missing site_content table: reads fall back to defaults, saves return 503
 *  - the landing page no longer contains hard-coded testimonials or unverified stats
 * Run: node tests/security/siteContent.test.js   (from server/)
 */
const fs = require('fs'), path = require('path')
const H = require('./_harness')
const express = require('express')
const { fakeDb } = H
const { PLANS } = require(H.R('config', 'plans.js'))
const { DEFAULTS } = require(H.R('siteContent', 'defaults.js'))
const { createSiteContentRouters } = require(H.R('siteContent', 'routes.js'))

// In-memory site_content table
const table = new Map()
let tableMissing = false
fakeDb.hooks.push((sql, params) => {
  if (!/\bsite_content\b/.test(sql)) return undefined
  if (tableMissing) { const e = new Error("Table 'lunarae_db.site_content' doesn't exist"); e.code = 'ER_NO_SUCH_TABLE'; e.errno = 1146; throw e }
  if (/^\s*SELECT/i.test(sql)) return [[...table.entries()].map(([section, r]) => ({ section, ...r })), []]
  if (/^\s*INSERT/i.test(sql)) { table.set(params[0], { content: params[1], updated_by: params[2], updated_at: new Date() }); return [{ affectedRows: 1 }, []] }
  if (/^\s*DELETE/i.test(sql)) { table.delete(params[0]); return [{ affectedRows: 1 }, []] }
  return undefined
})

const quiet = { info() {}, error() {} }
const routers = createSiteContentRouters({ db: fakeDb, verify: H.verify, requireRole: require(H.R('middleware', 'requireRole.js')), log: quiet })
const app = express()
app.use(express.json())
app.use('/api/site-content', routers.publicRouter)
app.use('/api/admin/site-content', routers.adminRouter)

const SUPER = { id: 1, role: 'super_admin', company_id: null }
const ADMIN = { id: 2, role: 'admin', company_id: 7 }
const AGENT = { id: 3, role: 'agent', company_id: 7 }

;(async () => {
  const srv = await H.listen(app)
  const req = (method, p, user, body) => fetch(srv.base + p, { method,
    headers: { 'Content-Type': 'application/json', ...H.auth(user) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const json = async r => ({ status: r.status, body: await r.json().catch(() => ({})) })

  H.section('Public view (defaults)')
  let r = await json(await req('GET', '/api/site-content'))
  H.check(r.status === 200, 'public GET works without login')
  H.check(Array.isArray(r.body.testimonials) && r.body.testimonials.length === 0, 'no testimonials by default')
  H.check(r.body.pricing.plans.enterprise.price === 499 && PLANS.enterprise.price === 499, 'Enterprise shows USD 499 (from plans config)')
  H.check(r.body.pricing.plans.starter.price === PLANS.starter.price && r.body.pricing.plans.professional.price === PLANS.professional.price,
          `Starter/Professional prices come from plans config (${PLANS.starter.price}/${PLANS.professional.price})`)
  H.check(r.body.pricing.custom.visible === true && /custom/i.test(r.body.pricing.custom.price_label), 'Enterprise Custom (contact sales) card is on by default')
  const allStats = JSON.stringify([r.body.hero.stats, r.body.stats.items])
  H.check(!/First-pass|Average BOE|"value":99\b/.test(allStats), 'unverified 99% accuracy / 5 min claims are not in the defaults')

  H.section('Access control')
  H.check((await req('GET', '/api/admin/site-content')).status === 401, 'admin GET without login → 401')
  H.check((await req('GET', '/api/admin/site-content', AGENT)).status === 403, 'agent → 403')
  H.check((await req('PUT', '/api/admin/site-content/hero', ADMIN, { eyebrow: 'x' })).status === 403, 'company admin cannot edit the public site → 403')
  H.check((await req('DELETE', '/api/admin/site-content/hero', ADMIN)).status === 403, 'company admin cannot reset → 403')
  H.check(table.size === 0, 'denied requests wrote nothing')
  r = await json(await req('GET', '/api/admin/site-content', SUPER))
  H.check(r.status === 200 && r.body.content && r.body.content.pricing, 'super_admin can read full content')

  H.section('Validation')
  r = await json(await req('PUT', '/api/admin/site-content/announcement', SUPER, { enabled: true, text: 'Hello', link_url: 'javascript:alert(1)' }))
  H.check(r.status === 400, 'javascript: link rejected')
  r = await json(await req('PUT', '/api/admin/site-content/nope', SUPER, {}))
  H.check(r.status === 404, 'unknown section → 404')
  r = await json(await req('PUT', '/api/admin/site-content/hero', SUPER, { ...DEFAULTS.hero, eyebrow: 'E'.repeat(500), evil: '<script>', title_lines: ['a', 'b', 'c', 'd'] }))
  H.check(r.status === 200 && r.body.content.eyebrow.length === 60 && !('evil' in r.body.content) && r.body.content.title_lines.length === 3,
          'strings capped, unknown fields dropped, lists capped')
  const pricingBody = JSON.parse(JSON.stringify(DEFAULTS.pricing))
  pricingBody.plans.enterprise.price = 1; pricingBody.plans.enterprise.visible = false
  r = await json(await req('PUT', '/api/admin/site-content/pricing', SUPER, pricingBody))
  H.check(r.status === 200 && !('price' in r.body.content.plans.enterprise), 'a price sent by the admin is discarded')
  r = await json(await req('GET', '/api/site-content'))
  H.check(r.body.pricing.plans.enterprise.price === 499 && r.body.pricing.plans.enterprise.visible === false, 'public still shows 499; visibility toggle saved')

  H.section('Testimonials publish guard')
  r = await json(await req('PUT', '/api/admin/site-content/testimonials', SUPER,
    [{ quote: 'Great', name: 'Unverified Person', published: true, verified: false, permission: true }]))
  H.check(r.status === 400, 'cannot publish an unverified testimonial')
  r = await json(await req('PUT', '/api/admin/site-content/testimonials', SUPER, [
    { quote: 'Real quote', name: 'Real Customer', role: 'Agent', company: 'Harare', published: true, verified: true, permission: true },
    { quote: 'Draft quote', name: 'Draft Customer', published: false, verified: false, permission: false },
  ]))
  H.check(r.status === 200, 'verified + permitted testimonial saved')
  r = await json(await req('GET', '/api/site-content'))
  H.check(r.body.testimonials.length === 1 && r.body.testimonials[0].name === 'Real Customer', 'public view shows only the published one')
  H.check(!('verified' in r.body.testimonials[0]) && !('permission' in r.body.testimonials[0]), 'internal flags not exposed publicly')

  H.section('Section toggles and reset')
  r = await json(await req('PUT', '/api/admin/site-content/sections', SUPER, { testimonials: false, coverage: false }))
  H.check(r.body.content.testimonials === false && r.body.content.pricing === true, 'toggles saved; unspecified sections stay visible')
  r = await json(await req('DELETE', '/api/admin/site-content/sections', SUPER))
  H.check(r.status === 200 && !table.has('sections') && r.body.content.coverage === true, 'reset restores defaults')
  H.check(table.get('pricing').updated_by === 1, 'updated_by recorded')

  H.section('Missing table (migration 0007 not yet applied)')
  tableMissing = true
  r = await json(await req('GET', '/api/site-content'))
  H.check(r.status === 200 && r.body.pricing.plans.enterprise.price === 499, 'public site still renders from defaults')
  r = await json(await req('PUT', '/api/admin/site-content/hero', SUPER, DEFAULTS.hero))
  H.check(r.status === 503 && /0007/.test(r.body.error), 'save → 503 with a clear message')
  tableMissing = false

  H.section('Landing page source')
  const landing = fs.readFileSync(path.join(H.R(), '..', 'src', 'pages', 'Landing.jsx'), 'utf8')
  H.check(!/Takudzwa|Nomsa D\.|Farai K\./.test(landing), 'hard-coded testimonials removed')
  H.check(!/First-pass Accuracy|Average BOE Time/.test(landing), 'unverified stats removed')
  H.check(/\/api\/site-content/.test(landing), 'landing loads admin-managed content')
  H.check(/enterprise:\s*\{[^}]*price:\s*499/.test(landing) && /Enterprise Custom/.test(landing), 'offline fallback has Enterprise 499 + Enterprise Custom')
  const fb = k => Number((landing.match(new RegExp(`${k}:\\s*\\{[^}]*price:\\s*([0-9.]+)`)) || [])[1])
  H.check(['free', 'starter', 'professional', 'enterprise'].every(k => fb(k) === PLANS[k].price), 'fallback prices match config/plans.js')
  const index = fs.readFileSync(H.R('index.js'), 'utf8')
  H.check(index.indexOf("'/api/admin/site-content'") > 0 && index.indexOf("'/api/admin/site-content'") < index.indexOf("app.use('/api/admin',"),
          'admin router mounted before the generic /api/admin router')

  await srv.close()
  process.exitCode = H.summary('Site content') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
