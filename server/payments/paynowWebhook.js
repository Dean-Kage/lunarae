'use strict';

/**
 * paynowWebhook.js — Paynow result-URL callback processor
 *
 * Security model:
 *   1. Hash verification over the raw POST body (Paynow "Validating Hash"):
 *      values decoded once, concatenated in message order, + integration key,
 *      SHA-512. Missing, malformed or tampered messages are rejected.
 *      In sandbox mode (no credentials set) the hash check is bypassed.
 *   2. Exact reference lookup — our own LN-… reference, never LIKE.
 *   3. The signed amount must match the stored amount.
 *   4. A "paid" update is confirmed by an independent, hash-verified poll of
 *      Paynow before the transaction is completed.
 *   5. Idempotency: state changes only apply to rows still in 'processing'.
 */

const db      = require('../db');
const logger  = require('./paymentLogger');
const paynow  = require('./providers/paynowProvider');
const { normaliseStatus, amountsMatch } = require('./paynowProtocol');

/**
 * Verify the Paynow hash of a raw callback body.
 * @param {string|Buffer} rawBody
 */
function verifyHash(rawBody) {
  return paynow.verifyWebhook({ rawBody }).valid;
}

/**
 * Process a Paynow result-URL callback.
 *
 * @param {string|Buffer} rawBody  The unparsed POST body from Paynow
 * @returns {Promise<{ accepted: boolean, action: string, id?: number }>}
 *   accepted=false → the message was rejected (respond 4xx).
 *   Throws only on unexpected internal errors (respond 5xx so Paynow retries).
 */
async function processResult(rawBody) {
  const { valid, fields, error } = paynow.verifyWebhook({ rawBody });
  if (!valid) {
    await logger.warn('webhook_invalid_hash', { error });
    return { accepted: false, action: 'invalid_hash' };
  }

  const { hash, ...logged } = fields;
  await logger.info('webhook_received', logged);

  const ref = String(fields.reference || '');
  if (!ref) {
    await logger.warn('webhook_no_reference', logged);
    return { accepted: false, action: 'no_reference' };
  }

  // ── Lookup (exact) ────────────────────────────────────────────────────
  const [rows] = await db.query(
    `SELECT * FROM paynow_transactions WHERE reference = ? LIMIT 1`,
    [ref]
  );
  if (!rows.length) {
    await logger.warn('webhook_transaction_not_found', { ref, status: fields.status });
    return { accepted: true, action: 'not_found' };
  }
  const txn = rows[0];

  if (!amountsMatch(fields.amount, txn.amount)) {
    await logger.error('webhook_amount_mismatch', { id: txn.id, ref, amount: fields.amount });
    return { accepted: false, action: 'amount_mismatch', id: txn.id };
  }

  // ── Idempotency ───────────────────────────────────────────────────────
  if (txn.status !== 'processing') {
    return { accepted: true, action: 'already_processed', id: txn.id };
  }

  const outcome = normaliseStatus(fields.status);

  // ── Paid → confirm independently with Paynow, then complete once ──────
  if (outcome === 'paid') {
    const poll = await paynow.pollStatus({ pollUrl: txn.poll_url });
    if (poll.status !== 'paid' || !poll.verified
        || poll.reference !== txn.reference || !amountsMatch(poll.amount, txn.amount)) {
      await logger.warn('webhook_paid_unconfirmed', {
        id: txn.id, ref, poll_status: poll.status, poll_reason: poll.reason,
      });
      return { accepted: true, action: 'unconfirmed', id: txn.id };
    }

    const [upd] = await db.query(
      `UPDATE paynow_transactions
       SET status = 'completed',
           gateway_reference = COALESCE(?, gateway_reference),
           updated_at = NOW()
       WHERE id = ? AND status = 'processing'`,
      [fields.paynowreference || null, txn.id]
    );
    if (!upd.affectedRows) return { accepted: true, action: 'already_processed', id: txn.id };

    await logger.info('payment_completed', {
      id: txn.id, ref, amount: txn.amount, email: txn.customer_email,
    });
    return { accepted: true, action: 'completed', id: txn.id };
  }

  // ── Terminal failure (signed by Paynow) ───────────────────────────────
  if (outcome === 'failed') {
    const [upd] = await db.query(
      `UPDATE paynow_transactions
       SET status = 'cancelled', updated_at = NOW()
       WHERE id = ? AND status = 'processing'`,
      [txn.id]
    );
    if (upd.affectedRows) await logger.warn('payment_cancelled', { id: txn.id, ref, paynow_status: fields.status });
    return { accepted: true, action: 'cancelled', id: txn.id };
  }

  // ── Status not actionable (e.g. "Created", "Sent") ────────────────────
  return { accepted: true, action: 'no_change', paynow_status: fields.status };
}

module.exports = { processResult, verifyHash };
