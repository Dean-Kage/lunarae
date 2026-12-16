'use strict';

/**
 * paynowRoutes.js — General-purpose Paynow REST API
 *
 * Mounted at: /api/payments/paynow   (see server/index.js)
 *
 * Endpoints:
 *   POST  /initiate              — Create a Paynow payment, returns redirect URL
 *   POST  /result                — Paynow result-URL callback (no auth, always 200)
 *   GET   /status/:reference     — Poll status for a given reference
 *   GET   /history               — Authenticated user's own payment history
 *   GET   /admin/all             — Admin: all transactions (super_admin only)
 *   GET   /admin/stats           — Admin: KPI summary (super_admin only)
 */

const router  = require('express').Router();
const verify  = require('../middleware/auth');
const reqRole = require('../middleware/requireRole');
const ctrl    = require('./paynowController');
const webhook = require('./paynowWebhook');
const val     = require('./paymentValidator');
const logger  = require('./paymentLogger');
const { rawBody: paynowRawBody } = require('./paynowProtocol');

const adminGuard = [verify, reqRole('super_admin')];

/* ── POST /initiate ─────────────────────────────────────────
   Authenticated users only. Creates a payment and returns
   the Paynow-hosted redirect URL.

   Body: { amount, email, name, description }
   Response: { reference, redirect_url, status, sandbox }
──────────────────────────────────────────────────────────── */
router.post('/initiate', verify, async (req, res) => {
  const errors = val.validateInitiate(req.body);
  if (errors.length) {
    return res.status(400).json({ error: errors[0], errors });
  }

  const { amount, email, name, description } = req.body;

  try {
    const result = await ctrl.initiatePayment({ amount, email, name, description, req });
    return res.status(201).json(result);
  } catch (err) {
    console.error('[Paynow Routes] /initiate error:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

/* ── POST /result ───────────────────────────────────────────
   Paynow result URL — called server-to-server by Paynow.
   Body is kept raw so the hash is verified over the exact message.
   200 = processed, 400 = rejected (bad signature), 500 = transient
   error (Paynow retries; processing is idempotent).
   Never authenticated.
──────────────────────────────────────────────────────────── */
router.post('/result', paynowRawBody, async (req, res) => {
  try {
    const outcome = await webhook.processResult(req.body);
    console.log('[Paynow Routes] /result processed:', outcome);
    return outcome.accepted ? res.status(200).send('OK') : res.status(400).send('Rejected');
  } catch (err) {
    await logger.error('webhook_unhandled_error', { error: err.message });
    return res.status(500).send('Error');
  }
});

/* ── GET /status/:reference ─────────────────────────────────
   Returns the latest status for a payment reference.
   Polls Paynow live if the transaction is still 'processing'.
──────────────────────────────────────────────────────────── */
router.get('/status/:reference', verify, async (req, res) => {
  const errors = val.validateStatusRef(req.params.reference);
  if (errors.length) {
    return res.status(400).json({ error: errors[0] });
  }

  try {
    const payment = await ctrl.checkStatus(req.params.reference);
    if (!payment) {
      return res.status(404).json({ error: 'Payment not found' });
    }
    return res.json({ payment });
  } catch (err) {
    console.error('[Paynow Routes] /status error:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

/* ── GET /history ───────────────────────────────────────────
   Returns the authenticated user's own payment history,
   scoped by their email address.
   Query params: page, limit, status
──────────────────────────────────────────────────────────── */
router.get('/history', verify, async (req, res) => {
  try {
    const { page, limit, status } = req.query;
    const email = req.user?.email || undefined;
    const result = await ctrl.getHistory({ page, limit, status, email });
    return res.json(result);
  } catch (err) {
    console.error('[Paynow Routes] /history error:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

/* ── GET /admin/stats ───────────────────────────────────────
   Admin KPI summary.
──────────────────────────────────────────────────────────── */
router.get('/admin/stats', ...adminGuard, async (req, res) => {
  try {
    const stats = await ctrl.getAdminStats();
    return res.json(stats);
  } catch (err) {
    console.error('[Paynow Routes] /admin/stats error:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

/* ── GET /admin/all ─────────────────────────────────────────
   Admin: all transactions with optional filters.
   Query params: page, limit, status, email
──────────────────────────────────────────────────────────── */
router.get('/admin/all', ...adminGuard, async (req, res) => {
  try {
    const { page, limit, status, email } = req.query;
    const result = await ctrl.getHistory({ page, limit, status, email });
    return res.json(result);
  } catch (err) {
    console.error('[Paynow Routes] /admin/all error:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
