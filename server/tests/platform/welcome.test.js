'use strict'
/**
 * Welcome outreach (2026-12-16).
 *  - gift: 30 days of Starter for Free accounts only; one per company; never for paid plans
 *  - after 30 days the gift is retired and the Free plan is the active one again (no lock-out)
 *  - welcome email + WhatsApp text: plain words, the gift date, demo offer, escaped names, no invented contact
 *  - wa.me numbers: Zimbabwe local 07… → 2637…, +/00 prefixes, junk rejected
 *  - sign-up hook: never throws, respects WELCOME_AUTO=off, records the email outcome
 * Run: node tests/platform/welcome.test.js   (from server/)
 */
const H = require('../security/_harness')
const W = require('../../welcome/welcomeService')
const { check, section } = H

// ── In-memory subscriptions / welcome_outreach with a movable clock ──────────
function makeDb() {
  let now = new Date('2026-12-16T09:00:00Z')
  let id = 0
  const subs = [], outreach = new Map()
  const db = {
    subs, outreach,
    advance(days) { now = new Date(now.getTime() + days * 86400000) },
    get now() { return now },
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim()
      if (/^UPDATE subscriptions SET status = 'expired'/.test(s)) {
        let n = 0
        for (const r of subs) if (r.payment_reference === p[0] && r.status === 'active' && r.expires_at && r.expires_at < now && (p[1] == null || r.company_id === p[1])) { r.status = 'expired'; n++ }
        return [{ affectedRows: n }]
      }
      if (/^SELECT id, expires_at FROM subscriptions/.test(s)) return [subs.filter(r => r.company_id === p[0] && r.payment_reference === p[1] && r.status === 'active').slice(0, 1)]
      if (/^SELECT id FROM subscriptions WHERE company_id = \? AND payment_reference/.test(s)) return [subs.filter(r => r.company_id === p[0] && r.payment_reference === p[1]).slice(0, 1)]
      if (/^SELECT plan FROM subscriptions/.test(s)) return [subs.filter(r => r.company_id === p[0] && r.status === 'active').sort((a, b) => b.created_at - a.created_at).slice(0, 1)]
      if (/^INSERT INTO subscriptions/.test(s)) {
        const r = { id: ++id, company_id: p[0], plan: p[1], expires_at: p[2], status: 'active', payment_reference: p[3], created_at: new Date(now.getTime() + 1000) }
        subs.push(r); return [{ insertId: r.id }]
      }
      if (/^INSERT INTO welcome_outreach/.test(s)) {
        const cols = s.match(/\(user_id, company_id, ([^)]*)\)/)[1].split(', ')
        const row = outreach.get(p[0]) || { user_id: p[0], company_id: p[1] }
        cols.forEach((c, i) => { row[c] = p[2 + i] })
        outreach.set(p[0], row); return [{}]
      }
      throw new Error('fake db: unexpected SQL ' + s.slice(0, 80))
    },
  }
  db.freeRow = (company_id, plan = 'free') => { const r = { id: ++id, company_id, plan, status: 'active', expires_at: null, payment_reference: null, created_at: new Date(now.getTime() - 86400000) }; subs.push(r); return r }
  db.activePlan = company_id => (subs.filter(r => r.company_id === company_id && r.status === 'active').sort((a, b) => b.created_at - a.created_at)[0] || {}).plan
  return db
}

;(async () => {
  section('Gift: Free accounts get 30 days of Starter')
  {
    const db = makeDb(); db.freeRow(1)
    const g = await W.grantWelcomeGift(db, 1, { now: db.now })
    check(g.granted && g.reason === 'granted', 'Free company receives the gift')
    check(Math.round((g.expiresAt - db.now) / 86400000) === 30, 'gift lasts 30 days')
    check(db.activePlan(1) === 'starter', 'Starter is now the active plan (newest row)')
    const again = await W.grantWelcomeGift(db, 1, { now: db.now })
    check(!again.granted && again.reason === 'already_given', 'second gift for the same company is refused')
    check(!!(await W.activeGift(db, 1)), 'activeGift reports the running gift')
  }

  section('Gift: never for paid plans; base Free row is created first')
  {
    const db = makeDb(); db.freeRow(2, 'professional')
    const g = await W.grantWelcomeGift(db, 2, { now: db.now })
    check(!g.granted && g.reason === 'paid_plan', 'Professional company is not given the gift')
    check(db.activePlan(2) === 'professional', 'paid plan untouched')
    let ensured = null
    const db2 = makeDb()
    const g2 = await W.grantWelcomeGift(db2, 3, { now: db2.now, ensureBase: async cid => { ensured = cid; db2.freeRow(cid) } })
    check(ensured === 3 && g2.granted, 'brand-new company: Free row ensured, then gift given')
    check((await W.grantWelcomeGift(db2, null)).reason === 'no_company', 'no company → no gift')
  }

  section('After 30 days the account falls back to Free (no lock-out)')
  {
    const db = makeDb(); db.freeRow(4)
    await W.grantWelcomeGift(db, 4, { now: db.now })
    db.advance(29); await W.retireExpiredGifts(db, 4)
    check(db.activePlan(4) === 'starter', 'day 29: still Starter')
    db.advance(2); await W.retireExpiredGifts(db, 4)
    check(db.activePlan(4) === 'free', 'day 31: gift retired, Free is the active plan again')
    check(db.subs.find(r => r.payment_reference === W.GIFT_REF).status === 'expired', 'gift row marked expired (not deleted)')
    check((await W.activeGift(db, 4)) === null, 'no active gift reported')
    check((await W.grantWelcomeGift(db, 4, { now: db.now })).reason === 'already_given', 'cannot be given a second time after it ends')
  }

  section('Messages')
  {
    const gift = { expiresAt: new Date('2027-01-15T09:00:00Z') }
    const env = { WELCOME_SENDER_NAME: 'Tatenda from Lunarae', WELCOME_DEMO_WHATSAPP: '+263 77 000 0000' }
    const m = W.buildWelcomeEmail({ fullName: 'Rudo Moyo', companyName: 'Moyo <Clearing>', gift, appUrl: 'https://ai.example/', env })
    check(/Welcome to Lunarae, Rudo — a gift is waiting for you/.test(m.subject), 'subject greets by first name and mentions the gift')
    check(m.html.includes('Moyo &lt;Clearing&gt;') && !m.html.includes('<Clearing>'), 'company name is HTML-escaped')
    check(/30 days of the Starter plan, free/.test(m.text) && /15 January 2027/.test(m.text), 'gift and end date in the email')
    check(/demonstration/.test(m.text) && m.text.includes('+263 77 000 0000'), 'demo offer with the configured WhatsApp number')
    check(m.html.includes('https://ai.example/dashboard'), 'button opens the dashboard')
    const plain = W.buildWelcomeEmail({ fullName: 'Rudo', companyName: 'X', gift: null, appUrl: 'https://ai.example', env: {} })
    check(!/gift/i.test(plain.subject) && !/Starter/.test(plain.text), 'no gift → no gift wording')
    check(/The Lunarae team/.test(plain.text) && /reply to this email/.test(plain.text) && !/WhatsApp us/.test(plain.text), 'no contact configured → nothing invented')
    const bad = W.buildWelcomeEmail({ fullName: 'Eve\r\nBcc: x@y.z', companyName: 'X', gift: null, appUrl: '', env: {} })
    check(!/[\r\n]/.test(bad.subject), 'subject cannot carry header line breaks')
    const wa = W.buildWhatsAppText({ fullName: 'Rudo Moyo', companyName: 'Moyo Clearing', gift, appUrl: 'https://ai.example', env })
    check(/^Hi Rudo 👋 This is Tatenda from Lunarae/.test(wa) && /gift to your Lunarae dashboard/.test(wa) && /demonstration/.test(wa), 'WhatsApp text: greeting, gift, demo offer')
  }

  section('WhatsApp numbers')
  check(W.waNumber('0772 123 456') === '263772123456', 'Zimbabwe 07… → 2637…')
  check(W.waNumber('+263 77 212 3456') === '263772123456', '+263 kept')
  check(W.waNumber('0027 82 123 4567') === '27821234567', '00 prefix → international')
  check(W.waNumber('abc') === null && W.waNumber('') === null && W.waNumber('123') === null, 'junk rejected')
  check(/^https:\/\/wa\.me\/263772123456\?text=Hi%20/.test(W.waLink('0772123456', 'Hi there')), 'wa.me link with encoded text')
  check(W.waLink(null, 'x') === null, 'no phone → no link')

  section('Sign-up hook')
  {
    const db = makeDb(); db.freeRow(7)
    const sent = []
    const mailer = { siteUrl: () => 'https://ai.example', sendMail: async m => { sent.push(m); return { messageId: '1' } } }
    const user = { id: 70, company_id: 7, full_name: 'Farai N', email: 'f@example.com', company_name: 'FN Imports' }
    const gift = await W.onUserRegistered(db, user, { env: {}, mailer })
    check(gift && gift.granted, 'new user gets the gift')
    check(sent.length === 1 && sent[0].to === 'f@example.com' && /gift is waiting/.test(sent[0].subject), 'welcome email sent with the gift')
    const o = db.outreach.get(70)
    check(o && o.email_status === 'sent' && o.email_sent_at && o.gift_expires_at, 'outcome recorded (email + gift)')

    const db2 = makeDb(); db2.freeRow(8)
    const off = await W.onUserRegistered(db2, { id: 80, company_id: 8 }, { env: { WELCOME_AUTO: 'off' }, mailer })
    check(off === null && db2.subs.length === 1, 'WELCOME_AUTO=off → nothing happens')

    const db3 = makeDb(); db3.freeRow(9)
    const broken = { siteUrl: () => '', sendMail: async () => { throw new Error('SMTP down') } }
    let threw = false
    try { await W.onUserRegistered(db3, { id: 90, company_id: 9, email: 'z@example.com', full_name: 'Z' }, { env: {}, mailer: broken }) } catch { threw = true }
    check(!threw && db3.outreach.get(90).email_status === 'failed', 'mail server down → no crash, recorded as failed')

    const db4 = makeDb(); db4.freeRow(10)
    const notCfg = { siteUrl: () => '', sendMail: async () => ({ devMode: true, notConfigured: true }) }
    await W.onUserRegistered(db4, { id: 100, company_id: 10, email: 'n@example.com', full_name: 'N' }, { env: {}, mailer: notCfg })
    check(db4.outreach.get(100).email_status === 'not_configured' && !db4.outreach.get(100).email_sent_at, 'SMTP not set up → not marked as sent')
  }

  H.summary('Welcome outreach')
})()
