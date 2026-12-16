'use strict';

/**
 * paynowController.js — Paynow Payment Controller
 *
 * Business logic for the general-purpose Paynow integration.
 * This module is independent of the subscription billing system
 * (server/payments/paynowService.js) and uses its own table:
 *   paynow_transactions  — one row per payment attempt
 *   payment_logs         — structured event log
 *
 * Public API:
 *   ensureTable()                               → create tables on startup
 *   initiatePayment({ amount, email, name, description, req })
 *   checkStatus(reference)
 *   getHistory({ page, limit, status, email })  → for user / admin queries
 *   getAdminStats()                             → KPIs for admin dashboard
 */

const crypto  = require('crypto');
const db      = require('../db');
const paynow  = require('./providers/paynowProvider');
const logger  = require('./paymentLogger');
const { amountsMatch } = require('./paynowProtocol');

/* ── Reference generator ─────────────────────────────────── */

function generateReference() {
  // Format: LN-<base36 timestamp>-<6 hex chars>  e.g. LN-LQPT5A-3F9C21
  return (
    'LN-' +
    Date.now().toString(36).toUpperCase() +
    '-' +
    crypto.randomBytes(3).toString('hex').toUpperCase()
  );
}

/* ── Table bootstrap ─────────────────────────────────────── */

/**
 * Create the paynow_transactions and payment_logs tables if they
 * don't already exist. Called once at server startup from server/index.js.
 * Never throws — failures are logged and swallowed.
 */
async function ensureTable() {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS paynow_transactions (
        id                INT UNSIGNED  NOT NULL AUTO_INCREMENT,
        reference         VARCHAR(64)   NOT NULL UNIQUE,
        poll_url          VARCHAR(1024)          DEFAULT NULL,
        paynow_reference  VARCHAR(255)           DEFAULT NULL,
        amount            DECIMAL(12,2) NOT NULL,
        currency          VARCHAR(8)    NOT NULL DEFAULT 'USD',
        customer_name     VARCHAR(255)  NOT NULL,
        customer_email    VARCHAR(255)  NOT NULL,
        status            ENUM('pending','processing','completed','failed','cancelled')
                                        NOT NULL DEFAULT 'pending',
        payment_method    VARCHAR(64)            DEFAULT 'paynow',
        gateway           VARCHAR(64)   NOT NULL DEFAULT 'paynow',
        gateway_reference VARCHAR(512)           DEFAULT NULL,
        description       VARCHAR(512)           DEFAULT NULL,
        redirect_url      VARCHAR(1024)          DEFAULT NULL,
        created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP
                                        ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        INDEX idx_pnt_reference    (reference),
        INDEX idx_pnt_status       (status),
        INDEX idx_pnt_email        (customer_email),
        INDEX idx_pnt_created      (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS payment_logs (
        id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
        level        ENUM('info','warn','error') NOT NULL DEFAULT 'info',
        event        VARCHAR(128)  NOT NULL,
        payload_json TEXT          DEFAULT NULL,
        created_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        INDEX idx_pl_event     (event),
        INDEX idx_pl_level     (level),
        INDEX idx_pl_created   (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    console.log('[Paynow] Tables ready: paynow_transactions, payment_logs');
  } catch (err) {
    console.warn('[Paynow] ensureTable warning:', err.message);
  }
}

/* ── initiatePayment ─────────────────────────────────────── */

/**
 * Create a Paynow-hosted payment and return the redirect URL.
 *
 * Flow:
 *  1. Generate unique reference
 *  2. Insert a 'pending' row into paynow_transactions
 *  3. Call Paynow API (or sandbox)
 *  4. On success: update row to 'processing', save poll/redirect URLs
 *  5. On failure: update row to 'failed', throw 422
 *
 * @param {{ amount: number, email: string, name: string, description: string, req?: Express.Request }}
 * @returns {{ reference, redirect_url, status, sandbox }}
 */
async function initiatePayment({ amount, email, name, description, req }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();
  const cleanDescription = String(description || '').trim();
  const numAmount = Number(Number(amount).toFixed(2));

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    const err = new Error('Missing or invalid customer email'); err.statusCode = 400; throw err;
  }
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    const err = new Error('Invalid amount'); err.statusCode = 400; throw err;
  }
  if (!cleanName || !cleanDescription) {
    const err = new Error(!cleanName ? 'Missing customer name' : 'Missing payment description'); err.statusCode = 400; throw err;
  }

  const reference = generateReference();

  const baseUrl   = req
    ? `${req.protocol}://${req.get('host')}`
    : (process.env.APP_URL || 'http://localhost:4000');

  const resultUrl = process.env.PAYNOW_RESULT_URL
    || `${baseUrl}/api/payments/paynow/result`;
  const returnUrl = process.env.PAYNOW_RETURN_URL
    || `${baseUrl}/payment/success`;

  // ── Save pending record first so we always have a row ────────────────
  const [r] = await db.query(
    `INSERT INTO paynow_transactions
       (reference, amount, currency, customer_name, customer_email,
        status, payment_method, gateway, description)
     VALUES (?, ?, 'USD', ?, ?, 'pending', 'paynow', 'paynow', ?)`,
    [reference, numAmount, cleanName, cleanEmail, cleanDescription.slice(0, 512)]
  );
  const txnId = r.insertId;

  await logger.info('payment_created', { id: txnId, reference, amount: numAmount, email: cleanEmail });

  // ── Call Paynow ───────────────────────────────────────────────────────
  const result = await paynow.createPayment({
    amount:      numAmount,
    reference,
    description: cleanDescription.slice(0, 255),
    email:       cleanEmail,
    name:        cleanName,
    returnUrl,
    resultUrl,
  });

  if (!result.success) {
    await db.query(
      `UPDATE paynow_transactions SET status = 'failed', updated_at = NOW() WHERE id = ?`,
      [txnId]
    );
    await logger.error('payment_gateway_error', { id: txnId, reference, error: result.error });
    const err = new Error(result.error || 'Payment gateway error');
    err.statusCode = 422;
    throw err;
  }

  // ── Persist gateway response ──────────────────────────────────────────
  await db.query(
    `UPDATE paynow_transactions
     SET status = 'processing',
         poll_url          = ?,
         gateway_reference = ?,
         paynow_reference  = ?,
         redirect_url      = ?,
         updated_at        = NOW()
     WHERE id = ?`,
    [
      result.pollUrl    || null,
      result.reference  || null,
      result.reference  || null,
      result.browserUrl || null,
      txnId,
    ]
  );

  await logger.info('redirect_generated', {
    id: txnId, reference, sandbox: paynow.sandboxMode, url: result.browserUrl,
  });

  return {
    reference,
    redirect_url: result.browserUrl,
    status:       'processing',
    sandbox:      paynow.sandboxMode,
  };
}

/* ── checkStatus ─────────────────────────────────────────── */

/**
 * Return the current status for a reference, polling Paynow live
 * if the transaction is still in 'processing' state.
 *
 * @param {string} reference  Our own LN-XXXXX reference
 * @returns {object|null}
 */
async function checkStatus(reference) {
  const [rows] = await db.query(
    `SELECT * FROM paynow_transactions WHERE reference = ? LIMIT 1`,
    [reference]
  );
  if (!rows.length) return null;

  const txn = rows[0];

  // Live poll when still processing
  if (txn.status === 'processing' && txn.poll_url) {
    try {
      const poll = await paynow.pollStatus({ pollUrl: txn.poll_url });

      await logger.info('status_polled', { id: txn.id, reference, poll_status: poll.status });

      if (poll.status === 'paid'
          && (poll.reference !== txn.reference || !amountsMatch(poll.amount, txn.amount))) {
        await logger.warn('status_poll_mismatch', {
          id: txn.id, reference, poll_reference: poll.reference, poll_amount: poll.amount,
        });
      } else if (poll.status === 'paid') {
        const [upd] = await db.query(
          `UPDATE paynow_transactions
           SET status = 'completed',
               gateway_reference = COALESCE(?, gateway_reference),
               updated_at = NOW()
           WHERE id = ? AND status = 'processing'`,
          [poll.paynowReference || null, txn.id]
        );
        if (upd.affectedRows) await logger.info('payment_completed', { id: txn.id, reference, via: 'poll' });
        txn.status = 'completed';
        txn.gateway_reference = poll.paynowReference || txn.gateway_reference;
      } else if (poll.status === 'failed') {
        await db.query(
          `UPDATE paynow_transactions SET status = 'failed', updated_at = NOW()
           WHERE id = ? AND status = 'processing'`,
          [txn.id]
        );
        txn.status = 'failed';
      }
    } catch (err) {
      // Poll failure means the transaction is still pending — don't change status
      await logger.warn('status_poll_error', { id: txn.id, reference, error: err.message });
    }
  }

  return {
    reference:         txn.reference,
    status:            txn.status,
    amount:            Number(txn.amount),
    currency:          txn.currency,
    customer_name:     txn.customer_name,
    customer_email:    txn.customer_email,
    payment_method:    txn.payment_method,
    gateway:           txn.gateway,
    gateway_reference: txn.gateway_reference,
    description:       txn.description,
    created_at:        txn.created_at,
    updated_at:        txn.updated_at,
  };
}

/* ── getHistory ──────────────────────────────────────────── */

/**
 * Paginated transaction list.
 * Pass `email` to scope to one customer (user-facing endpoint).
 * Omit `email` for admin view of all transactions.
 *
 * @param {{ page?, limit?, status?, email? }}
 */
async function getHistory({ page = 1, limit = 30, status, email } = {}) {
  const safePage  = Math.max(1, parseInt(page)  || 1);
  const safeLimit = Math.min(Math.max(1, parseInt(limit) || 30), 100);
  const offset    = (safePage - 1) * safeLimit;

  const where  = [];
  const params = [];

  if (status) { where.push('status = ?');                params.push(status); }
  if (email)  { where.push('customer_email LIKE ?');     params.push(`%${String(email).trim()}%`); }

  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM paynow_transactions ${clause}`,
    params
  );

  const [rows] = await db.query(
    `SELECT id, reference, amount, currency, customer_name, customer_email,
            status, payment_method, gateway, gateway_reference, description,
            created_at, updated_at
     FROM paynow_transactions ${clause}
     ORDER BY created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, safeLimit, offset]
  );

  return { transactions: rows, total: Number(total), page: safePage, limit: safeLimit };
}

/* ── getAdminStats ───────────────────────────────────────── */

/**
 * KPI summary for the SuperAdmin Payments section.
 */
async function getAdminStats() {
  const safe = (p, fb) => p.catch(() => fb);

  const [[totals]] = await safe(
    db.query(`
      SELECT
        COALESCE(SUM(CASE WHEN status='completed' THEN amount ELSE 0 END), 0)  AS total_revenue,
        COALESCE(SUM(CASE WHEN status='completed'
                          AND DATE(created_at) = CURDATE() THEN amount ELSE 0 END), 0) AS today_revenue,
        COUNT(CASE WHEN status='completed'  THEN 1 END)  AS successful,
        COUNT(CASE WHEN status='pending'
                    OR status='processing'  THEN 1 END)  AS pending,
        COUNT(CASE WHEN status='failed'
                    OR status='cancelled'   THEN 1 END)  AS failed,
        COUNT(*)                                          AS total
      FROM paynow_transactions
    `),
    [[{ total_revenue: 0, today_revenue: 0, successful: 0, pending: 0, failed: 0, total: 0 }]]
  );

  const [recent] = await safe(
    db.query(`
      SELECT id, reference, amount, currency, customer_name, customer_email,
             status, payment_method, created_at
      FROM paynow_transactions
      ORDER BY created_at DESC LIMIT 10
    `),
    [[]]
  );

  return { totals, recent };
}

module.exports = { ensureTable, initiatePayment, checkStatus, getHistory, getAdminStats };
