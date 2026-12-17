'use strict'
/**
 * Duty reminder emails (opt-in per company: duty_tracker_prefs.email_reminders, off by default).
 * For each unpaid assessment the stages are: day 3 (3-day target), day 5, day 6 (due tomorrow),
 * day 7 (last day), day 8 (overdue) — see dutyRules.reminderStage. Each stage is sent at most once
 * (duty_assessment_reminders), only between 07:00 and 20:00 Zimbabwe time, one digest email per person.
 * Recipients: the company's active owners and the person who added the assessment — never anyone outside the company.
 */
const R = require('./dutyRules')

const STAGE_TEXT = {
  target: 'Pay today to meet the 3-day target',
  day5: '2 days left to pay',
  due_tomorrow: 'Due tomorrow — last day is tomorrow',
  due_today: 'LAST DAY to pay — today',
  overdue: 'OVERDUE — past the 7-day limit',
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const money = (a, c) => (a == null ? '' : `${c || 'ZWG'} ${Number(a).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const fmtDate = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

function buildReminderEmail({ name, companyName, items, link }) {
  const urgent = items.some(i => i.stage === 'overdue' || i.stage === 'due_today')
  const subject = urgent
    ? `Duty due today or overdue — ${items.length} assessment${items.length === 1 ? '' : 's'}`
    : `Duty reminder — ${items.length} assessment${items.length === 1 ? '' : 's'} to pay`
  const rows = items.map(i => `<tr>
      <td style="padding:8px 10px;border-top:1px solid #E8EAED"><b>${esc(i.client_name || 'Assessment')}</b><br><span style="color:#64748B;font-size:12px">${esc([i.declaration_ref, i.assessment_ref].filter(Boolean).join(' · ') || `Assessed ${fmtDate(i.assessment_date)}`)}</span></td>
      <td style="padding:8px 10px;border-top:1px solid #E8EAED;white-space:nowrap">${esc(money(i.amount, i.currency))}</td>
      <td style="padding:8px 10px;border-top:1px solid #E8EAED;color:${i.stage === 'overdue' || i.stage === 'due_today' ? '#B91C1C' : '#B45309'};font-weight:700">${esc(STAGE_TEXT[i.stage])}<br><span style="color:#64748B;font-weight:400;font-size:12px">Last day: ${esc(fmtDate(i.due_date))}</span></td>
    </tr>`).join('')
  const html = `<!doctype html><html><body style="margin:0;background:#F7F8FA;font-family:Arial,Helvetica,sans-serif;color:#0F172A">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #E8EAED;border-radius:14px">
  <tr><td style="padding:22px 24px 6px"><div style="font-size:13px;color:#6A45F5;font-weight:700">Lunarae duty tracker</div>
  <h1 style="font-size:20px;margin:6px 0 4px">${esc(subject)}</h1>
  <p style="font-size:14px;color:#475569;margin:0">Hi ${esc(name || 'there')}, these ${esc(companyName || 'company')} assessments are still unpaid.</p></td></tr>
  <tr><td style="padding:12px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13.5px">${rows}</table></td></tr>
  <tr><td style="padding:4px 24px 18px"><a href="${esc(link)}" style="display:inline-block;background:#6A45F5;color:#fff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:10px;font-size:14px">Open the duty tracker</a></td></tr>
  <tr><td style="padding:0 24px 20px;font-size:12px;color:#64748B;line-height:1.5">ZIMRA Public Notice 72 of 2026: duty must be paid on the day of assessment or within 7 days (weekends and holidays included); paying within 3 days is encouraged. Unpaid assessments after 7 days can lead to automatic suspension of the clearing agent's profile. Lunarae counts 7 calendar days from the assessment date.<br><br>You get this because email reminders are on for your company. Turn them off in Lunarae → Duty tracker.</td></tr>
  </table></td></tr></table></body></html>`
  const text = [`${subject}`, '', ...items.map(i => `- ${i.client_name || 'Assessment'} ${money(i.amount, i.currency)}: ${STAGE_TEXT[i.stage]} (last day ${i.due_date})`), '', `Open: ${link}`,
    '', 'ZIMRA Public Notice 72 of 2026: pay within 7 days of assessment (3 days encouraged). Turn reminders off in Lunarae → Duty tracker.'].join('\n')
  return { subject, html, text }
}

/** One pass: find stages due today, email each recipient once, record what was sent. */
async function runReminders({ db, mailer, now = new Date(), log = console }) {
  const out = { sent: 0, recipients: 0, skipped: null }
  const hour = R.hourHarare(now)
  if (hour < 7 || hour >= 20) { out.skipped = 'outside 07:00–20:00 Zimbabwe time'; return out }
  if (!mailer.isConfigured()) { out.skipped = 'email not configured'; return out }
  const today = R.todayHarare(now)
  const from = R.addDays(today, -(R.LIMIT_DAYS + 1))
  const [rows] = await db.query(
    `SELECT d.id, d.company_id, d.created_by, d.client_name, d.declaration_ref, d.assessment_ref, d.amount, d.currency,
            DATE_FORMAT(d.assessment_date, '%Y-%m-%d') AS assessment_date, c.company_name
     FROM duty_assessments d
     JOIN duty_tracker_prefs p ON p.company_id = d.company_id AND p.email_reminders = 1
     LEFT JOIN companies c ON c.id = d.company_id
     WHERE d.deleted_at IS NULL AND d.paid_on IS NULL AND d.assessment_date >= ? AND d.assessment_date <= ?`, [from, today])
  const due = []
  for (const r of rows || []) {
    const stage = R.reminderStage(r, today)
    if (stage) due.push({ ...r, stage, due_date: R.addDays(r.assessment_date, R.LIMIT_DAYS) })
  }
  if (!due.length) return out
  const [sentRows] = await db.query(`SELECT assessment_id, stage FROM duty_assessment_reminders WHERE assessment_id IN (${due.map(() => '?').join(',')})`, due.map(d => d.id))
  const already = new Set((sentRows || []).map(s => `${s.assessment_id}|${s.stage}`))
  const todo = due.filter(d => !already.has(`${d.id}|${d.stage}`))
  if (!todo.length) return out

  const byCompany = new Map()
  for (const d of todo) { if (!byCompany.has(d.company_id)) byCompany.set(d.company_id, []); byCompany.get(d.company_id).push(d) }
  const link = `${mailer.siteUrl()}/duties`
  for (const [companyId, items] of byCompany) {
    const [users] = await db.query(
      `SELECT id, full_name, email, role FROM users WHERE company_id = ? AND (status IS NULL OR status = 'active') AND email LIKE '%@%'`, [companyId])
    const owners = (users || []).filter(u => u.role === 'company_owner')
    const perUser = new Map()
    for (const it of items) {
      const to = [...owners, ...(users || []).filter(u => u.id === it.created_by)]
      for (const u of to) { if (!perUser.has(u.id)) perUser.set(u.id, { u, items: [] }); if (!perUser.get(u.id).items.includes(it)) perUser.get(u.id).items.push(it) }
    }
    const delivered = new Map()
    for (const { u, items: list } of perUser.values()) {
      const mail = buildReminderEmail({ name: u.full_name, companyName: list[0].company_name, items: list, link })
      try {
        await mailer.sendMail({ to: u.email, ...mail })
        out.recipients++
        for (const it of list) delivered.set(it.id, (delivered.get(it.id) || 0) + 1)
      } catch (e) { log.warn && log.warn('[duty-reminders] send failed for a user:', e.message) }
    }
    for (const it of items) {
      if (!delivered.get(it.id) && perUser.size) continue          // nothing delivered → try again next pass
      await db.query('INSERT IGNORE INTO duty_assessment_reminders (assessment_id, stage, recipients) VALUES (?, ?, ?)', [it.id, it.stage, delivered.get(it.id) || 0])
      out.sent++
    }
  }
  return out
}

function startDutyReminders({ db, mailer, intervalMs = 30 * 60 * 1000 }) {
  const tick = () => runReminders({ db, mailer }).then(r => { if (r.recipients) console.info('[duty-reminders]', r) })
    .catch(e => { if (!(e && (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146))) console.warn('[duty-reminders]', e.message) })
  const t = setInterval(tick, intervalMs); t.unref && t.unref()
  setTimeout(tick, 60 * 1000).unref?.()
  return () => clearInterval(t)
}

module.exports = { buildReminderEmail, runReminders, startDutyReminders, STAGE_TEXT }
