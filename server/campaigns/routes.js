'use strict'
/**
 * Email campaigns API (migration 0014).
 *   GET  /api/email/unsubscribe?u=&t=           anyone with the signed link: confirm page / unsubscribes
 *   POST /api/email/unsubscribe?u=&t=           Gmail/Outlook one-click unsubscribe (RFC 8058)
 *   GET  /api/admin/campaigns                    super_admin: campaigns + counts
 *   GET  /api/admin/campaigns/:key/preview       super_admin: the email as HTML (sample name)
 *   POST /api/admin/campaigns/:key/test          super_admin: send it to the admin's own address only
 *   POST /api/admin/campaigns/:key/send          super_admin: { confirm: <key>, limit } → start a throttled run
 *   GET  /api/admin/campaigns/:key/job           super_admin: progress of the current/last run
 *   POST /api/admin/campaigns/:key/stop          super_admin: stop the current run after the email in progress
 * Nothing is sent without an admin pressing a button and confirming; one run at a time.
 */
const express = require('express')
const C = require('./campaignService')

const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title></head><body style="margin:0;background:#F4F2EE;font-family:Arial,Helvetica,sans-serif;color:#15122B">
<div style="max-width:440px;margin:12vh auto;background:#fff;border:1px solid #E7E3F3;border-radius:18px;padding:32px;text-align:center">
<div style="font-weight:bold;font-size:18px;margin-bottom:14px">Lunarae <span style="color:#6A45F5">AI</span></div>${body}</div></body></html>`

function createCampaignRouters({ db, verify, requireRole, mailer, env = process.env }) {
  const publicRouter = express.Router()
  const adminRouter = express.Router()
  const m = () => mailer || require('../utils/mailer')
  const jobs = new Map()   // key → job (in memory; one run at a time across all campaigns)
  const running = () => [...jobs.values()].some(j => !j.finished)

  /* ── Unsubscribe ── */
  const checkLink = req => C.verifyUnsubToken(Number(req.query.u), String(req.query.t || ''), env)
  publicRouter.get('/unsubscribe', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (!checkLink(req)) return res.status(400).type('html').send(page('Link not valid', '<p>This unsubscribe link is not valid. Please use the link from the email.</p>'))
    if (req.query.confirm !== '1') {
      const q = `u=${Number(req.query.u)}&t=${encodeURIComponent(String(req.query.t))}`
      return res.type('html').send(page('Unsubscribe', `<p style="line-height:1.6">Stop receiving feature announcements from Lunarae AI?<br><span style="color:#7A7690;font-size:13px">You will still get emails you need for your account, such as password resets.</span></p>
<a href="?${q}&confirm=1" style="display:inline-block;margin-top:10px;background:#6A45F5;color:#fff;text-decoration:none;font-weight:bold;border-radius:10px;padding:12px 24px">Yes, unsubscribe me</a>`))
    }
    try { await C.optOut(db, Number(req.query.u)) } catch (e) {
      console.error('[campaigns/unsubscribe]', e.code || e.message)
      return res.status(500).type('html').send(page('Something went wrong', '<p>Sorry, we could not update your settings. Please reply to the email and we will remove you by hand.</p>'))
    }
    return res.type('html').send(page('Unsubscribed', '<p style="line-height:1.6">Done — you won’t receive any more announcements from Lunarae AI.</p>'))
  })
  publicRouter.post('/unsubscribe', express.urlencoded({ extended: false }), async (req, res) => {
    if (!checkLink(req)) return res.status(400).json({ error: 'Invalid link' })
    try { await C.optOut(db, Number(req.query.u)); return res.json({ ok: true }) }
    catch (e) { console.error('[campaigns/unsubscribe]', e.code || e.message); return res.status(500).json({ error: 'Could not unsubscribe' }) }
  })

  /* ── Admin ── */
  adminRouter.use(verify, requireRole('super_admin'))
  const find = (req, res) => { const c = C.getCampaign(req.params.key); if (!c) res.status(404).json({ error: 'Campaign not found' }); return c }
  const publicJob = j => j && ({ total: j.total, done: j.done, sent: j.sent, failed: j.failed, stopped: j.stopped, reason: j.reason, finished: !!j.finished, startedAt: j.startedAt })

  adminRouter.get('/', async (req, res) => {
    const out = []
    let needsMigration = false
    for (const c of C.CAMPAIGNS) {
      let counts = null
      try { counts = await C.audienceCounts(db, c.key) } catch (e) {
        if (/campaign_sends|email_optouts/.test(e.message || '')) needsMigration = true
        else { console.error('[campaigns/list]', e.message); return res.status(500).json({ error: 'Could not load campaigns' }) }
      }
      out.push({ key: c.key, name: c.name, subject: c.subject, preheader: c.preheader, counts, job: publicJob(jobs.get(c.key)) })
    }
    return res.json({ campaigns: out, needsMigration, emailConfigured: m().isConfigured(), siteUrl: m().siteUrl(),
      delaySeconds: C.SEND_DELAY_MS / 1000, maxPerRun: C.MAX_PER_RUN })
  })

  adminRouter.get('/:key/preview', (req, res) => {
    const c = find(req, res); if (!c) return
    const msg = C.buildCampaignEmail(c, { userId: req.user.id, fullName: req.user.full_name || 'Tendai', appUrl: m().siteUrl(), env })
    res.set('Cache-Control', 'no-store')
    return res.json({ subject: msg.subject, html: msg.html, text: msg.text })
  })

  adminRouter.post('/:key/test', async (req, res) => {
    const c = find(req, res); if (!c) return
    const to = req.user.email
    if (!to) return res.status(400).json({ error: 'Your admin account has no email address' })
    const msg = C.buildCampaignEmail(c, { userId: req.user.id, fullName: req.user.full_name, appUrl: m().siteUrl(), env })
    try {
      const info = await m().sendMail({ to, subject: `[TEST] ${msg.subject}`, html: msg.html, text: msg.text, headers: msg.headers, replyTo: msg.replyTo })
      if (info && info.notConfigured) return res.json({ ok: false, message: 'Email is not set up on this server (SMTP settings missing) — nothing was sent' })
      return res.json({ ok: true, message: `Test sent to ${to}` })
    } catch (e) { return res.status(502).json({ ok: false, message: `The test could not be sent: ${String(e.message || e).slice(0, 200)}` }) }
  })

  adminRouter.post('/:key/send', async (req, res) => {
    const c = find(req, res); if (!c) return
    if (req.body?.confirm !== c.key) return res.status(400).json({ error: 'Confirmation missing' })
    if (!m().isConfigured()) return res.status(400).json({ error: 'Email is not set up on this server (SMTP settings missing)' })
    if (running()) return res.status(409).json({ error: 'A send is already running — wait for it to finish' })
    const job = { startedAt: new Date(), startedBy: req.user.id, total: 0, done: 0, sent: 0, failed: 0 }
    jobs.set(c.key, job)
    console.log(`[campaigns] ${c.key}: run started by user ${req.user.id}`)
    C.sendCampaign(db, c.key, { mailer: m(), limit: req.body?.limit, env, job })
      .then(j => console.log(`[campaigns] ${c.key}: run finished — sent ${j.sent}, failed ${j.failed}${j.reason ? ` (${j.reason})` : ''}`))
      .catch(e => { Object.assign(job, { finished: true, stopped: true, reason: e.message }); console.error('[campaigns] run failed:', e.message) })
    return res.status(202).json({ ok: true, job: publicJob(job) })
  })

  adminRouter.get('/:key/job', (req, res) => {
    const c = find(req, res); if (!c) return
    return res.json({ job: publicJob(jobs.get(c.key)) || null })
  })

  adminRouter.post('/:key/stop', (req, res) => {
    const c = find(req, res); if (!c) return
    const j = jobs.get(c.key)
    if (j && !j.finished) j.cancel = true
    return res.json({ ok: true })
  })

  return { publicRouter, adminRouter }
}

module.exports = { createCampaignRouters }
