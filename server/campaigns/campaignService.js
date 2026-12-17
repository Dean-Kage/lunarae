'use strict'
/**
 * Email campaigns — feature announcements to registered users, sent from Admin → Email Campaigns.
 *
 * Safety rules (do not relax without the owner's say-so):
 *   • nothing is sent automatically: an admin previews, sends a test to themselves, then confirms;
 *   • each person gets a campaign at most once (campaign_sends, migration 0014);
 *   • every email has an Unsubscribe link + List-Unsubscribe headers (Gmail one-click), and people
 *     who unsubscribe (email_optouts) are skipped by every campaign;
 *   • sending is throttled (one email every few seconds, a cap per run) because cPanel mailboxes
 *     have an hourly limit; a run stops by itself after repeated failures (likely that limit).
 *
 * Campaign content lives in CAMPAIGNS below. Images are served from the site itself
 * (public/media/email/...), so they only show once that release is live.
 * Claims rule for the translation campaign: "Chinese, Portuguese, French, Arabic and more",
 * never "any language" (scanned invoices: OCR reads English and Chinese only).
 */
const crypto = require('crypto')

const CAMPAIGNS = [
  {
    key: 'translate-2026-12',
    name: 'Invoice translation (Dec 2026)',
    subject: 'Chinese invoice? No worries.',
    preheader: 'Lunarae now translates supplier invoices into English, in one click.',
    eyebrow: 'New in Lunarae',
    headline: ['Chinese invoice?', 'No worries.'],
    gif: '/media/email/translate-2026-12.gif',
    gifAlt: 'A Chinese supplier invoice turning into English in Lunarae',
    gifWidth: 496, gifHeight: 427,   // file is 520×448 (sharper on phones); shown at 496 px
    paragraphs: [
      'Lunarae can now translate your supplier invoices into English: <strong>Chinese, Portuguese, French, Arabic and more</strong>.',
      'Upload the invoice, press <strong>Translate to English</strong>, and carry on with your Bill of Entry. Lunarae checks every number against the original and warns you if anything doesn’t match.',
    ],
    ctaLabel: 'Try it now',
    ctaPath: '/boe/workspace',
  },
]

const SEND_DELAY_MS = 3000      // one email every 3 s  (~1,200/hour at most; the cap below keeps runs small)
const MAX_PER_RUN = 150
const STOP_AFTER_FAILURES = 3   // consecutive failures → stop (probably the mailbox's hourly limit)

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const oneLine = s => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim()
const firstName = full => oneLine(full).split(/\s+/)[0] || 'there'
const stripTags = s => String(s).replace(/<[^>]+>/g, '').replace(/&rsquo;|’/g, '’')
const base = url => String(url || '').replace(/\/+$/, '')

const getCampaign = key => CAMPAIGNS.find(c => c.key === key) || null

/* ── Unsubscribe links (signed, so nobody can unsubscribe someone else by guessing ids) ── */

function unsubSecret(env = process.env) {
  const s = env.UNSUBSCRIBE_SECRET || env.JWT_SECRET
  if (!s) throw new Error('UNSUBSCRIBE_SECRET or JWT_SECRET must be set to build unsubscribe links')
  return s
}
function unsubToken(userId, env = process.env) {
  return crypto.createHmac('sha256', unsubSecret(env)).update(`unsub:${Number(userId)}`).digest('base64url').slice(0, 32)
}
function verifyUnsubToken(userId, token, env = process.env) {
  if (!Number(userId) || typeof token !== 'string' || !token) return false
  const want = Buffer.from(unsubToken(userId, env)), got = Buffer.from(token)
  return want.length === got.length && crypto.timingSafeEqual(want, got)
}
const unsubUrl = (appUrl, userId, env) => `${base(appUrl)}/api/email/unsubscribe?u=${Number(userId)}&t=${unsubToken(userId, env)}`

/* ── The email ─────────────────────────────────────────────────────────── */

function buildCampaignEmail(campaign, { userId, fullName, appUrl, env = process.env }) {
  const site = base(appUrl)
  const cta = `${site}${campaign.ctaPath}`
  const unsub = unsubUrl(site, userId, env)
  const name = firstName(fullName)
  const [h1, h2] = campaign.headline
  const host = site.replace(/^https?:\/\//, '')
  const wa = oneLine(env.WELCOME_DEMO_WHATSAPP)

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(campaign.subject)}</title></head>
<body style="margin:0;padding:0;background:#F4F2EE">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#F4F2EE">${esc(campaign.preheader)}&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F2EE">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background:#FFFFFF;border-radius:18px;border:1px solid #E7E3F3">
    <tr><td style="padding:26px 32px 0 32px;font-family:Arial,Helvetica,sans-serif">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="vertical-align:middle"><img src="${esc(site)}/media/lunaraeai_logo.png" width="34" height="34" alt="" style="display:block;border:0"></td>
        <td style="vertical-align:middle;padding-left:8px;font-size:17px;font-weight:bold;color:#15122B">Lunarae <span style="color:#6A45F5">AI</span></td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:22px 32px 0 32px;font-family:Arial,Helvetica,sans-serif">
      <div style="display:inline-block;background:#EFEAFF;color:#5A35E0;font-size:12px;font-weight:bold;letter-spacing:.06em;text-transform:uppercase;border-radius:999px;padding:5px 12px">${esc(campaign.eyebrow)}</div>
      <h1 style="margin:14px 0 0 0;font-size:32px;line-height:1.15;color:#15122B;font-weight:800;letter-spacing:-.5px">${esc(h1)}<br><span style="color:#6A45F5">${esc(h2)}</span></h1>
    </td></tr>
    <tr><td align="center" style="padding:22px 32px 0 32px">
      <a href="${esc(cta)}" style="text-decoration:none"><img src="${esc(site)}${esc(campaign.gif)}" width="${campaign.gifWidth}" alt="${esc(campaign.gifAlt)}" style="display:block;width:100%;max-width:${campaign.gifWidth}px;height:auto;border:0;border-radius:14px;background:#F4F2EE"></a>
    </td></tr>
    <tr><td style="padding:22px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:15.5px;line-height:1.65;color:#3B3757">
      <p style="margin:0 0 12px 0">Hi ${esc(name)},</p>
      ${campaign.paragraphs.map(p => `<p style="margin:0 0 12px 0">${p}</p>`).join('\n      ')}
    </td></tr>
    <tr><td align="center" style="padding:10px 32px 28px 32px;font-family:Arial,Helvetica,sans-serif">
      <a href="${esc(cta)}" style="display:inline-block;background:#6A45F5;color:#FFFFFF;text-decoration:none;font-weight:bold;font-size:16px;border-radius:12px;padding:14px 30px">${esc(campaign.ctaLabel)} &rarr;</a>
      <div style="margin-top:12px;font-size:13px;color:#7A7690">${esc(host)}${wa ? ` &middot; WhatsApp ${esc(wa)}` : ''}</div>
    </td></tr>
  </table>
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px">
    <tr><td align="center" style="padding:16px 20px;font-family:Arial,Helvetica,sans-serif;font-size:11.5px;line-height:1.6;color:#9A96AA">
      You're receiving this because you have a Lunarae AI account.<br>
      <a href="${esc(unsub)}" style="color:#9A96AA;text-decoration:underline">Unsubscribe from announcements</a> &middot; Lunarae Customs Intelligence Platform &middot; Zimbabwe
    </td></tr>
  </table>
</td></tr></table>
</body></html>`

  const text = [
    `${h1} ${h2}`, '',
    `Hi ${name},`, '',
    ...campaign.paragraphs.map(p => stripTags(p) + '\n'),
    `${campaign.ctaLabel}: ${cta}`,
    ...(wa ? [`WhatsApp: ${wa}`] : []), '',
    '—', `You're receiving this because you have a Lunarae AI account.`, `Unsubscribe: ${unsub}`,
  ].join('\n')

  return {
    subject: oneLine(campaign.subject), html, text,
    headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    replyTo: oneLine(env.WELCOME_REPLY_TO) || undefined,
  }
}

/* ── Who gets it ───────────────────────────────────────────────────────── */

const AUDIENCE_SQL = `FROM users u
  WHERE u.role <> 'super_admin' AND (u.status IS NULL OR u.status = 'active')
    AND u.email IS NOT NULL AND u.email LIKE '%_@_%'
    AND NOT EXISTS (SELECT 1 FROM email_optouts o WHERE o.user_id = u.id)`

async function audienceCounts(db, key) {
  const [[a]] = await db.query(`SELECT COUNT(*) AS n ${AUDIENCE_SQL}`)
  const [[o]] = await db.query('SELECT COUNT(*) AS n FROM email_optouts')
  const [rows] = await db.query('SELECT status, COUNT(*) AS n FROM campaign_sends WHERE campaign_key = ? GROUP BY status', [key])
  const by = Object.fromEntries((rows || []).map(r => [r.status, Number(r.n)]))
  const [[w]] = await db.query(`SELECT COUNT(*) AS n ${AUDIENCE_SQL}
    AND NOT EXISTS (SELECT 1 FROM campaign_sends s WHERE s.campaign_key = ? AND s.user_id = u.id AND s.status = 'sent')`, [key])
  return { audience: Number(a.n), optedOut: Number(o.n), sent: by.sent || 0, failed: by.failed || 0, waiting: Number(w.n) }
}

async function nextRecipients(db, key, limit) {
  const [rows] = await db.query(`SELECT u.id, u.full_name, u.email ${AUDIENCE_SQL}
    AND NOT EXISTS (SELECT 1 FROM campaign_sends s WHERE s.campaign_key = ? AND s.user_id = u.id AND s.status = 'sent')
    ORDER BY u.id LIMIT ?`, [key, Number(limit)])
  return rows || []
}

async function recordSend(db, key, user, status, error) {
  await db.query(
    `INSERT INTO campaign_sends (campaign_key, user_id, email, status, error, sent_at) VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE email = VALUES(email), status = VALUES(status), error = VALUES(error), sent_at = VALUES(sent_at)`,
    [key, user.id, user.email, status, error || null, status === 'sent' ? new Date() : null])
}

async function optOut(db, userId) {
  const [rows] = await db.query('SELECT email FROM users WHERE id = ? LIMIT 1', [Number(userId)])
  await db.query('INSERT IGNORE INTO email_optouts (user_id, email) VALUES (?, ?)', [Number(userId), rows && rows[0] ? rows[0].email : null])
}

/* ── Sending ───────────────────────────────────────────────────────────── */

/**
 * Send the campaign to the next `limit` people who haven't had it. Resolves when the run ends.
 * job (optional) is updated as it goes: { total, done, sent, failed, stopped, reason }.
 */
async function sendCampaign(db, key, { mailer, limit = MAX_PER_RUN, delayMs = SEND_DELAY_MS, env = process.env, job = {}, sleep } = {}) {
  const campaign = getCampaign(key)
  if (!campaign) throw new Error('Unknown campaign')
  const m = mailer || require('../utils/mailer')
  const wait = sleep || (ms => new Promise(r => setTimeout(r, ms)))
  const people = await nextRecipients(db, key, Math.max(1, Math.min(MAX_PER_RUN, Number(limit) || MAX_PER_RUN)))
  Object.assign(job, { total: people.length, done: 0, sent: 0, failed: 0, stopped: false, reason: null })
  let streak = 0
  for (const [i, u] of people.entries()) {
    if (job.cancel) { Object.assign(job, { stopped: true, reason: 'Stopped by admin' }); break }
    if (i > 0 && delayMs) await wait(delayMs)
    const msg = buildCampaignEmail(campaign, { userId: u.id, fullName: u.full_name, appUrl: m.siteUrl(), env })
    let status = 'failed', error = null
    try {
      const info = await m.sendMail({ to: u.email, subject: msg.subject, html: msg.html, text: msg.text, headers: msg.headers, replyTo: msg.replyTo })
      if (info && info.notConfigured) { Object.assign(job, { stopped: true, reason: 'Email is not set up on this server (SMTP settings missing)' }); break }
      status = 'sent'
    } catch (e) { error = String(e.message || e).slice(0, 250) }
    await recordSend(db, key, u, status, error)
    job.done++; status === 'sent' ? (job.sent++, streak = 0) : (job.failed++, streak++)
    if (streak >= STOP_AFTER_FAILURES) { Object.assign(job, { stopped: true, reason: `Stopped after ${streak} failures in a row (the mailbox's hourly limit may have been reached — try again later). Last error: ${error}` }); break }
  }
  job.finished = true
  return job
}

module.exports = {
  CAMPAIGNS, getCampaign, SEND_DELAY_MS, MAX_PER_RUN, STOP_AFTER_FAILURES,
  unsubToken, verifyUnsubToken, unsubUrl, buildCampaignEmail,
  audienceCounts, nextRecipients, recordSend, optOut, sendCampaign,
}
