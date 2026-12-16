'use strict';

const db = require('../../db');

const CREATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS classification_reviews (
    id              INT AUTO_INCREMENT PRIMARY KEY,
    company_id      INT           DEFAULT NULL,
    description     TEXT NOT NULL,
    suggested_hs    VARCHAR(20) NOT NULL,
    confidence      DECIMAL(5,2) NOT NULL,
    all_predictions JSON          DEFAULT NULL,
    approved_hs     VARCHAR(20)   DEFAULT NULL,
    reviewed_by     VARCHAR(100)  DEFAULT NULL,
    reviewed_at     TIMESTAMP     DEFAULT NULL,
    review_date     DATETIME      DEFAULT NULL,
    status          ENUM('auto_approved','pending_warning','pending_review','approved','rejected')
                    NOT NULL DEFAULT 'pending_review',
    notes           TEXT          DEFAULT NULL,
    reasons         TEXT          DEFAULT NULL,
    ai_hs_code      VARCHAR(20)   DEFAULT NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_cr_company  (company_id),
    INDEX idx_cr_status   (status),
    INDEX idx_cr_approved (approved_hs),
    INDEX idx_cr_created  (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`;

const CREATE_EVENTS_SQL = `
  CREATE TABLE IF NOT EXISTS classification_review_events (
    id INT AUTO_INCREMENT PRIMARY KEY,
    review_id INT NOT NULL,
    company_id INT NOT NULL,
    event_type ENUM('approved','changed','rejected') NOT NULL,
    original_hs VARCHAR(20) NULL,
    approved_hs VARCHAR(20) NULL,
    reviewer_id INT NULL,
    reviewer_name VARCHAR(100) NULL,
    reviewer_reason TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_cre_review (review_id), INDEX idx_cre_company (company_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`;

const CREATE_FEEDBACK_SQL = `
  CREATE TABLE IF NOT EXISTS classification_feedback (
    id INT AUTO_INCREMENT PRIMARY KEY,
    company_id INT NOT NULL,
    review_id INT NOT NULL,
    invoice_description TEXT NOT NULL,
    original_ai_hs VARCHAR(20) NULL,
    approved_hs VARCHAR(20) NULL,
    original_confidence DECIMAL(5,2) NULL,
    reviewer_id INT NULL,
    reviewer_reason TEXT NULL,
    outcome ENUM('approved','changed','rejected') NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_cf_review_outcome (review_id, outcome),
    INDEX idx_cf_company (company_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`;

async function initTable() {
  await db.query(CREATE_TABLE_SQL);
  await db.query(CREATE_EVENTS_SQL);
  await db.query(CREATE_FEEDBACK_SQL);
}

// ── Write ─────────────────────────────────────────────────────────────────────

async function insertReview({ description, suggestedHs, confidence, allPredictions, status, approvedHs, reasons, aiHsCode, companyId }) {
  // Serialise reasons array → JSON string for TEXT column
  const reasonsJson = Array.isArray(reasons) && reasons.length > 0
    ? JSON.stringify(reasons)
    : (typeof reasons === 'string' && reasons ? reasons : null);

  const [result] = await db.query(
    `INSERT INTO classification_reviews
       (company_id, description, suggested_hs, confidence, all_predictions, approved_hs, review_date, status, reasons, ai_hs_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      companyId   || null,
      description,
      suggestedHs,
      confidence,
      JSON.stringify(allPredictions || []),
      approvedHs  || null,
      approvedHs  ? new Date() : null,  // set review_date at insert for auto-approvals
      status,
      reasonsJson,
      aiHsCode    || null,
    ]
  );
  return result.insertId;
}

// Tenant guard: omitting the company filter requires an explicit allTenants flag
// (platform super_admin). A merely-missing companyId must never widen the query.
function assertScope(companyId, allTenants) {
  if (companyId == null && allTenants !== true) {
    const e = new Error('Tenant scope required'); e.code = 'TENANT_SCOPE_REQUIRED'; throw e;
  }
}

async function approve(id, { approvedHs, reviewedBy, reviewerId, notes, companyId, allTenants } = {}) {
  assertScope(companyId, allTenants);
  // companyId guard: if provided, the row must belong to this company
  const companyClause = companyId != null ? ' AND company_id = ?' : '';
  const params = [approvedHs, reviewedBy || null, notes || null, id];
  if (companyId != null) params.push(companyId);

  const [result] = await db.query(
    `UPDATE classification_reviews
     SET approved_hs = ?, reviewed_by = ?, review_date = NOW(), reviewed_at = NOW(), status = 'approved', notes = ?
     WHERE id = ? AND status IN ('pending_warning','pending_review')${companyClause}`,
    params
  );
  if (result.affectedRows === 0) throw new Error(`Review ${id} not found or already actioned`);
  const review = await getById(id, companyId, allTenants);
  const changed = String(approvedHs).replace(/\D/g, '') !== String(review.suggested_hs).replace(/\D/g, '');
  await recordDecision(review, { outcome: changed ? 'changed' : 'approved', approvedHs, reviewedBy, reviewerId, notes, companyId });
  return review;
}

async function reject(id, { reviewedBy, reviewerId, notes, companyId, allTenants } = {}) {
  assertScope(companyId, allTenants);
  const companyClause = companyId != null ? ' AND company_id = ?' : '';
  const params = [reviewedBy || null, notes || null, id];
  if (companyId != null) params.push(companyId);

  const [result] = await db.query(
    `UPDATE classification_reviews
     SET reviewed_by = ?, review_date = NOW(), reviewed_at = NOW(), status = 'rejected', notes = ?
     WHERE id = ? AND status IN ('pending_warning','pending_review')${companyClause}`,
    params
  );
  if (result.affectedRows === 0) throw new Error(`Review ${id} not found or already actioned`);
  const review = await getById(id, companyId, allTenants);
  await recordDecision(review, { outcome: 'rejected', approvedHs: null, reviewedBy, reviewerId, notes, companyId });
  return review;
}

async function recordDecision(review, { outcome, approvedHs, reviewedBy, reviewerId, notes, companyId }) {
  if (!review || companyId == null) return;
  await db.query(
    `INSERT INTO classification_review_events
       (review_id, company_id, event_type, original_hs, approved_hs, reviewer_id, reviewer_name, reviewer_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [review.id, companyId, outcome, review.ai_hs_code || review.suggested_hs, approvedHs, reviewerId || null, reviewedBy || null, notes || null]
  );
  await db.query(
    `INSERT INTO classification_feedback
       (company_id, review_id, invoice_description, original_ai_hs, approved_hs, original_confidence, reviewer_id, reviewer_reason, outcome)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [companyId, review.id, review.description, review.ai_hs_code || review.suggested_hs, approvedHs, review.confidence, reviewerId || null, notes || null, outcome]
  );
}

async function getEvents(id, companyId) {
  const [rows] = await db.query(
    `SELECT event_type, original_hs, approved_hs, reviewer_name, reviewer_reason, created_at
     FROM classification_review_events WHERE review_id = ? AND company_id = ? ORDER BY created_at ASC`,
    [id, companyId]
  );
  return rows;
}

// ── Read ──────────────────────────────────────────────────────────────────────

async function getById(id, companyId, allTenants) {
  assertScope(companyId, allTenants);
  // companyId guard: when provided, only return the row if it belongs to this tenant
  const companyClause = companyId != null ? ' AND company_id = ?' : '';
  const params = companyId != null ? [id, companyId] : [id];
  const [rows] = await db.query(
    `SELECT * FROM classification_reviews WHERE id = ?${companyClause}`,
    params
  );
  return rows[0] ? parseRow(rows[0]) : null;
}

async function getPending({ limit = 50, offset = 0, status, companyId, allTenants } = {}) {
  assertScope(companyId, allTenants);
  const VALID = ['pending_warning', 'pending_review'];
  const filter = status
    ? [status].filter(s => VALID.includes(s))
    : VALID;

  const placeholders = filter.map(() => '?').join(',');
  // Tenant isolation: legacy rows without a verified owner are intentionally hidden.
  const companyClause = companyId != null
    ? ' AND company_id = ?'
    : '';
  const params = [...filter, ...(companyId != null ? [companyId] : []), limit, offset];

  const [rows] = await db.query(
    `SELECT id, description, suggested_hs, confidence, all_predictions, status, created_at
     FROM classification_reviews
     WHERE status IN (${placeholders})${companyClause}
     ORDER BY
       FIELD(status, 'pending_review', 'pending_warning'),
       created_at ASC
     LIMIT ? OFFSET ?`,
    params
  );
  return rows.map(parseRow);
}

async function getStats(companyId, allTenants) {
  assertScope(companyId, allTenants);
  const companyClause = companyId != null
    ? 'WHERE company_id = ?'
    : '';
  const params = companyId != null ? [companyId] : [];

  const [rows] = await db.query(
    `SELECT status, COUNT(*) AS cnt FROM classification_reviews ${companyClause} GROUP BY status`,
    params
  );

  const counts = { auto_approved: 0, pending_warning: 0, pending_review: 0, approved: 0, rejected: 0 };
  for (const r of rows) counts[r.status] = Number(r.cnt);
  const total = Object.values(counts).reduce((s, n) => s + n, 0);

  // Accuracy: (auto_approved + manually_approved_where_hs_matched) / all_resolved
  const [accRows] = await db.query(
    `SELECT
       COUNT(CASE WHEN status = 'auto_approved'                              THEN 1 END) AS auto_ct,
       COUNT(CASE WHEN status = 'approved' AND approved_hs = suggested_hs   THEN 1 END) AS match_ct,
       COUNT(CASE WHEN status IN ('auto_approved','approved')                THEN 1 END) AS total_resolved
     FROM classification_reviews ${companyClause}`,
    params
  );
  const a = accRows[0];
  const resolved    = Number(a.total_resolved);
  const correctHits = Number(a.auto_ct) + Number(a.match_ct);
  const accuracy    = resolved > 0 ? Number((correctHits / resolved * 100).toFixed(1)) : null;

  return { ...counts, total, accuracy };
}

// All reviews with optional status/search filter — used by admin review center
async function getAll({ limit = 50, offset = 0, status, search, companyId, allTenants } = {}) {
  assertScope(companyId, allTenants);
  const params = [];
  // Tenant isolation: legacy rows without a verified owner are intentionally hidden.
  let where = companyId != null
    ? 'WHERE company_id = ?'
    : 'WHERE 1=1';
  if (companyId != null) params.push(companyId);
  if (status) { where += ' AND status = ?'; params.push(status); }
  if (search) { where += ' AND (description LIKE ? OR suggested_hs LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }

  const [rows] = await db.query(
    `SELECT id, description, suggested_hs, confidence, all_predictions,
            approved_hs, reviewed_by, reviewed_at, review_date, status, notes,
            reasons, ai_hs_code, created_at
     FROM classification_reviews ${where}
     ORDER BY
       FIELD(status,'pending_review','pending_warning','approved','auto_approved','rejected'),
       created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM classification_reviews ${where}`,
    params
  );
  return { items: rows.map(parseRow), total: Number(total), limit, offset };
}

// All approved/auto-approved rows — used by the learning engine
// No company filter: learning should benefit from all approved classifications
async function getApprovedReviews() {
  const [rows] = await db.query(
    `SELECT description, approved_hs, confidence
     FROM classification_reviews
     WHERE status IN ('auto_approved','approved') AND approved_hs IS NOT NULL`
  );
  return rows;
}

// Threshold-filtered learning patterns from classification_feedback.
// Returns only patterns where at least minApprovals independent feedback records
// (outcome = 'approved' or 'changed') exist for the same (description, approved_hs) pair.
// This enforces the controlled learning gate: a single reviewer cannot corrupt future classification.
async function getEligibleLearningPatterns(minApprovals) {
  const threshold = Math.max(1, parseInt(minApprovals) || 3);
  const [rows] = await db.query(
    `SELECT
       cf.invoice_description AS description,
       cf.approved_hs,
       AVG(cr.confidence)     AS confidence,
       COUNT(*)               AS approval_count
     FROM classification_feedback cf
     JOIN classification_reviews cr ON cr.id = cf.review_id
     WHERE cf.outcome IN ('approved', 'changed')
       AND cf.approved_hs IS NOT NULL
       AND cf.approved_hs != ''
     GROUP BY cf.invoice_description, cf.approved_hs
     HAVING COUNT(*) >= ?`,
    [threshold]
  );
  return rows;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function parseRow(row) {
  if (row.all_predictions && typeof row.all_predictions === 'string') {
    try { row.all_predictions = JSON.parse(row.all_predictions); } catch {}
  }
  if (row.reasons && typeof row.reasons === 'string') {
    try { row.reasons = JSON.parse(row.reasons); } catch {
      // keep as raw string if not valid JSON
    }
  }
  return row;
}

module.exports = { initTable, insertReview, approve, reject, getById, getEvents, getPending, getAll, getStats, getApprovedReviews, getEligibleLearningPatterns };
