'use strict'
/**
 * Welcome outreach API.
 *   GET  /api/welcome/gift                           signed-in user: is a welcome gift running?
 *   GET  /api/admin/welcome/users                    super_admin: people, contact status, WhatsApp links
 *   POST /api/admin/welcome/users/:id/gift           super_admin: give the 30-day Starter gift
 *   POST /api/admin/welcome/users/:id/email          super_admin: send the welcome email
 *   POST /api/admin/welcome/users/:id/whatsapp       super_admin: { sent: true|false } mark the WhatsApp greeting
 *   POST /api/admin/welcome/bulk                     super_admin: { action: 'gift'|'email', userIds: [] } (max 200)
 * WhatsApp is never sent from here: the admin opens the wa.me link and presses send in their own WhatsApp.
 */
const express = require('express')
const W = require('./welcomeService')

function createWelcomeRouters({ db, verify, requireRole, mailer, ensureBase }) {
  const userRouter = express.Router()
  const adminRouter = express.Router()
  const ensure = ensureBase || (id => require('../routes/subscription').ensureSubscription(id))

  userRouter.get('/gift', verify, async (req, res) => {
    try {
      const g = await W.activeGift(db, req.user.company_id)
      if (!g) return res.json({ active: false })
      const daysLeft = Math.max(0, Math.ceil((new Date(g.expiresAt) - Date.now()) / 86400000))
      return res.json({ active: true, plan: 'Starter', boes_per_month: 50, expires_at: g.expiresAt, days_left: daysLeft })
    } catch { return res.json({ active: false }) }
  })

  adminRouter.use(verify, requireRole('super_admin'))

  async function loadUser(id) {
    const [rows] = await db.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.company_id, u.role, u.status, u.created_at, u.last_login, c.company_name
         FROM users u LEFT JOIN companies c ON c.id = u.company_id WHERE u.id = ? LIMIT 1`, [id])
    return rows && rows[0]
  }

  adminRouter.get('/users', async (req, res) => {
    try {
      let rows, needsMigration = false
      const base = `SELECT u.id, u.full_name, u.email, u.phone, u.company_id, u.role, u.status, u.created_at, u.last_login, c.company_name,
               (SELECT s.plan FROM subscriptions s WHERE s.company_id = u.company_id AND s.status = 'active' ORDER BY s.created_at DESC LIMIT 1) AS plan`
      try {
        ;[rows] = await db.query(`${base},
               wo.email_sent_at, wo.email_status, wo.whatsapp_marked_at, wo.gift_expires_at
             FROM users u LEFT JOIN companies c ON c.id = u.company_id
             LEFT JOIN welcome_outreach wo ON wo.user_id = u.id
             WHERE u.role <> 'super_admin' ORDER BY u.created_at DESC LIMIT 2000`)
      } catch (e) {
        if (!/welcome_outreach/.test(e.message || '')) throw e
        needsMigration = true
        ;[rows] = await db.query(`${base} FROM users u LEFT JOIN companies c ON c.id = u.company_id
             WHERE u.role <> 'super_admin' ORDER BY u.created_at DESC LIMIT 2000`)
      }
      const appUrl = (mailer || require('../utils/mailer')).siteUrl()
      const gifts = new Map()
      const users = []
      for (const u of rows) {
        if (!gifts.has(u.company_id)) gifts.set(u.company_id, await W.activeGift(db, u.company_id))
        const gift = gifts.get(u.company_id)
        const text = W.buildWhatsAppText({ fullName: u.full_name, companyName: u.company_name, gift, appUrl })
        users.push({
          id: u.id, full_name: u.full_name, email: u.email, phone: u.phone || null, company_name: u.company_name,
          role: u.role, status: u.status, registered_at: u.created_at, last_login: u.last_login,
          logged_in: !!u.last_login, plan: u.plan || 'free',
          gift_expires_at: gift ? gift.expiresAt : null,
          email_sent_at: u.email_sent_at || null, email_status: u.email_status || null,
          whatsapp_marked_at: u.whatsapp_marked_at || null,
          whatsapp_number: W.waNumber(u.phone), whatsapp_link: W.waLink(u.phone, text), whatsapp_text: text,
        })
      }
      return res.json({ users, needsMigration, emailConfigured: (mailer || require('../utils/mailer')).isConfigured() })
    } catch (e) {
      console.error('[welcome/users]', e.message)
      return res.status(500).json({ error: 'Could not load users' })
    }
  })

  async function giftFor(u) {
    const g = await W.grantWelcomeGift(db, u.company_id, { ensureBase: ensure })
    if (g.granted) await W.record(db, u.id, u.company_id, { gift_subscription_id: g.subscriptionId || null, gift_expires_at: g.expiresAt })
    return g
  }
  const GIFT_MSG = {
    granted: 'Gift given: 30 days of Starter', already_given: 'This company has already had the welcome gift',
    paid_plan: 'Not given: the company is on a paid plan', no_company: 'Not given: user has no company',
    schema: 'Not given: run database migration 0004 first',
  }

  adminRouter.post('/users/:id/gift', async (req, res) => {
    const u = await loadUser(Number(req.params.id)).catch(() => null)
    if (!u) return res.status(404).json({ error: 'User not found' })
    const g = await giftFor(u)
    return res.json({ ...g, message: GIFT_MSG[g.reason] || g.reason })
  })

  adminRouter.post('/users/:id/email', async (req, res) => {
    const u = await loadUser(Number(req.params.id)).catch(() => null)
    if (!u) return res.status(404).json({ error: 'User not found' })
    const gift = await W.activeGift(db, u.company_id)
    const status = await W.sendWelcomeEmail(db, u, { mailer, gift })
    return res.json({ status, message: status === 'sent' ? `Welcome email sent to ${u.email}` : status === 'not_configured' ? 'Email is not set up on this server (SMTP settings missing) — nothing was sent' : 'The email could not be sent' })
  })

  adminRouter.post('/users/:id/whatsapp', async (req, res) => {
    const u = await loadUser(Number(req.params.id)).catch(() => null)
    if (!u) return res.status(404).json({ error: 'User not found' })
    const sent = req.body?.sent !== false
    await W.record(db, u.id, u.company_id, { whatsapp_marked_at: sent ? new Date() : null, whatsapp_marked_by: sent ? req.user.id : null })
    return res.json({ ok: true, whatsapp_marked_at: sent ? new Date() : null })
  })

  adminRouter.post('/bulk', async (req, res) => {
    const action = req.body?.action
    const ids = Array.isArray(req.body?.userIds) ? req.body.userIds.map(Number).filter(Boolean).slice(0, 200) : []
    if (!['gift', 'email'].includes(action) || !ids.length) return res.status(400).json({ error: 'Choose an action and at least one person' })
    const results = []
    for (const id of ids) {
      const u = await loadUser(id).catch(() => null)
      if (!u) { results.push({ id, ok: false, status: 'not_found' }); continue }
      if (action === 'gift') { const g = await giftFor(u); results.push({ id, ok: g.granted, status: g.reason }) }
      else { const s = await W.sendWelcomeEmail(db, u, { mailer, gift: await W.activeGift(db, u.company_id) }); results.push({ id, ok: s === 'sent', status: s }) }
    }
    const tally = results.reduce((t, r) => (t[r.status] = (t[r.status] || 0) + 1, t), {})
    return res.json({ results, tally })
  })

  return { userRouter, adminRouter }
}

module.exports = { createWelcomeRouters }
