'use strict'
/**
 * Welcome outreach for new and existing users:
 *   • the welcome gift — 30 days of the Starter plan, for accounts on the Free plan only
 *   • the welcome email — sent automatically when someone registers (if SMTP is set up),
 *     and from Admin → Welcome messages for people who registered before this existed
 *   • the WhatsApp greeting text — opened in the admin's own WhatsApp (wa.me link) and sent by
 *     hand. Nothing here contacts WhatsApp/Meta.
 *
 * How the gift works without touching paid plans or locking anyone out:
 *   - it is an ordinary `subscriptions` row: plan 'starter', payment_reference 'WELCOME_GIFT',
 *     expires_at = now + 30 days, created one second after the company's Free row so it is the
 *     newest active row and is the one the limits are read from;
 *   - retireExpiredGifts() marks a gift row 'expired' once its date has passed, so the Free row
 *     becomes the active one again (an expired *active* row would block the account);
 *   - one gift per company, ever; never given to a company on a paid plan.
 *
 * Contact details in the messages come from the environment (never hard-coded):
 *   WELCOME_SENDER_NAME   who the message is from          (default "The Lunarae team")
 *   WELCOME_DEMO_WHATSAPP number people can WhatsApp for a demo (optional)
 *   WELCOME_REPLY_TO      reply-to address for the email   (optional)
 *   WELCOME_AUTO=off      turn off the automatic gift + email at registration
 */

const GIFT_REF = 'WELCOME_GIFT'
const GIFT_DAYS = 30
const GIFT_PLAN = 'starter'
const FREE_PLANS = new Set(['', 'free', 'free_trial'])

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const oneLine = s => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim()
const firstName = full => oneLine(full).split(/\s+/)[0] || 'there'
const fmtDate = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

function contact(env = process.env) {
  return {
    sender:   oneLine(env.WELCOME_SENDER_NAME) || 'The Lunarae team',
    whatsapp: oneLine(env.WELCOME_DEMO_WHATSAPP) || '',
    replyTo:  oneLine(env.WELCOME_REPLY_TO) || '',
  }
}

/* ── Gift ─────────────────────────────────────────────────────────────── */

/** Retire welcome gifts whose 30 days are over, so the Free plan applies again. Never throws. */
async function retireExpiredGifts(db, companyId) {
  try {
    await db.query(
      `UPDATE subscriptions SET status = 'expired'
        WHERE payment_reference = ? AND status = 'active' AND expires_at IS NOT NULL AND expires_at < NOW()
          ${companyId ? 'AND company_id = ?' : ''}`,
      companyId ? [GIFT_REF, companyId] : [GIFT_REF])
  } catch { /* old schema without payment_reference/expires_at: no gifts can exist */ }
}

/** The company's gift if it is still running: { expiresAt } — otherwise null. */
async function activeGift(db, companyId) {
  if (!companyId) return null
  await retireExpiredGifts(db, companyId)
  try {
    const [rows] = await db.query(
      `SELECT id, expires_at FROM subscriptions
        WHERE company_id = ? AND payment_reference = ? AND status = 'active' LIMIT 1`, [companyId, GIFT_REF])
    return rows && rows[0] ? { subscriptionId: rows[0].id, expiresAt: rows[0].expires_at } : null
  } catch { return null }
}

/**
 * Give the company 30 days of Starter. Returns { granted, reason, expiresAt, subscriptionId }.
 * reason: 'granted' | 'no_company' | 'already_given' | 'paid_plan' | 'schema' (DB lacks the 0004 columns)
 */
async function grantWelcomeGift(db, companyId, { ensureBase, now = new Date() } = {}) {
  if (!companyId) return { granted: false, reason: 'no_company' }
  let prior
  try {
    ;[prior] = await db.query('SELECT id FROM subscriptions WHERE company_id = ? AND payment_reference = ? LIMIT 1', [companyId, GIFT_REF])
  } catch { return { granted: false, reason: 'schema' } }
  if (prior && prior.length) return { granted: false, reason: 'already_given' }

  // Make sure the Free row exists first, so there is something to fall back to after 30 days
  if (ensureBase) await ensureBase(companyId)
  const [cur] = await db.query(
    `SELECT plan FROM subscriptions WHERE company_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`, [companyId])
  const plan = String((cur && cur[0] && cur[0].plan) || '').toLowerCase()
  if (cur && cur.length && !FREE_PLANS.has(plan)) return { granted: false, reason: 'paid_plan' }

  const expiresAt = new Date(now.getTime() + GIFT_DAYS * 24 * 60 * 60 * 1000)
  let r
  try {
    ;[r] = await db.query(
      `INSERT INTO subscriptions (company_id, plan, start_date, starts_at, expires_at, status, payment_reference, created_at)
       VALUES (?, ?, CURDATE(), NOW(), ?, 'active', ?, DATE_ADD(NOW(), INTERVAL 1 SECOND))`,
      [companyId, GIFT_PLAN, expiresAt, GIFT_REF])
  } catch { return { granted: false, reason: 'schema' } }
  return { granted: true, reason: 'granted', expiresAt, subscriptionId: r && r.insertId }
}

/* ── Messages ─────────────────────────────────────────────────────────── */

function buildWelcomeEmail({ fullName, companyName, gift, appUrl, env = process.env }) {
  const c = contact(env)
  const name = firstName(fullName)
  const company = oneLine(companyName) || 'your business'
  const until = gift && gift.expiresAt ? fmtDate(gift.expiresAt) : null
  const dashboard = `${String(appUrl || '').replace(/\/+$/, '')}/dashboard`
  const demoWays = c.whatsapp ? `reply to this email or WhatsApp us on ${c.whatsapp}` : 'reply to this email'

  const subject = oneLine(until ? `Welcome to Lunarae, ${name} — a gift is waiting for you` : `Welcome to Lunarae, ${name}`)
  const html = `
  <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;background:#f7f8fa;padding:28px">
    <div style="background:#fff;border-radius:14px;padding:30px;border:1px solid #e8eaed">
      <div style="text-align:center;margin-bottom:22px">
        <span style="display:inline-block;background:#4F46E5;border-radius:10px;padding:10px 18px;color:#fff;font-weight:700;font-size:16px">Lunarae AI</span>
      </div>
      <h2 style="color:#0F172A;font-size:21px;margin:0 0 12px">Welcome, ${esc(name)} 👋</h2>
      <p style="color:#334155;font-size:15px;line-height:1.65;margin:0 0 14px">
        Thank you for joining Lunarae. I'm happy to show you how Lunarae can help ${esc(company)}:
        it reads your invoices, finds the right tariff codes, works out duty and VAT,
        and prepares your Bill of Entry and the ASYCUDA file for ZIMRA.
      </p>
      ${until ? `
      <div style="background:#FFF8E6;border:1px solid #F4D27A;border-radius:12px;padding:16px 18px;margin:0 0 14px">
        <div style="font-size:16px;font-weight:700;color:#7A5200;margin-bottom:4px">🎁 A gift on your dashboard</div>
        <div style="color:#5B4A1F;font-size:14.5px;line-height:1.6">
          We've given you <strong>30 days of the Starter plan, free</strong> — up to 50 Bills of Entry a month,
          until <strong>${esc(until)}</strong>. There is nothing to pay. Afterwards your account simply goes back to the Free plan.
        </div>
      </div>` : ''}
      <p style="color:#334155;font-size:15px;line-height:1.65;margin:0 0 20px">
        Would you like a short demonstration? Just ${esc(demoWays)} and we'll arrange a time that suits you.
      </p>
      <div style="text-align:center;margin:0 0 22px">
        <a href="${esc(dashboard)}" style="display:inline-block;background:#4F46E5;color:#fff;text-decoration:none;font-weight:700;font-size:15px;border-radius:10px;padding:12px 26px">Open my dashboard</a>
      </div>
      <p style="color:#334155;font-size:15px;margin:0">Warm regards,<br><strong>${esc(c.sender)}</strong></p>
      <hr style="border:none;border-top:1px solid #E8EAED;margin:22px 0">
      <p style="color:#94A3B8;font-size:11px;text-align:center;margin:0">Lunarae Customs Intelligence Platform &middot; Zimbabwe</p>
    </div>
  </div>`

  const text = [
    `Welcome, ${name}!`, '',
    `Thank you for joining Lunarae. I'm happy to show you how Lunarae can help ${company}: it reads your invoices, finds the right tariff codes, works out duty and VAT, and prepares your Bill of Entry and the ASYCUDA file for ZIMRA.`, '',
    ...(until ? [`A GIFT ON YOUR DASHBOARD: 30 days of the Starter plan, free — up to 50 Bills of Entry a month, until ${until}. Nothing to pay; afterwards your account goes back to the Free plan.`, ''] : []),
    `Would you like a short demonstration? Just ${demoWays} and we'll arrange a time that suits you.`, '',
    `Open your dashboard: ${dashboard}`, '',
    'Warm regards,', c.sender,
  ].join('\n')

  return { subject, html, text, replyTo: c.replyTo || undefined }
}

function buildWhatsAppText({ fullName, companyName, gift, appUrl, env = process.env }) {
  const c = contact(env)
  const until = gift && gift.expiresAt ? fmtDate(gift.expiresAt) : null
  const company = oneLine(companyName)
  return [
    `Hi ${firstName(fullName)} 👋 This is ${c.sender} from Lunarae AI. Thank you for registering!`,
    '',
    `I'm happy to share how Lunarae can help ${company || 'your business'} — it reads your invoices, finds the tariff codes, works out duty and VAT, and prepares your Bill of Entry for ZIMRA.`,
    ...(until ? ['', `🎁 We've added a gift to your Lunarae dashboard: 30 days of the Starter plan, free (until ${until}).`] : []),
    '',
    `If you'd like a short demonstration, just reply here and we'll find a time that suits you.`,
    ...(appUrl ? ['', String(appUrl).replace(/\/+$/, '')] : []),
  ].join('\n')
}

/**
 * Phone → digits for wa.me. Zimbabwe local numbers (07…, 10 digits) become 2637…;
 * "+263…" / "00263…" keep their country code. Returns null when it doesn't look like a phone.
 */
function waNumber(phone) {
  let d = String(phone || '').replace(/[^\d+]/g, '')
  if (!d) return null
  if (d.startsWith('+')) d = d.slice(1)
  else if (d.startsWith('00')) d = d.slice(2)
  else if (/^0\d{9}$/.test(d)) d = '263' + d.slice(1)
  d = d.replace(/\D/g, '')
  return d.length >= 9 && d.length <= 15 ? d : null
}
const waLink = (phone, text) => { const n = waNumber(phone); return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null }

/* ── Records (table welcome_outreach, migration 0013) ─────────────────── */

async function record(db, userId, companyId, fields) {
  const cols = Object.keys(fields)
  if (!cols.length) return
  try {
    await db.query(
      `INSERT INTO welcome_outreach (user_id, company_id, ${cols.join(', ')}) VALUES (?, ?, ${cols.map(() => '?').join(', ')})
       ON DUPLICATE KEY UPDATE ${cols.map(c => `${c} = VALUES(${c})`).join(', ')}`,
      [userId, companyId || null, ...cols.map(c => fields[c])])
  } catch (e) { console.warn('[welcome] could not record outreach (run migration 0013?):', e.code || e.message) }
}

/** Send the welcome email and record the outcome. Returns 'sent' | 'not_configured' | 'failed'. */
async function sendWelcomeEmail(db, user, { mailer, gift, appUrl } = {}) {
  const m = mailer || require('../utils/mailer')
  const msg = buildWelcomeEmail({ fullName: user.full_name, companyName: user.company_name, gift, appUrl: appUrl || m.siteUrl() })
  let status = 'failed', error = null
  try {
    const info = await m.sendMail({ to: user.email, subject: msg.subject, html: msg.html, text: msg.text, replyTo: msg.replyTo })
    status = info && info.notConfigured ? 'not_configured' : 'sent'
  } catch (e) { error = String(e.message || e).slice(0, 250) }
  await record(db, user.id, user.company_id, {
    email_status: status, email_error: error, ...(status === 'sent' ? { email_sent_at: new Date() } : {}),
  })
  return status
}

/**
 * Called after a new account is created (email sign-up or Google). Fire-and-forget:
 * never throws, never delays the sign-up response.
 */
function onUserRegistered(db, user, { env = process.env, mailer, ensureBase } = {}) {
  if (String(env.WELCOME_AUTO || '').toLowerCase() === 'off' || !user || !user.id) return Promise.resolve(null)
  return (async () => {
    let gift = null
    try {
      const g = await grantWelcomeGift(db, user.company_id, { ensureBase })
      if (g.granted) { gift = g; await record(db, user.id, user.company_id, { gift_subscription_id: g.subscriptionId || null, gift_expires_at: g.expiresAt }) }
    } catch (e) { console.warn('[welcome] gift failed:', e.message) }
    try { await sendWelcomeEmail(db, user, { mailer, gift }) } catch (e) { console.warn('[welcome] email failed:', e.message) }
    return gift
  })().catch(() => null)
}

module.exports = {
  GIFT_REF, GIFT_DAYS, GIFT_PLAN,
  retireExpiredGifts, activeGift, grantWelcomeGift,
  buildWelcomeEmail, buildWhatsAppText, waNumber, waLink,
  sendWelcomeEmail, onUserRegistered, record,
}
