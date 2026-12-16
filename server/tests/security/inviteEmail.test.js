'use strict'
/**
 * Team invitations by email (2026-11-25).
 *  - owner invite → email sent with the right link, company and inviter; HTML-escaped
 *  - SMTP not configured / mail server error → invite still created (201), link returned, status reported
 *  - resend: own company only, pending only
 *  - only owners can invite; the invite code is not written to the log
 *  - mailer: production never prints email bodies; sender defaults to the SMTP mailbox
 * Run: node tests/security/inviteEmail.test.js   (from server/)
 */
const H = require('./_harness')
const express = require('express')
const { fakeDb } = H

// Fake mailer installed before company routes load
const sent = []
let mode = 'ok'            // 'ok' | 'off' | 'error'
const realMailer = require(H.R('utils', 'mailer.js'))
const fakeMailer = {
  ...realMailer,
  isConfigured: () => mode !== 'off',
  async sendInvite(args) { if (mode === 'error') { const e = new Error('connect ETIMEDOUT'); e.code = 'ETIMEDOUT'; throw e } sent.push(args); return { messageId: 'm1' } },
}
const mid = require.resolve(H.R('utils', 'mailer.js'))
require.cache[mid] = { id: mid, filename: mid, loaded: true, exports: fakeMailer }

// Emulated invitations + companies
const invites = new Map(); let nextId = 1
fakeDb.hooks.push((s, p) => {
  if (/SELECT id FROM users WHERE email = \? AND company_id = \?/.test(s)) return [[], []]
  if (/UPDATE invitations SET status = "expired" WHERE company_id/.test(s)) return [{ affectedRows: 0 }, []]
  if (/INSERT INTO invitations/.test(s)) { const id = nextId++; invites.set(id, { id, company_id: p[0], email: p[1], role: p[2], invite_code: p[3], invited_by: p[4], expires_at: p[5], status: 'pending' }); return [{ insertId: id, affectedRows: 1 }, []] }
  if (/SELECT company_name FROM companies WHERE id = \?/.test(s)) return [[{ company_name: p[0] == 7 ? 'Harare <b>Clearing</b> & Co' : 'Other Co' }], []]
  if (/FROM invitations WHERE id = \? AND company_id = \?/.test(s)) { const i = invites.get(Number(p[0])); return [i && String(i.company_id) === String(p[1]) ? [{ ...i }] : [], []] }
  return undefined
})

const OWNER = { id: 11, role: 'company_owner', company_id: 7, full_name: 'Tendai Owner' }
const AGENT = { id: 12, role: 'clearing_agent', company_id: 7 }
const OTHER = { id: 21, role: 'company_owner', company_id: 8 }

;(async () => {
  process.env.SITE_URL = 'https://ai.lumora.co.zw'
  const app = express(); app.use(express.json()); app.use('/api/company', require(H.R('routes', 'company.js')))
  const srv = await H.listen(app)
  const post = (p, user, body) => fetch(srv.base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...H.auth(user) }, body: JSON.stringify(body || {}) })
  H.fakeDb.users.get = H.fakeDb.users.get.bind(H.fakeDb.users)
  H.token(OWNER); H.fakeDb.users.get(11).full_name = 'Tendai Owner'

  H.section('Invite is emailed')
  const logs = []; const ol = console.log; console.log = (...a) => { logs.push(a.join(' ')); }
  let r = await post('/api/company/invites', OWNER, { email: 'New.Agent@Example.com', role: 'clerk' })
  console.log = ol
  let j = await r.json()
  H.check(r.status === 201 && j.email_sent === true && j.email_status === 'sent', `owner invite → 201, email sent (got ${r.status} ${j.email_status})`)
  const m = sent[0] || {}
  H.check(m.to === 'new.agent@example.com' && m.role === 'clerk', 'email goes to the invitee (lower-cased) with the chosen role')
  H.check(m.inviteUrl === `https://ai.lumora.co.zw/?invite=${j.invite_code}` && j.invite_url === m.inviteUrl, 'link uses the public site address and the new invite code')
  H.check(m.companyName === 'Harare <b>Clearing</b> & Co' && m.inviterName === 'Tendai Owner', 'company name and inviter name are passed to the email')
  H.check(!logs.some(l => l.includes(j.invite_code)), 'the invite code is not written to the server log')

  H.section('Email failures never block the invite')
  mode = 'off'; r = await post('/api/company/invites', OWNER, { email: 'two@example.com' }); j = await r.json()
  H.check(r.status === 201 && j.email_sent === false && j.email_status === 'not_configured' && /\?invite=[0-9a-f]{32}$/.test(j.invite_url), 'SMTP not configured → invite created, link returned, status not_configured')
  mode = 'error'; const oe = console.error; console.error = () => {}
  r = await post('/api/company/invites', OWNER, { email: 'three@example.com' }); j = await r.json(); console.error = oe
  H.check(r.status === 201 && j.email_status === 'failed' && j.invite_url, 'mail server error → invite created, link returned, status failed')
  mode = 'ok'

  H.section('Resend')
  const pendingId = [...invites.values()].find(i => i.email === 'three@example.com').id
  sent.length = 0
  r = await post(`/api/company/invites/${pendingId}/resend`, OWNER); j = await r.json()
  H.check(r.status === 200 && j.email_sent && sent[0] && sent[0].to === 'three@example.com' && sent[0].inviteUrl.endsWith(invites.get(pendingId).invite_code), 'owner can resend a pending invite (same link)')
  H.token(OTHER)
  r = await post(`/api/company/invites/${pendingId}/resend`, OTHER)
  H.check(r.status === 404, `another company cannot resend it (got ${r.status})`)
  invites.get(pendingId).status = 'accepted'
  r = await post(`/api/company/invites/${pendingId}/resend`, OWNER)
  H.check(r.status === 409, `an accepted invite cannot be resent (got ${r.status})`)
  invites.get(pendingId).status = 'pending'; invites.get(pendingId).expires_at = new Date(Date.now() - 1000)
  r = await post(`/api/company/invites/${pendingId}/resend`, OWNER)
  H.check(r.status === 409, `an expired invite cannot be resent (got ${r.status})`)

  H.section('Only owners can invite')
  sent.length = 0
  r = await post('/api/company/invites', AGENT, { email: 'x@example.com' })
  H.check(r.status === 403 && sent.length === 0, `clearing agent → 403, nothing emailed (got ${r.status})`)
  r = await post('/api/company/invites', null, { email: 'x@example.com' })
  H.check(r.status === 401, `no login → 401 (got ${r.status})`)
  await srv.close()

  H.section('Mailer behaviour')
  const esc = realMailer._esc
  H.check(esc('<script>"x"&') === '&lt;script&gt;&quot;x&quot;&amp;', 'HTML escaping covers < > " &')
  // Real sendInvite with SMTP off, in production: nothing printed except a warning without the body
  for (const k of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']) delete process.env[k]
  const prevEnv = process.env.NODE_ENV; process.env.NODE_ENV = 'production'
  const out = []; const l2 = console.log, w2 = console.warn
  console.log = (...a) => out.push(a.join(' ')); console.warn = (...a) => out.push(a.join(' '))
  const res = await realMailer.sendInvite({ to: 'p@example.com', companyName: 'Evil <img src=x>', inviterName: 'I', role: 'clerk', inviteUrl: 'https://ai.lumora.co.zw/?invite=SECRETCODE123', expiresAt: new Date() })
  console.log = l2; console.warn = w2; process.env.NODE_ENV = prevEnv
  H.check(res.notConfigured === true, 'SMTP off → reported as not configured')
  H.check(!out.some(l => l.includes('SECRETCODE123')), 'production log never contains the email body or invite link')
  const mail = realMailer.buildInvite({ companyName: 'Evil <img src=x onerror=alert(1)> Ltd', inviterName: 'Bob\r\nBcc: victim@x.com', role: 'clerk',
    inviteUrl: 'https://ai.lumora.co.zw/?invite=abc"><script>', expiresAt: new Date('2026-12-02') })
  H.check(!/<img src=x/.test(mail.html) && /Evil &lt;img src=x onerror=alert\(1\)&gt; Ltd/.test(mail.html), 'company name is HTML-escaped in the real invitation email')
  H.check(!/"><script>/.test(mail.html) && /abc&quot;&gt;&lt;script&gt;/.test(mail.html), 'invite link is escaped inside the href')
  H.check(!/[\r\n]/.test(mail.subject), 'subject has no line breaks (no header injection)')
  H.check(/Clerk/.test(mail.html) && /2 December 2026/.test(mail.html), 'email names the role and the expiry date')
  // fromAddress is internal; verify the documented default sender in the source.
  const src = require('fs').readFileSync(H.R('utils', 'mailer.js'), 'utf8')
  H.check(/return `"Lunarae AI" <\$\{process\.env\.SMTP_USER\}>`/.test(src) && !/lunaraeai\.inka\.co\.zw/.test(src), 'default sender is the SMTP mailbox; old domain removed')

  process.exitCode = H.summary('Invitation email') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
