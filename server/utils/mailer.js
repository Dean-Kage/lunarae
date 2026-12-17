'use strict'
/**
 * Transactional email (password reset codes, team invitations).
 *
 * Configuration (server/.env on the host; never committed):
 *   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, SMTP_FROM (optional)
 *   e.g. a cPanel mailbox: SMTP_HOST=mail.lumora.co.zw, SMTP_PORT=465, SMTP_SECURE=true,
 *        SMTP_USER=ai@lumora.co.zw, SMTP_FROM="Lunarae AI" <ai@lumora.co.zw>
 *
 * When SMTP is not configured nothing is sent. In development the message is printed to the
 * console so it can be read; in production only a warning is logged (never the body, which can
 * contain reset codes or invitation links). The password is never logged.
 */

const nodemailer = require('nodemailer')

let _transport = null

function isConfigured(env = process.env) {
  return !!(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD)
}

function getTransport() {
  if (_transport) return _transport
  if (!isConfigured()) {
    console.warn('[MAIL] SMTP not configured — email delivery disabled. Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD in .env')
    return null
  }
  const port = parseInt(process.env.SMTP_PORT || '587', 10)
  _transport = nodemailer.createTransport({
    host:   process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,  // 465 = implicit TLS
    auth:   { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    // Never let a slow mail server hold up an API request for long.
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  })
  return _transport
}

function fromAddress() {
  if (process.env.SMTP_FROM) return process.env.SMTP_FROM
  // Most hosts (cPanel included) only accept mail "from" the authenticated mailbox.
  if (process.env.SMTP_USER) return `"Lunarae AI" <${process.env.SMTP_USER}>`
  return '"Lunarae AI" <noreply@lumora.co.zw>'
}

function siteUrl() {
  const fallback = String(process.env.NODE_ENV || 'production').toLowerCase() === 'production'
    ? 'https://ai.lumora.co.zw' : 'http://localhost:3000'
  return (process.env.SITE_URL || process.env.APP_URL || fallback).replace(/\/+$/, '')
}

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/**
 * Send a transactional email.
 * @returns {Promise<object>} nodemailer info, or { devMode: true, notConfigured: true } when SMTP is off
 */
async function sendMail({ to, subject, html, text, replyTo, headers }) {
  const transport = getTransport()
  const from = fromAddress()

  if (!transport) {
    if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
      console.warn(`[MAIL] not sent (SMTP not configured): to=${to} subject="${subject}"`)
    } else {
      // Dev fallback: print the message so developers can read it
      console.log('\n━━━━━━ [MAIL DEV FALLBACK] ━━━━━━')
      console.log(`To:      ${to}`)
      console.log(`From:    ${from}`)
      console.log(`Subject: ${subject}`)
      console.log('Body:')
      console.log(text || html)
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n')
    }
    return { messageId: 'dev-fallback', devMode: true, notConfigured: true }
  }

  const info = await transport.sendMail({ from, to, subject, html, text: text || '', ...(replyTo ? { replyTo } : {}), ...(headers ? { headers } : {}) })
  console.log(`[MAIL] sent → ${to} subject="${subject}" id=${info.messageId}`)
  return info
}

/** Check the SMTP login without sending anything (used by scripts/test-email.js). */
async function verifyConnection() {
  const t = getTransport()
  if (!t) return { ok: false, reason: 'SMTP not configured (SMTP_HOST, SMTP_USER, SMTP_PASSWORD)' }
  await t.verify()
  return { ok: true }
}

/* ── Shared layout ─────────────────────────────────────────── */
function layout(inner) {
  return `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;background:#f7f8fa;padding:32px">
      <div style="background:#fff;border-radius:12px;padding:32px;border:1px solid #e8eaed">
        <div style="text-align:center;margin-bottom:24px">
          <div style="display:inline-block;background:#4F46E5;border-radius:10px;padding:10px 18px">
            <span style="color:#fff;font-weight:700;font-size:16px;letter-spacing:0.5px">Lunarae AI</span>
          </div>
        </div>
        ${inner}
        <hr style="border:none;border-top:1px solid #E8EAED;margin:24px 0">
        <p style="color:#94A3B8;font-size:11px;text-align:center;margin:0">
          Lunarae Customs Intelligence Platform &middot; Zimbabwe
        </p>
      </div>
    </div>`
}

/**
 * Send a password reset code email.
 */
async function sendPasswordReset({ to, code, fullName, appUrl }) {
  const base = (appUrl || siteUrl()).replace(/\/+$/, '')
  const name = esc(fullName || 'there')

  const html = layout(`
        <h2 style="color:#0F172A;font-size:20px;margin:0 0 8px">Password Reset Request</h2>
        <p style="color:#64748B;font-size:14px;line-height:1.6;margin:0 0 24px">
          Hi ${name}, here is your one-time password reset code. It expires in 15 minutes.
        </p>
        <div style="background:#F7F8FA;border:2px dashed #4F46E5;border-radius:10px;padding:20px;text-align:center;margin:0 0 24px">
          <span style="font-size:32px;font-weight:700;letter-spacing:10px;color:#4F46E5;font-family:monospace">${esc(code)}</span>
        </div>
        <p style="color:#64748B;font-size:13px;line-height:1.6;margin:0 0 8px">
          Enter this code at <a href="${esc(base)}/forgot-password" style="color:#4F46E5">${esc(base)}/forgot-password</a> to reset your password.
        </p>
        <p style="color:#94A3B8;font-size:12px;margin:16px 0 0">
          If you did not request a password reset, you can safely ignore this email.
          Your password will not be changed.
        </p>`)

  const text = `
Lunarae AI — Password Reset

Hi ${fullName || 'there'},

Your password reset code is: ${code}

This code expires in 15 minutes.

Enter it at: ${base}/forgot-password

If you did not request this, ignore this email.
  `.trim()

  return sendMail({ to, subject: 'Your Lunarae password reset code', html, text })
}

const ROLE_NAMES = { clearing_agent: 'Clearing Agent', clerk: 'Clerk', company_owner: 'Company Owner' }

/**
 * Send a team invitation. Every value supplied by users (company name, inviter name) is
 * HTML-escaped, so it can't inject markup or links into the email.
 */
async function sendInvite(args) {
  const { subject, html, text } = buildInvite(args)
  return sendMail({ to: args.to, subject, html, text })
}

function buildInvite({ companyName, inviterName, role, inviteUrl, expiresAt }) {
  const company = companyName || 'your team'
  const inviter = inviterName || 'A colleague'
  const roleName = ROLE_NAMES[role] || 'team member'
  const expires = expiresAt ? new Date(expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : 'in 7 days'

  const html = layout(`
        <h2 style="color:#0F172A;font-size:20px;margin:0 0 8px">You're invited to join ${esc(company)}</h2>
        <p style="color:#64748B;font-size:14px;line-height:1.6;margin:0 0 20px">
          ${esc(inviter)} has invited you to join <strong style="color:#0F172A">${esc(company)}</strong> on Lunarae AI
          as a <strong style="color:#0F172A">${esc(roleName)}</strong>. Lunarae helps clearing agents classify goods,
          check compliance and prepare Bills of Entry.
        </p>
        <div style="text-align:center;margin:0 0 20px">
          <a href="${esc(inviteUrl)}" style="display:inline-block;background:#4F46E5;color:#fff;text-decoration:none;font-weight:700;font-size:15px;border-radius:10px;padding:12px 26px">
            Accept invitation
          </a>
        </div>
        <p style="color:#64748B;font-size:12.5px;line-height:1.6;margin:0 0 8px">
          Or copy this link into your browser:<br>
          <a href="${esc(inviteUrl)}" style="color:#4F46E5;word-break:break-all">${esc(inviteUrl)}</a>
        </p>
        <p style="color:#94A3B8;font-size:12px;margin:16px 0 0">
          This invitation expires on ${esc(expires)}. If you weren't expecting it, you can ignore this email.
        </p>`)

  const text = `
You're invited to join ${company} on Lunarae AI

${inviter} has invited you to join ${company} as a ${roleName}.

Accept the invitation: ${inviteUrl}

This invitation expires on ${expires}. If you weren't expecting it, you can ignore this email.
  `.trim()

  // Subject is plain text (no HTML), but strip line breaks so a name can't add mail headers.
  const subject = `${inviter} invited you to join ${company} on Lunarae AI`.replace(/[\r\n]+/g, ' ')
  return { subject, html, text }
}

module.exports = { sendMail, sendPasswordReset, sendInvite, buildInvite, verifyConnection, isConfigured, siteUrl, _esc: esc }
