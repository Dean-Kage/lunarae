'use strict';

const db     = require('../db');
const paynow = require('./providers/paynowProvider');
const { normaliseStatus, amountsMatch } = require('./paynowProtocol');
const { createInvoice }                            = require('./invoiceGenerator');
const { recordEvent, updatePaymentStatus, activateSubscription } = require('./paymentVerification');
const log    = require('../utils/logger');
const { PLANS } = require('../config/plans');

// subscription_plans.name → config/plans.js key. Prices are ALWAYS taken from config/plans.js
// (single source of truth); the table only identifies the plan.
const PLAN_KEY = { FREE_TRIAL: 'free', FREE: 'free', STARTER: 'starter', BASIC: 'starter', PROFESSIONAL: 'professional', PRO: 'professional', ENTERPRISE: 'enterprise' };
function priceFor(planName, billing_cycle) {
  const key = PLAN_KEY[String(planName || '').toUpperCase()];
  const plan = key && PLANS[key];
  if (!plan) { const e = new Error(`Plan "${planName}" is not in the price list`); e.statusCode = 400; throw e; }
  if (billing_cycle === 'annual') {
    // No annual price has been set by the owner; refuse rather than invent one.
    const e = new Error('Annual billing is not available yet; please choose monthly billing'); e.statusCode = 400; throw e;
  }
  return plan.price;
}

async function _getPlan(plan_id) {
  const [rows] = await db.query(
    `SELECT id, name, monthly_price, annual_price
     FROM subscription_plans WHERE id = ? AND active = 1 LIMIT 1`,
    [plan_id]
  );
  return rows[0] || null;
}

/**
 * Create a Paynow subscription payment.
 * Returns the hosted payment URL, Paynow reference, and poll URL.
 *
 * @param {{ company_id, user_id, plan_id, billing_cycle, req? }} opts
 */
async function createSubscriptionPayment({ company_id, user_id, plan_id, billing_cycle, req }) {
  const plan = await _getPlan(plan_id);
  if (!plan) {
    const err = new Error('Plan not found or inactive');
    err.statusCode = 404;
    throw err;
  }

  const amount = priceFor(plan.name, billing_cycle);
  if (!amount || Number(amount) <= 0) {
    const err = new Error('No price configured for this plan and billing cycle');
    err.statusCode = 400;
    throw err;
  }

  const { invoice } = await createInvoice({
    company_id, user_id, plan_id, plan_name: plan.name,
    amount: Number(amount), billing_cycle,
  });

  const [userRows] = await db.query(
    'SELECT email, full_name FROM users WHERE id = ? LIMIT 1',
    [user_id]
  );
  const customer = userRows[0];
  if (!customer?.email || !customer?.full_name) {
    const err = new Error('Missing customer details for payment');
    err.statusCode = 400;
    throw err;
  }

  const baseUrl   = req
    ? `${req.protocol}://${req.get('host')}`
    : (process.env.APP_URL || 'http://localhost:4000');
  const returnUrl = `${baseUrl}/api/payments/paynow/return/${invoice.id}`;
  const resultUrl = `${baseUrl}/api/payments/paynow/webhook`;

  // Create pending payment record
  const [r] = await db.query(
    `INSERT INTO payments
       (invoice_id, company_id, payment_method, amount, currency, status)
     VALUES (?, ?, 'paynow', ?, 'USD', 'pending')`,
    [invoice.id, company_id, Number(amount)]
  );
  const payment_id = r.insertId;

  const result = await paynow.createPayment({
    amount:      Number(amount),
    reference:   invoice.invoice_number,
    email:       customer.email,
    name:        customer.full_name,
    description: `Lunarae ${plan.name} — ${billing_cycle}`,
    returnUrl,
    resultUrl,
  });

  if (!result.success) {
    await db.query(
      `UPDATE payments SET status = 'failed', failure_reason = ? WHERE id = ?`,
      [result.error || 'Gateway error', payment_id]
    );
    await recordEvent(payment_id, 'payment_failed', { error: result.error });
    const err = new Error(result.error || 'Payment gateway error');
    err.statusCode = 422;
    throw err;
  }

  // Store gateway refs and poll URL
  await db.query(
    `UPDATE payments
     SET status = 'processing',
         gateway_reference = ?,
         paynow_reference  = ?,
         poll_url          = ?
     WHERE id = ?`,
    [result.reference, result.reference, result.pollUrl || null, payment_id]
  );

  await recordEvent(payment_id, 'payment_created', {
    plan: plan.name, billing_cycle, amount: Number(amount),
    reference: result.reference, sandbox: paynow.sandboxMode,
  });

  log('info', 'paynow_payment_created', {
    entity: 'payment', entityId: payment_id,
    actorId: user_id, actorName: 'user',
    details: `${plan.name} ${billing_cycle} — USD ${Number(amount).toFixed(2)}`,
  });

  return {
    payment_id,
    invoice_id:  invoice.id,
    paymentUrl:  result.browserUrl,
    reference:   result.reference,
    pollUrl:     result.pollUrl,
    sandbox:     paynow.sandboxMode,
  };
}

/**
 * Poll Paynow for payment status and activate subscription if paid.
 *
 * Paynow's poll response is the authority here: it must carry a valid hash,
 * our invoice reference and the expected amount. Activation is guarded by an
 * atomic processing → completed transition, so concurrent or repeated calls
 * (webhook retries, user polling) activate at most once.
 *
 * @param {{ payment_id: number, company_id: number }} opts
 * @returns {Promise<{ status: string, activated: boolean, already_active?: boolean, reason?: string }>}
 */
async function verifyAndActivate({ payment_id, company_id }) {
  const [rows] = await db.query(
    `SELECT p.*, i.plan, i.plan_id, i.billing_cycle, i.amount AS inv_amount,
            i.invoice_number
     FROM payments p
     JOIN invoices i ON i.id = p.invoice_id
     WHERE p.id = ? AND p.company_id = ?`,
    [payment_id, company_id]
  );
  if (!rows.length) {
    const err = new Error('Payment not found');
    err.statusCode = 404;
    throw err;
  }
  const payment = rows[0];

  if (payment.status === 'completed') {
    return { status: 'completed', activated: true, already_active: true };
  }
  if (payment.status === 'failed') {
    return { status: 'failed', activated: false, reason: payment.failure_reason };
  }
  if (payment.status !== 'processing') {
    return { status: payment.status, activated: false };
  }

  const poll = await paynow.pollStatus({
    pollUrl:          payment.poll_url,
    gatewayReference: payment.gateway_reference,
  });

  if (poll.status === 'paid') {
    if (!poll.verified
        || String(poll.reference || '') !== String(payment.invoice_number)
        || !amountsMatch(poll.amount, payment.amount)) {
      await recordEvent(payment_id, 'payment_poll_mismatch', {
        verified: poll.verified, reference: poll.reference, amount: poll.amount,
      });
      log('warn', 'paynow_poll_mismatch', {
        entity: 'payment', entityId: payment_id, actorId: null, actorName: 'paynow',
        details: `poll reference/amount did not match invoice ${payment.invoice_number}`,
      });
      return { status: 'pending', activated: false, reason: 'poll_mismatch' };
    }

    // Atomic claim — only one caller can move this payment out of 'processing'.
    const [claim] = await db.query(
      `UPDATE payments
       SET status = 'completed', completed_at = NOW(), updated_at = NOW(),
           paynow_reference = COALESCE(?, paynow_reference)
       WHERE id = ? AND status = 'processing'`,
      [poll.paynowReference || null, payment_id]
    );
    if (!claim.affectedRows) {
      return { status: 'completed', activated: true, already_active: true };
    }

    let planName = payment.plan || 'professional';
    try {
      await db.query(`UPDATE invoices SET status = 'paid', paid_at = NOW() WHERE id = ?`, [payment.invoice_id]);

      // Resolve plan name from subscription_plans if plan_id is present
      if (payment.plan_id) {
        const [pr] = await db.query('SELECT name FROM subscription_plans WHERE id = ? LIMIT 1', [payment.plan_id]);
        if (pr[0]) planName = pr[0].name;
      }

      await activateSubscription(company_id, {
        plan_id:       payment.plan_id,
        plan_name:     planName,
        billing_cycle: payment.billing_cycle || 'monthly',
        amount:        payment.inv_amount,
      });
    } catch (err) {
      // Release the claim so a later webhook retry or poll can finish the job.
      await db.query(
        `UPDATE payments SET status = 'processing', completed_at = NULL WHERE id = ? AND status = 'completed'`,
        [payment_id]
      );
      throw err;
    }

    await recordEvent(payment_id, 'subscription_activated', {
      plan_id: payment.plan_id, plan: planName, billing_cycle: payment.billing_cycle,
    });

    log('info', 'subscription_activated', {
      entity: 'subscription', entityId: company_id,
      actorId: null, actorName: 'paynow',
      details: `${planName} activated after payment ${payment_id}`,
    });

    return { status: 'completed', activated: true };
  }

  if (poll.status === 'failed') {
    const [upd] = await db.query(
      `UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = NOW()
       WHERE id = ? AND status = 'processing'`,
      [poll.reason || 'Payment failed', payment_id]
    );
    if (upd.affectedRows) await recordEvent(payment_id, 'payment_failed', { reason: poll.reason });
    return { status: 'failed', activated: false, reason: poll.reason };
  }

  return { status: 'pending', activated: false };
}

/**
 * Handle a Paynow result-URL status update.
 *
 * Security model:
 *   1. The raw body is hash-verified before ANY database lookup (Paynow
 *      "Validating Hash"); missing, malformed or tampered messages are rejected.
 *   2. The payment is found by exact invoice reference; the signed amount and
 *      Paynow reference must match what we stored.
 *   3. A "paid" update never activates on its own — verifyAndActivate() polls
 *      Paynow independently and claims the payment atomically (idempotent).
 *
 * @param {{ rawBody: string }} opts  unparsed application/x-www-form-urlencoded body
 * @returns {Promise<{ accepted: boolean, action: string }>}
 *   accepted=false means the message itself was rejected (bad signature etc.)
 */
async function processWebhook({ rawBody }) {
  // ── 1. Verify Paynow hash FIRST — never trust status without it ────────
  const { valid, fields, error } = paynow.verifyWebhook({ rawBody });
  if (!valid) {
    log('warn', 'paynow_subscription_webhook_rejected', {
      actorId: null, actorName: 'paynow', details: error || 'invalid_signature',
    });
    return { accepted: false, action: 'invalid_signature' };
  }

  const invoiceRef = String(fields.reference || '');
  const paynowRef  = String(fields.paynowreference || '');
  if (!invoiceRef) return { accepted: false, action: 'no_reference' };

  // ── 2. Exact-match lookup — never use LIKE with external input ─────────
  const [rows] = await db.query(
    `SELECT p.id, p.company_id, p.status, p.amount, p.paynow_reference
     FROM payments p
     JOIN invoices i ON i.id = p.invoice_id
     WHERE i.invoice_number = ? AND p.payment_method = 'paynow'
     ORDER BY p.id DESC
     LIMIT 1`,
    [invoiceRef]
  );
  if (!rows.length) return { accepted: true, action: 'not_found' };
  const payment = rows[0];

  if (!amountsMatch(fields.amount, payment.amount)
      || (paynowRef && payment.paynow_reference && payment.paynow_reference !== invoiceRef
          && payment.paynow_reference !== paynowRef)) {
    await recordEvent(payment.id, 'webhook_mismatch', { amount: fields.amount, paynowRef });
    return { accepted: false, action: 'mismatch' };
  }
  if (payment.status !== 'processing') return { accepted: true, action: 'already_processed' };

  const outcome = normaliseStatus(fields.status);

  // ── 3. Paid → confirm with Paynow, then activate once ─────────────────
  if (outcome === 'paid') {
    const result = await verifyAndActivate({ payment_id: payment.id, company_id: payment.company_id });
    if (result.already_active) return { accepted: true, action: 'already_processed' };
    return { accepted: true, action: result.activated ? 'activated' : `unconfirmed_${result.status}` };
  }

  // ── 4. Terminal failure (signed by Paynow) ────────────────────────────
  if (outcome === 'failed') {
    const [upd] = await db.query(
      `UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = NOW()
       WHERE id = ? AND status = 'processing'`,
      [fields.status, payment.id]
    );
    if (upd.affectedRows) {
      await recordEvent(payment.id, 'payment_cancelled', { paynow_status: fields.status, invoiceRef, paynowRef });
    }
    return { accepted: true, action: 'failed' };
  }

  // Created / Sent / Awaiting Payment — keep in processing
  return { accepted: true, action: 'no_change' };
}

module.exports = { createSubscriptionPayment, verifyAndActivate, processWebhook };
