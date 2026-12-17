'use strict'
/**
 * Duty payment tracker (2026-12-17) — ZIMRA Public Notice 72 of 2026 (PAA: pay within 7 days, 3 encouraged).
 *  - rules: calendar days from the assessment date (weekends count), Zimbabwe time, every state, paid late
 *  - API: company-scoped (other company's rows invisible / not editable), validation, BOE must be own, soft delete
 *  - reminders: opt-in only, each stage once, owners + creator only, quiet hours, nothing without SMTP
 * Run: node tests/platform/dutyTracker.test.js   (from server/)
 */
const H = require('../security/_harness')
const express = require('express')
const R = require('../../duty/dutyRules')
const { createDutyTrackerRouter } = require('../../duty/routes')
const { runReminders, buildReminderEmail } = require('../../duty/reminders')
const { check, section } = H

// ── In-memory duty tables ────────────────────────────────────────────────
function makeDb() {
  const rows = [], prefs = new Map(), sent = new Map()
  const boes = [{ id: 11, company_id: 5, importer: 'Acme', total_payable: 1234.5, created_at: new Date() }, { id: 12, company_id: 6, importer: 'Other', total_payable: 1, created_at: new Date() }]
  const users = [
    { id: 1, company_id: 5, full_name: 'Owner Five', email: 'owner5@example.com', role: 'company_owner', status: 'active' },
    { id: 2, company_id: 5, full_name: 'Agent Five', email: 'agent5@example.com', role: 'clearing_agent', status: 'active' },
    { id: 3, company_id: 5, full_name: 'Clerk Five', email: 'clerk5@example.com', role: 'clerk', status: 'active' },
    { id: 4, company_id: 6, full_name: 'Owner Six', email: 'owner6@example.com', role: 'company_owner', status: 'active' },
  ]
  const pick = r => ({ id: r.id, boe_id: r.boe_id ?? null, client_name: r.client_name ?? null, declaration_ref: r.declaration_ref ?? null, assessment_ref: r.assessment_ref ?? null,
    station: r.station ?? null, assessment_date: r.assessment_date, amount: r.amount ?? null, currency: r.currency || 'ZWG', paid_on: r.paid_on ?? null,
    payment_ref: r.payment_ref ?? null, station_informed_on: r.station_informed_on ?? null, notes: r.notes ?? null, created_at: new Date() })
  return {
    rows, prefs, sent, users,
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim()
      if (/^INSERT INTO duty_assessments/.test(s)) {
        const cols = s.match(/\(company_id, created_by, ([^)]*)\)/)[1].split(', ')
        const r = { id: rows.length + 1, company_id: p[0], created_by: p[1], deleted_at: null }
        cols.forEach((c, i) => { r[c] = p[i + 2] })
        rows.push(r); return [{ insertId: r.id }]
      }
      if (/^SELECT id, boe_id/.test(s) && /AND id = \?/.test(s)) return [rows.filter(r => r.company_id === p[0] && r.id === p[1] && !r.deleted_at).map(pick)]
      if (/^SELECT id, boe_id/.test(s)) {
        let out = rows.filter(r => r.company_id === p[0] && !r.deleted_at)
        if (/paid_on IS NOT NULL/.test(s)) out = out.filter(r => r.paid_on); else if (/paid_on IS NULL/.test(s)) out = out.filter(r => !r.paid_on)
        return [out.map(pick)]
      }
      if (/^UPDATE duty_assessments SET deleted_at/.test(s)) { const r = rows.find(x => x.company_id === p[0] && x.id === p[1] && !x.deleted_at); if (r) r.deleted_at = new Date(); return [{ affectedRows: r ? 1 : 0 }] }
      if (/^UPDATE duty_assessments SET paid_on = \?, payment_ref/.test(s)) { const r = rows.find(x => x.company_id === p[2] && x.id === p[3]); r.paid_on = p[0]; r.payment_ref = p[1]; return [{ affectedRows: 1 }] }
      if (/^UPDATE duty_assessments SET paid_on = NULL/.test(s)) { const r = rows.find(x => x.company_id === p[0] && x.id === p[1]); r.paid_on = null; r.payment_ref = null; return [{ affectedRows: 1 }] }
      if (/^UPDATE duty_assessments SET/.test(s)) {
        const cols = s.match(/SET (.*) WHERE/)[1].split(', ').map(x => x.split(' = ')[0])
        const r = rows.find(x => x.company_id === p[cols.length] && x.id === p[cols.length + 1]); cols.forEach((c, i) => { r[c] = p[i] }); return [{ affectedRows: 1 }]
      }
      if (/^SELECT id FROM boes/.test(s)) return [boes.filter(b => b.company_id === p[0] && b.id === p[1])]
      if (/^SELECT b\.id, b\.importer/.test(s)) return [boes.filter(b => b.company_id === p[0]).map(b => ({ ...b, tracked_id: (rows.find(r => r.boe_id === b.id && !r.deleted_at) || {}).id || null }))]
      if (/^SELECT email_reminders FROM duty_tracker_prefs/.test(s)) return [prefs.has(p[0]) ? [{ email_reminders: prefs.get(p[0]) }] : []]
      if (/^INSERT INTO duty_tracker_prefs/.test(s)) { prefs.set(p[0], p[1]); return [{}] }
      if (/^SELECT d\.id, d\.company_id/.test(s)) {
        return [rows.filter(r => !r.deleted_at && !r.paid_on && prefs.get(r.company_id) === 1 && r.assessment_date >= p[0] && r.assessment_date <= p[1])
          .map(r => ({ ...pick(r), company_id: r.company_id, created_by: r.created_by, company_name: `Company ${r.company_id}` }))]
      }
      if (/^SELECT assessment_id, stage FROM duty_assessment_reminders/.test(s)) return [[...sent.values()].filter(x => p.includes(x.assessment_id))]
      if (/^INSERT IGNORE INTO duty_assessment_reminders/.test(s)) { const k = `${p[0]}|${p[1]}`; if (!sent.has(k)) sent.set(k, { assessment_id: p[0], stage: p[1], recipients: p[2] }); return [{}] }
      if (/^SELECT id, full_name, email, role FROM users/.test(s)) return [users.filter(u => u.company_id === p[0])]
      return [[]]
    },
  }
}

;(async () => {
  section('Rules (Public Notice 72 of 2026)')
  const A = '2026-12-14'   // a Monday
  const st = (today, extra = {}) => R.assess({ assessment_date: A, ...extra }, today)
  check(st('2026-12-14').state === 'on_track' && st('2026-12-14').due_date === '2026-12-21' && st('2026-12-14').target_date === '2026-12-17', 'assessed Mon 14 Dec → 3-day target Thu 17, last day Mon 21 (calendar days)')
  check(st('2026-12-17').state === 'on_track' && /today/.test(st('2026-12-17').label), 'day 3: "pay today to meet the 3-day target"')
  check(st('2026-12-18').state === 'due_soon' && st('2026-12-18').days_left === 3, 'day 4: due soon, 3 days left')
  check(st('2026-12-20').state === 'due_soon' && st('2026-12-20').days_left === 1, 'Sunday still counts (weekends included)')
  check(st('2026-12-21').state === 'due_today', 'day 7: last day')
  check(st('2026-12-22').state === 'overdue' && st('2026-12-22').days_left === -1 && /suspension/.test(st('2026-12-22').label), 'day 8: overdue, suspension risk')
  check(/station informed/.test(st('2026-12-23', { station_informed_on: '2026-12-20' }).label), 'overdue but station informed → noted')
  check(st('2026-12-30', { paid_on: '2026-12-19' }).state === 'paid' && st('2026-12-30', { paid_on: '2026-12-23' }).state === 'paid_late', 'paid on time vs paid late')
  check(['2026-12-17', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map(d => R.reminderStage({ assessment_date: A }, d)).join() === 'target,day5,due_tomorrow,due_today,overdue', 'reminder stages: day 3, 5, 6, 7, 8')
  check(R.reminderStage({ assessment_date: A }, '2026-12-23') === null && R.reminderStage({ assessment_date: A, paid_on: '2026-12-15' }, '2026-12-17') === null, 'no reminders after day 8 or once paid')
  check(R.todayHarare(new Date('2026-12-16T22:30:00Z')) === '2026-12-17', 'dates in Zimbabwe time (22:30 UTC = next day in Harare)')
  check(R.isDate('2026-02-28') && !R.isDate('2026-02-30') && !R.isDate('17/12/2026'), 'date validation')
  check(/Public Notice 72 of 2026/.test(R.SOURCE.title) && R.SOURCE.issued === '2026-12-14' && /40\(1\)\(c\)/.test(R.SOURCE.law), 'source and effective date recorded')

  section('API')
  const db = makeDb()
  const app = express(); app.use(express.json())
  app.use('/api/duty-tracker', createDutyTrackerRouter({ db, verify: H.verify, now: () => new Date('2026-12-18T08:00:00Z') }))
  const srv = await H.listen(app)
  const five = { id: 2, role: 'clearing_agent', company_id: 5 }, six = { id: 4, role: 'company_owner', company_id: 6 }, none = { id: 9, role: 'clearing_agent', company_id: null }
  const req = (m, p, u, body) => fetch(srv.base + '/api/duty-tracker' + p, { method: m, headers: { 'Content-Type': 'application/json', ...H.auth(u) }, body: body ? JSON.stringify(body) : undefined })
  try {
    check((await req('GET', '/')).status === 401, 'signed out → 401')
    check((await req('GET', '/', none)).status === 403, 'no company → 403')
    check((await req('POST', '/', five, { client_name: 'Acme' })).status === 400, 'assessment date required')
    check((await req('POST', '/', five, { assessment_date: '2026-12-25' })).status === 400, 'future assessment date rejected')
    check((await req('POST', '/', five, { assessment_date: '2026-12-14', amount: -5 })).status === 400, 'negative amount rejected')
    check((await req('POST', '/', five, { assessment_date: '2026-12-14', currency: 'EUR' })).status === 400, 'only ZWG / USD')
    check((await req('POST', '/', five, { assessment_date: '2026-12-14', boe_id: 12 })).status === 404, "another company's BOE can't be linked")
    const c1 = await req('POST', '/', five, { assessment_date: '2026-12-14', client_name: 'Acme <Ltd>', amount: '182450.5', boe_id: 11, declaration_ref: 'C 1234' })
    const i1 = (await c1.json()).item
    check(c1.status === 201 && i1.state === 'due_soon' && i1.due_date === '2026-12-21' && i1.amount === 182450.5, 'created: today 18 Dec → due soon, last day 21 Dec')
    await req('POST', '/', five, { assessment_date: '2026-12-10', client_name: 'Late Co', amount: 1000 })
    await req('POST', '/', five, { assessment_date: '2026-12-17', client_name: 'Fresh Co', amount: 500, currency: 'USD' })
    await req('POST', '/', six, { assessment_date: '2026-12-10', client_name: 'Six Co' })
    const l = await (await req('GET', '/', five)).json()
    check(l.items.length === 3 && !l.items.some(i => i.client_name === 'Six Co'), "list shows only this company's assessments")
    check(l.items.map(i => i.state).join() === 'overdue,due_soon,on_track', 'most urgent first (overdue, due soon, on track)')
    check(l.summary.open === 3 && l.summary.overdue === 1 && l.summary.open_amounts.ZWG === 183450.5 && l.summary.open_amounts.USD === 500, 'summary counts and open amounts per currency')
    check(l.rule.limit_days === 7 && l.rule.target_days === 3 && l.prefs.email_reminders === false, 'rule + reminders off by default')
    check((await req('PUT', '/' + i1.id, six, { client_name: 'hijack' })).status === 404 && (await req('POST', `/${i1.id}/paid`, six, {})).status === 404 && (await req('DELETE', '/' + i1.id, six)).status === 404, "other company can't edit, pay or delete")
    check((await req('PUT', '/abc', five, {})).status === 404, 'non-numeric id → 404')
    const e = await (await req('PUT', '/' + i1.id, five, { station_informed_on: '2026-12-18', notes: 'Client waiting for funds' })).json()
    check(e.item.station_informed_on === '2026-12-18' && e.item.assessment_date === '2026-12-14', 'edit keeps the assessment date')
    check((await req('POST', `/${i1.id}/paid`, five, { paid_on: '2026-12-13' })).status === 400, 'payment before assessment rejected')
    const pd = await (await req('POST', `/${i1.id}/paid`, five, { payment_ref: 'RCPT-77' })).json()
    check(pd.item.state === 'paid' && pd.item.paid_on === '2026-12-18' && pd.item.payment_ref === 'RCPT-77', 'mark paid (defaults to today)')
    check((await (await req('GET', '/?show=paid', five)).json()).items.length === 1, 'paid filter')
    check((await (await req('POST', `/${i1.id}/unpaid`, five)).json()).item.state === 'due_soon', 'undo paid')
    const b = await (await req('GET', '/boes', five)).json()
    check(b.boes.length === 1 && b.boes[0].id === 11 && b.boes[0].tracked_id === i1.id, "BOE list: own BOEs only, shows it's already tracked")
    check((await (await req('PUT', '/prefs', five, { email_reminders: true })).json()).prefs.email_reminders === true && db.prefs.get(5) === 1, 'turn email reminders on')
    check((await req('DELETE', '/' + i1.id, five)).status === 200 && (await (await req('GET', '/', five)).json()).items.length === 2, 'delete hides it')
    const sum = await (await req('GET', '/summary', five)).json()
    check(sum.summary.open === 2 && sum.next.length === 2, 'dashboard summary')
  } finally { await srv.close() }

  section('Reminder emails')
  {
    const db2 = makeDb()
    db2.rows.push(
      { id: 1, company_id: 5, created_by: 3, client_name: 'Acme & Co', amount: 100, currency: 'ZWG', assessment_date: '2026-12-14' },   // day 3 on 17 Dec
      { id: 2, company_id: 5, created_by: 2, client_name: 'Beta', amount: 50, currency: 'ZWG', assessment_date: '2026-12-10' },         // day 7
      { id: 3, company_id: 5, created_by: 2, client_name: 'Paid', assessment_date: '2026-12-14', paid_on: '2026-12-15' },
      { id: 4, company_id: 6, created_by: 4, client_name: 'Six', assessment_date: '2026-12-14' })                                        // company 6: reminders off
    const sentMail = []
    const mailer = { isConfigured: () => true, siteUrl: () => 'https://lunarae.example', sendMail: async m => { sentMail.push(m) } }
    const at = new Date('2026-12-17T07:00:00Z')   // 09:00 Harare
    let r = await runReminders({ db: db2, mailer, now: at })
    check(r.recipients === 0 && sentMail.length === 0, 'reminders off for every company → nothing sent')
    db2.prefs.set(5, 1)
    check((await runReminders({ db: db2, mailer, now: new Date('2026-12-17T03:00:00Z') })).skipped && sentMail.length === 0, 'quiet hours (05:00 Harare) → nothing sent')
    check((await runReminders({ db: db2, mailer: { ...mailer, isConfigured: () => false }, now: at })).skipped === 'email not configured', 'no SMTP → nothing sent')
    r = await runReminders({ db: db2, mailer, now: at })
    const to = sentMail.map(m => m.to).sort()
    check(to.join() === 'agent5@example.com,clerk5@example.com,owner5@example.com', 'owner + each creator, one email each; nobody from another company')
    const owner = sentMail.find(m => m.to === 'owner5@example.com')
    check(/Acme &amp; Co/.test(owner.html) && /Beta/.test(owner.html) && !/Paid/.test(owner.html.replace(/Paid on time/g, '')), 'owner digest lists both unpaid, escapes names, skips paid')
    check(/LAST DAY/.test(owner.html) && /due today or overdue/i.test(owner.subject) && /Public Notice 72 of 2026/.test(owner.text), 'urgent subject + rule cited')
    check(db2.sent.size === 2, 'stages recorded')
    const n = sentMail.length
    await runReminders({ db: db2, mailer, now: new Date('2026-12-17T12:00:00Z') })
    check(sentMail.length === n, 'same stage never sent twice')
    const failing = makeDb(); failing.rows.push({ id: 1, company_id: 5, created_by: 2, assessment_date: '2026-12-14' }); failing.prefs.set(5, 1)
    await runReminders({ db: failing, mailer: { ...mailer, sendMail: async () => { throw new Error('smtp down') } }, now: at, log: {} })
    check(failing.sent.size === 0, 'failed send is not recorded → retried next pass')
    const m = buildReminderEmail({ name: '<x>', companyName: 'C', items: [{ client_name: 'Z', stage: 'target', assessment_date: '2026-12-14', due_date: '2026-12-21', amount: 1, currency: 'ZWG' }], link: 'https://l/duties' })
    check(!/<x>/.test(m.html) && /Turn them off/.test(m.html), 'email escapes names and says how to turn reminders off')
  }

  process.exit(H.summary('Duty tracker') ? 1 : 0)
})().catch(e => { console.error(e); process.exit(1) })
