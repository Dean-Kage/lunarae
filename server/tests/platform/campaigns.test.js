'use strict'
/**
 * Email campaigns (2026-12-17).
 *  - the email: escaped names, signed unsubscribe link + List-Unsubscribe headers, no "any language" claim,
 *    absolute image URLs from the site, plain-text version
 *  - unsubscribe tokens: per user, can't be guessed or reused for another id
 *  - sending: only active non-admin users, never twice, opt-outs skipped, cap per run,
 *    stops when SMTP is missing or after repeated failures, admin can stop a run
 *  - HTTP: admin endpoints are super_admin only; send needs explicit confirmation;
 *    test email only goes to the admin's own address; unsubscribe link works and rejects forgeries
 * Run: node tests/platform/campaigns.test.js   (from server/)
 */
const H = require('../security/_harness')
const C = require('../../campaigns/campaignService')
const express = require('express')
const { check, section } = H

const ENV = { JWT_SECRET: 'campaign-test-secret-0123456789abcdef0123456789', WELCOME_DEMO_WHATSAPP: '+263 78 799 8361' }

// ── In-memory users / campaign_sends / email_optouts ─────────────────────────
function makeDb(users) {
  const sends = new Map(), optouts = new Map()
  const k = (c, u) => `${c}|${u}`
  const audience = () => users.filter(u => u.role !== 'super_admin' && (u.status == null || u.status === 'active') && /.@./.test(u.email || '') && !optouts.has(u.id))
  const waiting = key => audience().filter(u => (sends.get(k(key, u.id)) || {}).status !== 'sent')
  return {
    sends, optouts, log: [],
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim()
      this.log.push(s)
      if (/^SELECT COUNT\(\*\) AS n FROM users u/.test(s)) return [[{ n: /campaign_sends/.test(s) ? waiting(p[0]).length : audience().length }]]
      if (/^SELECT COUNT\(\*\) AS n FROM email_optouts/.test(s)) return [[{ n: optouts.size }]]
      if (/^SELECT status, COUNT\(\*\) AS n FROM campaign_sends/.test(s)) {
        const t = {}; for (const r of sends.values()) if (r.campaign_key === p[0]) t[r.status] = (t[r.status] || 0) + 1
        return [Object.entries(t).map(([status, n]) => ({ status, n }))]
      }
      if (/^SELECT u\.id, u\.full_name, u\.email FROM users u/.test(s)) return [waiting(p[0]).sort((a, b) => a.id - b.id).slice(0, p[1])]
      if (/^INSERT INTO campaign_sends/.test(s)) { sends.set(k(p[0], p[1]), { campaign_key: p[0], user_id: p[1], email: p[2], status: p[3], error: p[4], sent_at: p[5] }); return [{}] }
      if (/^SELECT email FROM users WHERE id = \?/.test(s)) return [users.filter(u => u.id === p[0]).map(u => ({ email: u.email }))]
      if (/^INSERT IGNORE INTO email_optouts/.test(s)) { if (!optouts.has(p[0])) optouts.set(p[0], { email: p[1] }); return [{}] }
      throw new Error('fake db: unexpected SQL ' + s.slice(0, 90))
    },
  }
}
const people = () => [
  { id: 1, full_name: 'Super Admin', email: 'admin@example.com', role: 'super_admin', status: 'active' },
  { id: 2, full_name: 'Tendai <b>Moyo</b>', email: 'tendai@example.com', role: 'company_owner', status: 'active' },
  { id: 3, full_name: 'Rudo Chari', email: 'rudo@example.com', role: 'clerk', status: 'active' },
  { id: 4, full_name: 'Sus Pended', email: 'sus@example.com', role: 'clerk', status: 'suspended' },
  { id: 5, full_name: 'No Mail', email: '', role: 'clerk', status: 'active' },
  { id: 6, full_name: 'Farai N', email: 'farai@example.com', role: 'clearing_agent', status: 'active' },
]
const okMailer = (sent = []) => ({ sent, siteUrl: () => 'https://ai.example.zw', isConfigured: () => true, sendMail: async m => { sent.push(m); return { messageId: String(sent.length) } } })

;(async () => {
  const camp = C.getCampaign('translate-2026-12')

  section('The email')
  {
    check(!!camp, 'translation campaign is defined')
    const msg = C.buildCampaignEmail(camp, { userId: 2, fullName: 'Tendai <b>Moyo</b>', appUrl: 'https://ai.example.zw/', env: ENV })
    check(msg.subject === 'Chinese invoice? No worries.', 'subject line')
    check(msg.html.includes('Hi Tendai,') && !msg.html.includes('<b>Moyo'), 'first name only, HTML-escaped')
    check(msg.html.includes('src="https://ai.example.zw/media/email/translate-2026-12.gif"'), 'GIF loads from the site (absolute URL)')
    check(msg.html.includes('href="https://ai.example.zw/boe/workspace"'), 'button opens the BOE workspace')
    check(/Chinese, Portuguese, French, Arabic and more/.test(msg.html) && !/any language/i.test(msg.html + msg.text), 'says "Chinese, Portuguese, French, Arabic and more", never "any language"')
    check(/checks every number against the original/.test(msg.html), 'number check described as it works (warns, no guarantee)')
    check(msg.html.includes('WhatsApp +263 78 799 8361'), 'WhatsApp number from the environment')
    const unsub = `https://ai.example.zw/api/email/unsubscribe?u=2&t=${C.unsubToken(2, ENV)}`
    check(msg.html.includes(unsub.replace(/&/g, '&amp;')) && msg.text.includes(unsub), 'unsubscribe link in HTML and text versions')
    check(msg.headers['List-Unsubscribe'] === `<${unsub}>` && msg.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click', 'Gmail one-click unsubscribe headers')
    check(!/<[a-z]/i.test(msg.text) && /Try it now: https:\/\/ai\.example\.zw\/boe\/workspace/.test(msg.text), 'plain-text version has no tags and has the link')
    const noWa = C.buildCampaignEmail(camp, { userId: 2, fullName: 'X', appUrl: 'https://ai.example.zw', env: { JWT_SECRET: ENV.JWT_SECRET } })
    check(!/WhatsApp/.test(noWa.html), 'no WhatsApp line when no number is configured (nothing invented)')
  }

  section('Unsubscribe tokens')
  {
    const t2 = C.unsubToken(2, ENV)
    check(C.verifyUnsubToken(2, t2, ENV), 'valid token accepted')
    check(!C.verifyUnsubToken(3, t2, ENV), "one person's token can't unsubscribe someone else")
    check(!C.verifyUnsubToken(2, t2.slice(0, -1) + (t2.endsWith('A') ? 'B' : 'A'), ENV), 'tampered token rejected')
    check(!C.verifyUnsubToken(2, C.unsubToken(2, { JWT_SECRET: 'another-secret-xxxxxxxxxxxxxxxxxxxxxxxx' }), ENV), 'token from another secret rejected')
    check(!C.verifyUnsubToken(2, '', ENV) && !C.verifyUnsubToken(0, t2, ENV), 'empty token / id rejected')
    let threw = false; try { C.unsubToken(2, {}) } catch { threw = true }
    check(threw, 'no secret configured → refuses to build links')
  }

  section('Sending')
  {
    const db = makeDb(people()); const mailer = okMailer()
    const c0 = await C.audienceCounts(db, camp.key)
    check(c0.audience === 3 && c0.waiting === 3 && c0.sent === 0, `audience = active non-admin users with an email (${c0.audience})`)
    const slept = []
    const j = await C.sendCampaign(db, camp.key, { mailer, env: ENV, sleep: async ms => slept.push(ms) })
    check(j.sent === 3 && j.failed === 0 && j.finished, 'sent to the 3 eligible people')
    check(mailer.sent.map(m => m.to).sort().join() === 'farai@example.com,rudo@example.com,tendai@example.com', 'admin, suspended and email-less accounts skipped')
    check(slept.length === 2 && slept.every(ms => ms === C.SEND_DELAY_MS), 'throttled between emails')
    check(mailer.sent.every(m => m.headers && m.headers['List-Unsubscribe']), 'every email carries the unsubscribe headers')
    const again = await C.sendCampaign(db, camp.key, { mailer, env: ENV, sleep: async () => {} })
    check(again.total === 0 && mailer.sent.length === 3, 'second run sends nothing (never twice)')
    const c1 = await C.audienceCounts(db, camp.key)
    check(c1.sent === 3 && c1.waiting === 0, 'counts show 3 sent, 0 waiting')
  }
  {
    const db = makeDb(people()); const mailer = okMailer()
    await C.optOut(db, 3)
    await C.sendCampaign(db, camp.key, { mailer, env: ENV, sleep: async () => {} })
    check(!mailer.sent.some(m => m.to === 'rudo@example.com') && mailer.sent.length === 2, 'unsubscribed person skipped')
  }
  {
    const db = makeDb(people()); const mailer = okMailer()
    const j = await C.sendCampaign(db, camp.key, { mailer, env: ENV, limit: 2, sleep: async () => {} })
    check(j.total === 2 && mailer.sent.length === 2, 'limit per run respected')
    const j2 = await C.sendCampaign(db, camp.key, { mailer, env: ENV, limit: 9999, sleep: async () => {} })
    check(j2.total === 1 && mailer.sent.length === 3, 'next run carries on with the rest')
  }
  {
    const db = makeDb(people())
    const notCfg = { siteUrl: () => 'https://x', sendMail: async () => ({ notConfigured: true }) }
    const j = await C.sendCampaign(db, camp.key, { mailer: notCfg, env: ENV, sleep: async () => {} })
    check(j.stopped && /not set up/.test(j.reason) && db.sends.size === 0, 'SMTP not set up → stops at once, nobody marked as sent')
  }
  {
    const db = makeDb([...people(), ...[7, 8, 9].map(id => ({ id, full_name: 'P' + id, email: `p${id}@example.com`, role: 'clerk', status: 'active' }))])
    let n = 0
    const failing = { siteUrl: () => 'https://x', sendMail: async () => { n++; throw new Error('550 rate limit') } }
    const j = await C.sendCampaign(db, camp.key, { mailer: failing, env: ENV, sleep: async () => {} })
    check(j.stopped && n === C.STOP_AFTER_FAILURES && /hourly limit/.test(j.reason), `stops after ${C.STOP_AFTER_FAILURES} failures in a row`)
    check([...db.sends.values()].every(r => r.status === 'failed' && r.error === '550 rate limit'), 'failures recorded with the error')
    const ok = okMailer()
    const retry = await C.sendCampaign(db, camp.key, { mailer: ok, env: ENV, sleep: async () => {} })
    check(retry.sent === 6, 'failed people are retried on the next run')
  }
  {
    const db = makeDb(people()); const job = {}
    const mailer = okMailer(); const orig = mailer.sendMail
    mailer.sendMail = async m => { job.cancel = true; return orig(m) }
    await C.sendCampaign(db, camp.key, { mailer, env: ENV, job, sleep: async () => {} })
    check(job.stopped && job.reason === 'Stopped by admin' && mailer.sent.length === 1, 'admin can stop a run')
  }

  section('HTTP')
  {
    const { createCampaignRouters } = require('../../campaigns/routes')
    const db = makeDb(people()); const mailer = okMailer()
    const r = createCampaignRouters({ db, verify: H.verify, requireRole: H.taggedRequireRole, mailer, env: ENV })
    const app = express(); app.use(express.json())
    app.use('/api/email', r.publicRouter); app.use('/api/admin/campaigns', r.adminRouter)
    const srv = await H.listen(app)
    const admin = { id: 1, role: 'super_admin' }, owner = { id: 2, role: 'company_owner', company_id: 5 }
    const get = (p, u) => fetch(srv.base + p, { headers: H.auth(u) })
    const post = (p, u, body) => fetch(srv.base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...H.auth(u) }, body: JSON.stringify(body || {}) })
    try {
      check((await get('/api/admin/campaigns')).status === 401, 'list: signed out → 401')
      check((await get('/api/admin/campaigns', owner)).status === 403, 'list: company owner → 403')
      check((await post('/api/admin/campaigns/translate-2026-12/send', owner, { confirm: 'translate-2026-12' })).status === 403, 'send: company owner → 403')
      const list = await (await get('/api/admin/campaigns', admin)).json()
      check(list.campaigns.length >= 1 && list.campaigns[0].counts.audience === 3 && list.emailConfigured === true, 'list: super_admin sees campaigns + counts')
      const prev = await (await get('/api/admin/campaigns/translate-2026-12/preview', admin)).json()
      check(/No worries/.test(prev.html) && mailer.sent.length === 0, 'preview returns the HTML and sends nothing')
      check((await get('/api/admin/campaigns/nope/preview', admin)).status === 404, 'unknown campaign → 404')
      const t = await (await post('/api/admin/campaigns/translate-2026-12/test', admin, { to: 'someone-else@example.com' })).json()
      check(t.ok && mailer.sent.length === 1 && mailer.sent[0].to === 'super_admin.1@test.local' && /^\[TEST\]/.test(mailer.sent[0].subject), "test email goes only to the admin's own address")
      check((await post('/api/admin/campaigns/translate-2026-12/send', admin, {})).status === 400 && mailer.sent.length === 1, 'send without confirmation → 400, nothing sent')
      const s = await post('/api/admin/campaigns/translate-2026-12/send', admin, { confirm: 'translate-2026-12' })
      check(s.status === 202, 'confirmed send starts a run (202)')
      let job
      for (let i = 0; i < 100; i++) { job = (await (await get('/api/admin/campaigns/translate-2026-12/job', admin)).json()).job; if (job && job.finished) break; await new Promise(r => setTimeout(r, 100)) }
      // real 3 s delay is used by the route; wait for the whole run
      for (let i = 0; i < 120 && !(job && job.finished); i++) { await new Promise(r => setTimeout(r, 100)); job = (await (await get('/api/admin/campaigns/translate-2026-12/job', admin)).json()).job }
      check(job && job.finished && job.sent === 3, `run finished: ${job && job.sent} sent`)

      const tok = C.unsubToken(3, ENV)
      const bad = await fetch(`${srv.base}/api/email/unsubscribe?u=3&t=${C.unsubToken(2, ENV)}`)
      check(bad.status === 400 && db.optouts.size === 0, 'unsubscribe: forged link → 400, nothing changed')
      const ask = await fetch(`${srv.base}/api/email/unsubscribe?u=3&t=${tok}`)
      check(ask.status === 200 && /Yes, unsubscribe me/.test(await ask.text()) && db.optouts.size === 0, 'unsubscribe: link opens a confirm page first (mail scanners can\'t unsubscribe people)')
      const yes = await fetch(`${srv.base}/api/email/unsubscribe?u=3&t=${tok}&confirm=1`)
      check(yes.status === 200 && db.optouts.has(3), 'unsubscribe: confirming opts the person out')
      const one = await fetch(`${srv.base}/api/email/unsubscribe?u=6&t=${C.unsubToken(6, ENV)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' })
      check(one.status === 200 && db.optouts.has(6), 'one-click POST (Gmail) opts the person out')
    } finally { await srv.close() }
  }

  process.exitCode = H.summary('Email campaigns') ? 1 : 0
})()
