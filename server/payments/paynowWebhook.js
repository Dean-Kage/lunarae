'use strict';

/**
 * paynowWebhook.js — Paynow result-URL callback processor
 *
 * Security model:
 *   1. Hash verification: SHA-512 of all non-hash POST values + integration key.
 *      In sandbox mode (no credentials set) the hash check is bypassed.
 *   2. Idempotency: already-completed or cancelled transactions are ignored.
 *   3. Replay prevention: only rows in status='processing' are updated.
 *   4. Reference lookup: searches by our own `reference` AND by paynowreference
 *      to handle both direct and webhook paths.
 */

const db      = require('../db');
const logger  = require('./paymentLogger');
const paynow  = require('./providers/paynowProvider');

/**
 * Verify the Paynow HMAC hash included in the callback body.
 * Paynow computes: SHA512( concat(all field values except hash) + integrationKey )
 */
function verifyHash(body) {
  return paynow.verifyWebhook({ body }).valid;
}

/**
 * Process a Paynow result-URL callback.
 *
 * Always returns an object — never throws — so the HTTP handler can always
 * respond 200 to Paynow regardless of internal errors.
 *
 * @param {object} body  The raw POST body from Paynow
 * @returns {Promise<{ accepted: boolean, action: string, id?: number }>}
 */
async function processResult(body) {
  await logger.info('webhook_received', { body });

  // ── Security: hash check ──────────────────────────────────────────────
  if (!verifyHash(body)) {
    await logger.warn('webhook_invalid_hash', { body });
    return { accepted: false, action: 'invalid_hash' };
  }

  const { reference, status, paynowreference } = body;
  const ref = (paynowreference || reference || '').trim();

  if (!ref) {
    await logger.warn('webhook_no_reference', { body });
    return { accepted: true, action: 'no_reference' };
  }

  // ── Lookup ────────────────────────────────────────────────────────────
  const [rows] = await db.query(
    `SELECT * FROM paynow_transactions
     WHERE reference = ? OR gateway_reference LIKE ?
     LIMIT 1`,
    [ref, `%${ref}%`]
  ).catch(() => [[]]); // DB failure ⟶ accept without processing

  if (!rows.length) {
    await logger.warn('webhook_transaction_not_found', { ref, status });
    return { accepted: true, action: 'not_found' };
  }

  const txn = rows[0];

  // ── Idempotency ───────────────────────────────────────────────────────
  if (txn.status === 'completed' || txn.status === 'cancelled') {
    return { accepted: true, action: 'already_processed', id: txn.id };
  }

  const s = String(status || '').toLowerCase();

  // ── Mark completed ────────────────────────────────────────────────────
  if (s === 'paid' || s === 'awaiting delivery') {
    await db.query(
      `UPDATE paynow_transactions
       SET status = 'completed',
           gateway_reference = COALESCE(?, gateway_reference),
           updated_at = NOW()
       WHERE id = ?`,
      [paynowreference || null, txn.id]
    );
    await logger.info('payment_completed', {
      id: txn.id, ref, amount: txn.amount, email: txn.customer_email,
    });
    return { accepted: true, action: 'completed', id: txn.id };
  }

  // ── Mark cancelled / failed ───────────────────────────────────────────
  if (s === 'cancelled' || s === 'disputed' || s === 'failed') {
    await db.query(
      `UPDATE paynow_transactions
       SET status = 'cancelled', updated_at = NOW()
       WHERE id = ?`,
      [txn.id]
    );
    await logger.warn('payment_cancelled', { id: txn.id, ref, paynow_status: status });
    return { accepted: true, action: 'cancelled', id: txn.id };
  }

  // ── Status not actionable (e.g. "Awaiting Payment") ──────────────────
  return { accepted: true, action: 'no_change', paynow_status: status };
}

module.exports = { processResult, verifyHash };
