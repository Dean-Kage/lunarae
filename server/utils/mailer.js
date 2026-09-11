'use strict'

const nodemailer = require('nodemailer')

let _transport = null

function getTransport() {
  if (_transport) return _transport

  const host = process.env.SMTP_HOST
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASSWORD

  if (!host || !user || !pass) {
    console.warn('[MAIL] SMTP not configured — email delivery disabled. Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD in .env')
    return null
  }

  _transport = nodemailer.createTransport({
    host,
    port:   parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true', // true for port 465
    auth:   { user, pass },
  })

  return _transport
}

/**
 * Send a transactional email.
 * Falls back to console.log when SMTP is not configured (dev/staging).
 *
 * @param {object} opts
 * @param {string}   opts.to       Recipient email
 * @param {string}   opts.subject  Email subject
 * @param {string}   opts.html     HTML body
 * @param {string}  [opts.text]    Plain-text fallback
 */
async function sendMail({ to, subject, html, text }) {
  const transport = getTransport()
  const from = process.env.SMTP_FROM || '"Lunarae AI" <noreply@lunaraeai.inka.co.zw>'

  if (!transport) {
    // Dev fallback — log the email content so developers can read it
    console.log('\n━━━━━━ [MAIL DEV FALLBACK] ━━━━━━')
    console.log(`To:      ${to}`)
    console.log(`From:    ${from}`)
    console.log(`Subject: ${subject}`)
    console.log('Body:')
    console.log(text || html)
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n')
    return { messageId: 'dev-fallback', devMode: true }
  }

  const info = await transport.sendMail({ from, to, subject, html, text: text || '' })
  console.log(`[MAIL] sent → ${to} subject="${subject}" id=${info.messageId}`)
  return info
}

/**
 * Send a password reset code email.
 */
async function sendPasswordReset({ to, code, fullName, appUrl }) {
  const base = appUrl || process.env.APP_URL || 'https://lunaraeai.inka.co.zw'
  const name = fullName || 'there'

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;background:#f7f8fa;padding:32px">
      <div style="background:#fff;border-radius:12px;padding:32px;border:1px solid #e8eaed">
        <div style="text-align:center;margin-bottom:24px">
          <div style="display:inline-block;background:#4F46E5;border-radius:10px;padding:10px 18px">
            <span style="color:#fff;font-weight:700;font-size:16px;letter-spacing:0.5px">Lunarae AI</span>
          </div>
        </div>
        <h2 style="color:#0F172A;font-size:20px;margin:0 0 8px">Password Reset Request</h2>
        <p style="color:#64748B;font-size:14px;line-height:1.6;margin:0 0 24px">
          Hi ${name}, here is your one-time password reset code. It expires in 15 minutes.
        </p>
        <div style="background:#F7F8FA;border:2px dashed #4F46E5;border-radius:10px;padding:20px;text-align:center;margin:0 0 24px">
          <span style="font-size:32px;font-weight:700;letter-spacing:10px;color:#4F46E5;font-family:monospace">${code}</span>
        </div>
        <p style="color:#64748B;font-size:13px;line-height:1.6;margin:0 0 8px">
          Enter this code at <a href="${base}/forgot-password" style="color:#4F46E5">${base}/forgot-password</a> to reset your password.
        </p>
        <p style="color:#94A3B8;font-size:12px;margin:16px 0 0">
          If you did not request a password reset, you can safely ignore this email.
          Your password will not be changed.
        </p>
        <hr style="border:none;border-top:1px solid #E8EAED;margin:24px 0">
        <p style="color:#94A3B8;font-size:11px;text-align:center;margin:0">
          Lunarae Customs Intelligence Platform &middot; Zimbabwe
        </p>
      </div>
    </div>
  `

  const text = `
Lunarae AI — Password Reset

Hi ${name},

Your password reset code is: ${code}

This code expires in 15 minutes.

Enter it at: ${base}/forgot-password

If you did not request this, ignore this email.
  `.trim()

  return sendMail({ to, subject: 'Your Lunarae password reset code', html, text })
}

module.exports = { sendMail, sendPasswordReset }
