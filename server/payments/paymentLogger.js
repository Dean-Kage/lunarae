'use strict';

/**
 * paymentLogger.js — Structured payment event logger
 *
 * Writes to console immediately (never blocks) and persists to payment_logs
 * asynchronously. The DB write is best-effort: if the table doesn't exist yet
 * or the DB is unreachable, the log still appears on stdout and no error is
 * thrown to the caller.
 */

const db = require('../db');

function redact(value, key = '') {
  if (/integration|secret|(^|_)key$|hash/i.test(key)) return '[redacted]';
  if (/email/i.test(key) && typeof value === 'string') {
    const [local, domain] = value.split('@');
    return domain ? `${local.slice(0, 2)}***@${domain}` : '[redacted]';
  }
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, k)]));
  }
  return value;
}

async function log(level, event, payload = {}) {
  const lvl = ['info', 'warn', 'error'].includes(level) ? level : 'info';
  const prefix = `[Payment ${lvl.toUpperCase()}] ${event}`;

  const safePayload = redact(payload);
  if (lvl === 'error') console.error(prefix, safePayload);
  else if (lvl === 'warn') console.warn(prefix, safePayload);
  else console.log(prefix, safePayload);

  // Best-effort DB write — never propagate DB errors
  try {
    await db.query(
      `INSERT INTO payment_logs (level, event, payload_json, created_at)
       VALUES (?, ?, ?, NOW())`,
      [lvl, String(event).slice(0, 128), JSON.stringify(safePayload)]
    );
  } catch { /* table may not exist yet on first boot — silently skip */ }
}

log.info  = (event, payload) => log('info',  event, payload);
log.warn  = (event, payload) => log('warn',  event, payload);
log.error = (event, payload) => log('error', event, payload);

module.exports = log;
