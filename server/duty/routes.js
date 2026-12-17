'use strict'
/**
 * Duty payment tracker API (migration 0018). Company members only; everything is scoped to req.user.company_id.
 *   GET    /api/duty-tracker?show=open|paid|all     assessments with today's status + summary + rule source
 *   GET    /api/duty-tracker/summary                counts for the dashboard card
 *   GET    /api/duty-tracker/boes                   recent BOEs of this company (to pre-fill a new entry)
 *   POST   /api/duty-tracker                        add an assessment
 *   PUT    /api/duty-tracker/:id                    edit
 *   POST   /api/duty-tracker/:id/paid               { paid_on, payment_ref }
 *   POST   /api/duty-tracker/:id/unpaid             undo "paid"
 *   DELETE /api/duty-tracker/:id                    remove (soft delete)
 *   PUT    /api/duty-tracker/prefs                  { email_reminders: true|false }
 */
const express = require('express')
const R = require('./dutyRules')

const FIELDS = {
  client_name: 255, declaration_ref: 60, assessment_ref: 60, station: 100, payment_ref: 80, notes: 500,
}
const CURRENCIES = ['ZWG', 'USD']
const httpError = (status, message) => Object.assign(new Error(message), { status })

function clean(body, { partial = false, today = R.todayHarare() } = {}) {
  const b = body || {}, out = {}
  for (const [k, max] of Object.entries(FIELDS)) {
    if (b[k] === undefined) continue
    const v = String(b[k] == null ? '' : b[k]).replace(/[\u0000-\u001F]/g, ' ').trim()
    if (v.length > max) throw httpError(400, `${k.replace('_', ' ')}: at most ${max} characters`)
    out[k] = v || null
  }
  for (const k of ['assessment_date', 'paid_on', 'station_informed_on']) {
    if (b[k] === undefined) continue
    if ((b[k] === null || b[k] === '') && k !== 'assessment_date') { out[k] = null; continue }
    if (!R.isDate(b[k])) throw httpError(400, `${k.replace(/_/g, ' ')}: use a date like 2026-12-17`)
    if (R.daysBetween(today, b[k]) > 0) throw httpError(400, `${k.replace(/_/g, ' ')} can't be in the future`)
    out[k] = b[k]
  }
  if (!partial && !out.assessment_date) throw httpError(400, 'Enter the assessment date')
  if (b.amount !== undefined) {
    if (b.amount === null || b.amount === '') out.amount = null
    else {
      const n = Number(b.amount)
      if (!Number.isFinite(n) || n < 0 || n > 1e12) throw httpError(400, 'Amount must be a positive number')
      out.amount = Math.round(n * 100) / 100
    }
  }
  if (b.currency !== undefined) {
    if (!CURRENCIES.includes(b.currency)) throw httpError(400, 'Currency must be ZWG or USD')
    out.currency = b.currency
  }
  if (b.boe_id !== undefined) out.boe_id = b.boe_id == null || b.boe_id === '' ? null : (Number.isInteger(Number(b.boe_id)) ? Number(b.boe_id) : (() => { throw httpError(400, 'Bad BOE') })())
  return out
}

const COLS = `id, boe_id, client_name, declaration_ref, assessment_ref, station,
  DATE_FORMAT(assessment_date, '%Y-%m-%d') AS assessment_date, amount, currency,
  DATE_FORMAT(paid_on, '%Y-%m-%d') AS paid_on, payment_ref,
  DATE_FORMAT(station_informed_on, '%Y-%m-%d') AS station_informed_on, notes, created_at`

function decorate(row, today) {
  return { ...row, amount: row.amount == null ? null : Number(row.amount), ...R.assess(row, today) }
}

function createDutyTrackerRouter({ db, verify, now = () => new Date() }) {
  const router = express.Router()
  const company = (req, res, next) => (req.user && req.user.company_id != null ? next()
    : res.status(403).json({ error: 'Your account is not linked to a company' }))
  router.use(verify, company)

  const fail = (res, e, where) => {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146)) {
      return res.status(503).json({ error: 'The duty tracker is not installed on this server yet (database update 0018 needed).', code: 'NOT_INSTALLED' })
    }
    const status = (e && e.status) || 500
    if (status >= 500) console.error(`[duty-tracker/${where}]`, e && e.message)
    return res.status(status).json({ error: status >= 500 ? 'Internal error' : e.message })
  }

  async function list(companyId, show = 'open') {
    const where = show === 'paid' ? 'AND paid_on IS NOT NULL' : show === 'all' ? '' : 'AND paid_on IS NULL'
    const [rows] = await db.query(
      `SELECT ${COLS} FROM duty_assessments WHERE company_id = ? AND deleted_at IS NULL ${where}
       ORDER BY assessment_date DESC, id DESC LIMIT 500`, [companyId])
    const today = R.todayHarare(now())
    return { today, items: (rows || []).map(r => decorate(r, today)).sort((a, b) => R.ORDER[a.state] - R.ORDER[b.state] || (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0)) }
  }

  async function one(companyId, id) {
    const [rows] = await db.query(`SELECT ${COLS} FROM duty_assessments WHERE company_id = ? AND id = ? AND deleted_at IS NULL LIMIT 1`, [companyId, id])
    return rows && rows[0] ? decorate(rows[0], R.todayHarare(now())) : null
  }

  async function boeBelongs(companyId, boeId) {
    if (boeId == null) return true
    const [rows] = await db.query('SELECT id FROM boes WHERE company_id = ? AND id = ? LIMIT 1', [companyId, boeId])
    return !!(rows && rows[0])
  }

  // Plain :id params (Express 4 and 5 safe); anything not a positive whole number is a 404
  router.param('id', (req, res, next, id) => (/^\d{1,10}$/.test(id) ? next() : res.status(404).json({ error: 'Not found' })))

  router.get('/', async (req, res) => {
    try {
      const show = ['open', 'paid', 'all'].includes(req.query.show) ? req.query.show : 'open'
      const { today, items } = await list(req.user.company_id, show)
      const open = show === 'open' ? items : (await list(req.user.company_id, 'open')).items
      const [p] = await db.query('SELECT email_reminders FROM duty_tracker_prefs WHERE company_id = ?', [req.user.company_id])
      return res.json({ today, items, summary: R.summarise(open), prefs: { email_reminders: !!(p && p[0] && p[0].email_reminders) },
        rule: { ...R.SOURCE, limit_days: R.LIMIT_DAYS, target_days: R.TARGET_DAYS, timezone: R.TZ } })
    } catch (e) { return fail(res, e, 'list') }
  })

  router.get('/summary', async (req, res) => {
    try {
      const { today, items } = await list(req.user.company_id, 'open')
      return res.json({ today, summary: R.summarise(items), next: items.slice(0, 3) })
    } catch (e) { return fail(res, e, 'summary') }
  })

  router.get('/boes', async (req, res) => {
    try {
      const [rows] = await db.query(
        `SELECT b.id, b.importer, b.total_payable, b.created_at,
                (SELECT d.id FROM duty_assessments d WHERE d.company_id = b.company_id AND d.boe_id = b.id AND d.deleted_at IS NULL LIMIT 1) AS tracked_id
         FROM boes b WHERE b.company_id = ? ORDER BY b.created_at DESC LIMIT 30`, [req.user.company_id])
      return res.json({ boes: (rows || []).map(r => ({ ...r, total_payable: r.total_payable == null ? null : Number(r.total_payable) })) })
    } catch (e) { return fail(res, e, 'boes') }
  })

  router.put('/prefs', async (req, res) => {
    try {
      const on = req.body && req.body.email_reminders === true
      await db.query(`INSERT INTO duty_tracker_prefs (company_id, email_reminders, updated_by) VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE email_reminders = VALUES(email_reminders), updated_by = VALUES(updated_by)`, [req.user.company_id, on ? 1 : 0, req.user.id])
      return res.json({ prefs: { email_reminders: on } })
    } catch (e) { return fail(res, e, 'prefs') }
  })

  router.post('/', async (req, res) => {
    try {
      const v = clean(req.body, { today: R.todayHarare(now()) })
      if (!(await boeBelongs(req.user.company_id, v.boe_id))) return res.status(404).json({ error: 'BOE not found' })
      const cols = Object.keys(v)
      const [r] = await db.query(
        `INSERT INTO duty_assessments (company_id, created_by, ${cols.join(', ')}) VALUES (?, ?, ${cols.map(() => '?').join(', ')})`,
        [req.user.company_id, req.user.id, ...cols.map(k => v[k])])
      return res.status(201).json({ item: await one(req.user.company_id, r.insertId) })
    } catch (e) { return fail(res, e, 'create') }
  })

  router.put('/:id', async (req, res) => {
    try {
      const id = Number(req.params.id)
      if (!(await one(req.user.company_id, id))) return res.status(404).json({ error: 'Not found' })
      const v = clean(req.body, { partial: true, today: R.todayHarare(now()) })
      if (v.assessment_date === undefined) delete v.assessment_date
      if (!(await boeBelongs(req.user.company_id, v.boe_id))) return res.status(404).json({ error: 'BOE not found' })
      const cols = Object.keys(v)
      if (cols.length) await db.query(`UPDATE duty_assessments SET ${cols.map(k => `${k} = ?`).join(', ')} WHERE company_id = ? AND id = ?`, [...cols.map(k => v[k]), req.user.company_id, id])
      return res.json({ item: await one(req.user.company_id, id) })
    } catch (e) { return fail(res, e, 'update') }
  })

  router.post('/:id/paid', async (req, res) => {
    try {
      const id = Number(req.params.id)
      const cur = await one(req.user.company_id, id)
      if (!cur) return res.status(404).json({ error: 'Not found' })
      const v = clean({ paid_on: (req.body && req.body.paid_on) || R.todayHarare(now()), payment_ref: req.body && req.body.payment_ref }, { partial: true, today: R.todayHarare(now()) })
      if (R.daysBetween(cur.assessment_date, v.paid_on) < 0) return res.status(400).json({ error: 'Payment date is before the assessment date' })
      await db.query('UPDATE duty_assessments SET paid_on = ?, payment_ref = ? WHERE company_id = ? AND id = ?', [v.paid_on, v.payment_ref ?? null, req.user.company_id, id])
      return res.json({ item: await one(req.user.company_id, id) })
    } catch (e) { return fail(res, e, 'paid') }
  })

  router.post('/:id/unpaid', async (req, res) => {
    try {
      const id = Number(req.params.id)
      if (!(await one(req.user.company_id, id))) return res.status(404).json({ error: 'Not found' })
      await db.query('UPDATE duty_assessments SET paid_on = NULL, payment_ref = NULL WHERE company_id = ? AND id = ?', [req.user.company_id, id])
      return res.json({ item: await one(req.user.company_id, id) })
    } catch (e) { return fail(res, e, 'unpaid') }
  })

  router.delete('/:id', async (req, res) => {
    try {
      const [r] = await db.query('UPDATE duty_assessments SET deleted_at = NOW() WHERE company_id = ? AND id = ? AND deleted_at IS NULL', [req.user.company_id, Number(req.params.id)])
      if (!r || !r.affectedRows) return res.status(404).json({ error: 'Not found' })
      return res.json({ ok: true })
    } catch (e) { return fail(res, e, 'delete') }
  })

  return router
}

module.exports = { createDutyTrackerRouter, clean }
