'use strict';

const router                 = require('express').Router();
const reviewStore            = require('./reviewStore');
const { reviewClassification } = require('./reviewWorkflow');
const audit                  = require('../../middleware/audit');
const verifyToken            = require('../../middleware/auth');

// Create the DB table if it doesn't exist yet (idempotent)
reviewStore.initTable().catch(err =>
  console.warn('[review] DB table init failed — will retry on next request:', err.message)
);

// ── Helpers ───────────────────────────────────────────────────────────────────

function ok(res, data)           { return res.json({ success: true, data }); }
function fail(res, status, msg)  { return res.status(status).json({ success: false, error: msg }); }

// Tenant scope. Company users are always limited to their own company. A platform
// super_admin without a company gets explicit all-tenants scope. Any other account
// without a company is refused — a missing company_id never widens access.
function tenantScope(req, res, next) {
  const { role, company_id } = req.user || {};
  if (company_id != null) { req.tenant = { companyId: company_id, allTenants: false }; return next(); }
  if (role === 'super_admin') { req.tenant = { companyId: null, allTenants: true }; return next(); }
  return fail(res, 403, 'Your account is not linked to a company');
}

// ── Routes ────────────────────────────────────────────────────────────────────

// GET /api/customs/review/pending
// Query params: limit, offset, status (pending_warning | pending_review)
router.get('/pending', verifyToken, tenantScope, async (req, res) => {
  try {
    const limit     = Math.min(parseInt(req.query.limit  || '50'), 200);
    const offset    = parseInt(req.query.offset || '0');
    const status    = req.query.status || null;
    const { companyId, allTenants } = req.tenant;
    const items     = await reviewStore.getPending({ limit, offset, status, companyId, allTenants });
    return ok(res, { items, total: items.length, limit, offset });
  } catch (e) {
    return fail(res, 500, e.message);
  }
});

// POST /api/customs/review/approve
// Body: { id, approvedHs, notes }
// reviewedBy is extracted from the authenticated session (req.user) — NOT from request body
router.post('/approve', verifyToken, tenantScope, audit('CLASSIFICATION_APPROVED', 'classification'), async (req, res) => {
  try {
    const { id, approvedHs, notes } = req.body;
    if (!id)         return fail(res, 400, 'id is required');
    if (!approvedHs) return fail(res, 400, 'approvedHs is required');

    // Use authenticated identity — never trust free-text from body for audit trail
    const reviewedBy = req.user?.full_name || req.user?.email || String(req.user?.id || 'unknown');
    const { companyId, allTenants } = req.tenant;

    const existing = await reviewStore.getById(Number(id), companyId, allTenants);
    if (!existing || !['pending_warning', 'pending_review'].includes(existing.status)) return fail(res, 404, 'Review not found or already actioned');
    if (String(approvedHs).replace(/\D/g, '') !== String(existing.suggested_hs).replace(/\D/g, '') && !String(notes || '').trim()) {
      return fail(res, 400, 'A reviewer reason is required when changing the recommended HS code');
    }

    const updated = await reviewStore.approve(Number(id), {
      approvedHs, reviewedBy, reviewerId: req.user?.id || null, notes, companyId, allTenants,
    });
    return ok(res, updated);
  } catch (e) {
    const status = e.message.includes('not found') ? 404 : 500;
    return fail(res, status, e.message);
  }
});

// POST /api/customs/review/reject
// Body: { id, notes }
// reviewedBy is extracted from the authenticated session (req.user)
router.post('/reject', verifyToken, tenantScope, audit('CLASSIFICATION_REJECTED', 'classification'), async (req, res) => {
  try {
    const { id, notes } = req.body;
    if (!id) return fail(res, 400, 'id is required');

    const reviewedBy = req.user?.full_name || req.user?.email || String(req.user?.id || 'unknown');
    const { companyId, allTenants } = req.tenant;

    if (!String(notes || '').trim()) return fail(res, 400, 'A rejection reason is required');
    const updated = await reviewStore.reject(Number(id), {
      reviewedBy, reviewerId: req.user?.id || null, notes, companyId, allTenants,
    });
    return ok(res, updated);
  } catch (e) {
    const status = e.message.includes('not found') ? 404 : 500;
    return fail(res, status, e.message);
  }
});

// GET /api/customs/review/stats
router.get('/stats', verifyToken, tenantScope, async (req, res) => {
  try {
    const stats = await reviewStore.getStats(req.tenant.companyId, req.tenant.allTenants);
    return ok(res, stats);
  } catch (e) {
    return fail(res, 500, e.message);
  }
});

// GET /api/customs/review/all
// Query params: limit, offset, status (any status), search
router.get('/all', verifyToken, tenantScope, async (req, res) => {
  try {
    const limit     = Math.min(parseInt(req.query.limit  || '50'), 200);
    const offset    = parseInt(req.query.offset || '0');
    const status    = req.query.status || null;
    const search    = req.query.search || null;
    const { companyId, allTenants } = req.tenant;
    const result    = await reviewStore.getAll({ limit, offset, status, search, companyId, allTenants });
    return ok(res, result);
  } catch (e) {
    return fail(res, 500, e.message);
  }
});

// GET /api/customs/review/:id/events — immutable review decision history.
router.get('/:id/events', verifyToken, tenantScope, async (req, res) => {
  try {
    const review = await reviewStore.getById(Number(req.params.id), req.tenant.companyId, req.tenant.allTenants);
    if (!review) return fail(res, 404, 'Review not found');
    const events = await reviewStore.getEvents(Number(req.params.id), review.company_id ?? req.tenant.companyId);
    return ok(res, { review_id: review.id, events });
  } catch (e) {
    return fail(res, 500, e.message);
  }
});

// POST /api/customs/review/classify
// Classify a description through the full review workflow (learning + routing + persist).
// Body: { description }
router.post('/classify', verifyToken, tenantScope, async (req, res) => {
  try {
    const { description } = req.body;
    if (!description || !description.trim()) return fail(res, 400, 'description is required');

    const result = await reviewClassification(description.trim(), { companyId: req.tenant.companyId });
    return ok(res, result);
  } catch (e) {
    return fail(res, 500, e.message);
  }
});

module.exports = router;
