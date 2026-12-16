'use strict'
/**
 * Check the email (SMTP) settings and optionally send a test message.
 *
 *   node server/scripts/test-email.js                 → checks the login only, sends nothing
 *   node server/scripts/test-email.js you@example.com → also sends a test email there
 *
 * Reads server/.env or ./.env like the server does. Never prints the password.
 */
const fs = require('fs'), path = require('path')
const ENV_PATH = [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')].find(p => fs.existsSync(p))
if (ENV_PATH) require('dotenv').config({ path: ENV_PATH })
const mailer = require('../utils/mailer')

;(async () => {
  const e = process.env
  console.log(`Settings file : ${ENV_PATH || '(none found)'}`)
  console.log(`SMTP_HOST     : ${e.SMTP_HOST || '(not set)'}`)
  console.log(`SMTP_PORT     : ${e.SMTP_PORT || '587 (default)'}   SMTP_SECURE: ${e.SMTP_SECURE || '(auto: true on 465)'}`)
  console.log(`SMTP_USER     : ${e.SMTP_USER || '(not set)'}`)
  console.log(`SMTP_PASSWORD : ${e.SMTP_PASSWORD ? 'set (not shown)' : '(not set)'}`)
  console.log(`SMTP_FROM     : ${e.SMTP_FROM || `(default: "Lunarae AI" <${e.SMTP_USER || 'noreply@lumora.co.zw'}>)`}`)
  console.log(`Invite links  : ${mailer.siteUrl()}/?invite=…`)
  if (!mailer.isConfigured()) { console.log('\n✗ Email is not configured: set SMTP_HOST, SMTP_USER and SMTP_PASSWORD.'); process.exitCode = 1; return }

  try {
    await mailer.verifyConnection()
    console.log('\n✓ Logged in to the mail server successfully.')
  } catch (err) {
    console.log(`\n✗ Could not log in to the mail server: ${err.code || ''} ${err.message}`)
    console.log('  Check the host, port (465 with SMTP_SECURE=true, or 587 with SMTP_SECURE=false), the mailbox address and its password.')
    process.exitCode = 1; return
  }

  const to = process.argv[2]
  if (!to) { console.log('Nothing sent. Add an email address to send a test message.'); return }
  try {
    const info = await mailer.sendMail({
      to, subject: 'Lunarae AI — test email',
      text: 'This is a test email from Lunarae AI. If you received it, email delivery is working.',
      html: '<p>This is a test email from <strong>Lunarae AI</strong>. If you received it, email delivery is working.</p>',
    })
    console.log(`✓ Test email sent to ${to} (id ${info.messageId}). Check the inbox and the spam folder.`)
  } catch (err) {
    console.log(`✗ Sending failed: ${err.code || ''} ${err.message}`); process.exitCode = 1
  }
})()
