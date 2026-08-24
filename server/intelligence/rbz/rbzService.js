/**
 * rbzService.js — Financial Intelligence: RBZ Rate Service
 * ──────────────────────────────────────────────────────────
 * Core service layer consumed by routes and BOE calculations.
 *
 * Public API:
 *   getLatestRate(currency)              → single rate row or null
 *   getRateByDate(currency, date)        → rate valid on/before date or null
 *   getAllLatestRates()                  → latest row per currency
 *   getHistoricalRates(currency, limit)  → array newest-first
 *   syncLatestRates(opts)               → fetch → parse → upsert → summary
 *     opts.force = true  → delete today's existing rows then re-sync
 */

const db                = require('../../db')
const { fetchAndParse } = require('./rbzParser')

/* ── Read functions ──────────────────────────────────────── */

async function getLatestRate(currency) {
  const [rows] = await db.query(
    `SELECT * FROM exchange_rates
     WHERE currency = ?
     ORDER BY effective_date DESC
     LIMIT 1`,
    [currency.toUpperCase()]
  )
  return rows[0] || null
}

async function getRateByDate(currency, date) {
  const [rows] = await db.query(
    `SELECT * FROM exchange_rates
     WHERE currency = ? AND effective_date <= ?
     ORDER BY effective_date DESC
     LIMIT 1`,
    [currency.toUpperCase(), date]
  )
  return rows[0] || null
}

async function getAllLatestRates() {
  const [rows] = await db.query(`
    SELECT er.*
    FROM exchange_rates er
    INNER JOIN (
      SELECT currency, MAX(effective_date) AS max_date
      FROM exchange_rates
      GROUP BY currency
    ) latest ON er.currency = latest.currency
            AND er.effective_date = latest.max_date
    ORDER BY
      FIELD(er.currency, 'USD','ZAR','GBP','EUR','BWP','JPY','CNY','AUD','AED','INR'),
      er.currency
  `)
  return rows
}

async function getHistoricalRates(currency, limit = 90) {
  const [rows] = await db.query(
    `SELECT * FROM exchange_rates
     WHERE currency = ?
     ORDER BY effective_date DESC
     LIMIT ?`,
    [currency.toUpperCase(), Math.min(Math.max(1, parseInt(limit) || 90), 365)]
  )
  return rows
}

/* ── Sync helpers ────────────────────────────────────────── */

/** True if we already have rates for the given date. */
async function ratesExistForDate(date) {
  const [[{ cnt }]] = await db.query(
    'SELECT COUNT(*) AS cnt FROM exchange_rates WHERE effective_date = ?',
    [date]
  )
  return Number(cnt) > 0
}

/** Delete all rows for a specific date (used by force re-sync). */
async function deleteRatesForDate(date) {
  const [res] = await db.query('DELETE FROM exchange_rates WHERE effective_date = ?', [date])
  return res.affectedRows
}

/* ── Main sync cycle ─────────────────────────────────────── */

/**
 * Full sync cycle.
 *
 * opts.force = true  — delete any rows already saved for the effective
 *                      date and re-download from RBZ.  Use for manual
 *                      admin syncs when the previous automatic sync
 *                      saved bad data (e.g. from the HTML fallback).
 *
 * Effective date logic:
 *   - The parser returns the PDF's actual date (e.g. "2026-07-21").
 *   - Rates are saved with that date so the history table is accurate.
 *   - On weekends / holidays the most recent Friday's PDF is used; its
 *     date is stored, not the calendar date of the sync run.
 */
async function syncLatestRates({ force = false } = {}) {
  const start = Date.now()
  const today = new Date().toISOString().split('T')[0]

  console.log(`[RBZ Service] Sync started${force ? ' (FORCE)' : ''} — today: ${today}`)

  // Fetch and parse first so we know the effective date
  const { rates, source, download_url, effective_date } = await fetchAndParse()

  const saveDate = effective_date || today   // prefer PDF date, fall back to today

  if (rates.length === 0) {
    console.warn('[RBZ Service] No rates received — preserving previous data')
    return {
      status:   'warning',
      message:  'RBZ source unreachable or returned no data — previous rates preserved',
      date:     today,
      updated:  0,
      duration: Date.now() - start,
    }
  }

  // Skip if this date's rates already exist AND we are not forcing
  if (!force && await ratesExistForDate(saveDate)) {
    console.log(`[RBZ Service] Rates for ${saveDate} already in DB — skipping`)
    return {
      status:   'skipped',
      message:  `Rates for ${saveDate} are already in the database`,
      date:     saveDate,
      updated:  0,
      duration: Date.now() - start,
    }
  }

  // Force: wipe existing rows for this date before re-inserting
  if (force) {
    const deleted = await deleteRatesForDate(saveDate)
    if (deleted > 0) {
      console.log(`[RBZ Service] Force sync: removed ${deleted} stale rows for ${saveDate}`)
    }
  }

  // Upsert each currency
  let updated = 0
  const errors = []

  for (const r of rates) {
    try {
      await db.query(
        `INSERT INTO exchange_rates
           (currency, buy_rate, sell_rate, mid_rate, effective_date, source, download_url)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           buy_rate     = VALUES(buy_rate),
           sell_rate    = VALUES(sell_rate),
           mid_rate     = VALUES(mid_rate),
           source       = VALUES(source),
           download_url = VALUES(download_url),
           updated_at   = CURRENT_TIMESTAMP`,
        [r.currency, r.buy_rate, r.sell_rate, r.mid_rate, saveDate, source, download_url]
      )
      updated++
    } catch (err) {
      console.error(`[RBZ Service] Failed to upsert ${r.currency}: ${err.message}`)
      errors.push(`${r.currency}: ${err.message}`)
    }
  }

  const duration = Date.now() - start
  console.log(`[RBZ Service] Sync complete — ${updated}/${rates.length} currencies in ${duration}ms (source: ${saveDate})`)

  return {
    status:       errors.length ? 'partial' : 'success',
    message:      `${updated} exchange rate${updated !== 1 ? 's' : ''} saved for ${saveDate}`,
    date:         today,
    effective_date: saveDate,
    updated,
    total:        rates.length,
    currencies:   rates.map(r => r.currency),
    source,
    download_url,
    errors:       errors.length ? errors : undefined,
    duration,
  }
}

module.exports = {
  getLatestRate,
  getRateByDate,
  getAllLatestRates,
  getHistoricalRates,
  syncLatestRates,
}
