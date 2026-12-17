'use strict'
/**
 * Payment After Assessment (PAA) deadlines — ZIMRA Public Notice 72 of 2026 (issued 14/12/2026),
 * reminding of Public Notice 12 of 2026 and Section 40(1)(c) of the Customs and Excise Act [Chapter 23:02]:
 *   • duty must be paid on the date of assessment or within seven (7) days;
 *   • clients are encouraged to pay within three (3) days;
 *   • payment is due including weekends and holidays (so these are calendar days);
 *   • after 7 days unpaid, the clearing agent's profile may be automatically suspended,
 *     unless the station was told about the client's challenges.
 * How Lunarae counts (our reading — confirm with ZIMRA): day 0 = assessment date; the last day to pay is
 * assessment date + 7 calendar days; the 3-day target is assessment date + 3. Dates are in Zimbabwe time.
 */
const SOURCE = {
  title: 'ZIMRA Public Notice 72 of 2026 — Duty payments under the Payment After Assessment (PAA) system',
  issued: '2026-12-14',
  law: 'Section 40(1)(c), Customs and Excise Act [Chapter 23:02]; Public Notice 12 of 2026',
}
const LIMIT_DAYS = 7
const TARGET_DAYS = 3
const TZ = 'Africa/Harare'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
function isDate(s) {
  if (!DATE_RE.test(String(s || ''))) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}
/** Today's date in Zimbabwe as YYYY-MM-DD. */
function todayHarare(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
function hourHarare(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(now)) % 24
}
function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
}
function daysBetween(a, b) {
  return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000)
}

/**
 * Where an assessment stands today.
 * state: paid | paid_late | on_track | due_soon | due_today | overdue
 */
function assess(row, today = todayHarare()) {
  const a = row.assessment_date
  const due = addDays(a, LIMIT_DAYS), target = addDays(a, TARGET_DAYS)
  const day = daysBetween(a, today)
  const base = { due_date: due, target_date: target, day }
  if (row.paid_on) {
    const late = daysBetween(due, row.paid_on) > 0
    return { ...base, state: late ? 'paid_late' : 'paid', days_left: null,
      label: late ? `Paid ${daysBetween(due, row.paid_on)} day(s) after the 7-day limit` : 'Paid on time' }
  }
  const left = LIMIT_DAYS - day
  if (left < 0) return { ...base, state: 'overdue', days_left: left,
    label: `${-left} day${left === -1 ? '' : 's'} past the 7-day limit — profile suspension risk` + (row.station_informed_on ? ' (station informed)' : '') }
  if (left === 0) return { ...base, state: 'due_today', days_left: 0, label: 'Last day to pay — today' }
  if (day > TARGET_DAYS) return { ...base, state: 'due_soon', days_left: left, label: `${left} day${left === 1 ? '' : 's'} left to pay` }
  return { ...base, state: 'on_track', days_left: left,
    label: day === TARGET_DAYS ? 'Pay today to meet the 3-day target' : `Pay within ${TARGET_DAYS - day} day${TARGET_DAYS - day === 1 ? '' : 's'} for faster clearance` }
}

/** Reminder email stage due today for an unpaid assessment (or null). Each stage is sent once. */
function reminderStage(row, today = todayHarare()) {
  if (row.paid_on) return null
  const day = daysBetween(row.assessment_date, today)
  if (day === TARGET_DAYS) return 'target'
  if (day === 5) return 'day5'
  if (day === 6) return 'due_tomorrow'
  if (day === LIMIT_DAYS) return 'due_today'
  if (day === LIMIT_DAYS + 1) return 'overdue'
  return null
}

const ORDER = { overdue: 0, due_today: 1, due_soon: 2, on_track: 3, paid_late: 4, paid: 5 }

function summarise(items) {
  const s = { open: 0, overdue: 0, due_today: 0, due_soon: 0, on_track: 0, open_amounts: {} }
  for (const it of items) {
    if (it.state === 'paid' || it.state === 'paid_late') continue
    s.open++; s[it.state]++
    if (it.amount != null) s.open_amounts[it.currency || 'ZWG'] = Math.round(((s.open_amounts[it.currency || 'ZWG'] || 0) + Number(it.amount)) * 100) / 100
  }
  return s
}

module.exports = { SOURCE, LIMIT_DAYS, TARGET_DAYS, TZ, isDate, todayHarare, hourHarare, addDays, daysBetween, assess, reminderStage, summarise, ORDER }
