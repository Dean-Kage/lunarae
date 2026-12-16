'use strict';

const router = require('express').Router();
const db     = require('../../db');
const verify = require('../../middleware/auth');
const requireRole = require('../../middleware/requireRole');
const { logTimeline } = require('./timelineLog');

// Adaptive confidence formula — matches spec table
function adaptiveConfidence(approvalCount, rejectionCount) {
  const net = Math.max(0, (approvalCount || 1) - Math.floor((rejectionCount || 0) / 2));
  if (net >= 20) return 99;
  if (net >= 10) return 90;
  if (net >= 5)  return 80;
  if (net >= 3)  return 72;
  if (net >= 2)  return 65;
  return 55;
}

// GET /api/customs/intelligence/learning
router.get('/', verify, async (req, res) => {
  try {
    const { status, page, limit: limitQ } = req.query;
    const lim    = Math.min(parseInt(limitQ || '50'), 200);
    const offset = (Math.max(1, parseInt(page || '1')) - 1) * lim;
    const args   = [];
    let sql = 'SELECT * FROM learned_classifications';
    if (status && status !== 'all') { sql += ' WHERE status = ?'; args.push(status); }
    else { sql += " WHERE status != 'deleted'"; }
    sql += ' ORDER BY confidence DESC, approval_count DESC LIMIT ? OFFSET ?';
    args.push(lim, offset);
    const [rows] = await db.query(sql, args);
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/learning/stats
router.get('/stats', verify, async (req, res) => {
  try {
    const [[stats]] = await db.query(`
      SELECT
        COUNT(*)                          AS total,
        SUM(status='active')              AS active,
        SUM(status='promoted')            AS promoted,
        ROUND(AVG(confidence),2)          AS avg_confidence,
        SUM(times_applied)                AS total_applied,
        MAX(last_used_at)                 AS last_activity
      FROM learned_classifications
      WHERE status != 'deleted'
    `);
    return res.json({ data: stats });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/learning
router.post('/', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { description_pattern, hs_code, notes } = req.body;
    const actor = req.user?.email || 'admin';
    const confidence = adaptiveConfidence(1, 0);

    const [result] = await db.query(
      `INSERT INTO learned_classifications (description_pattern, hs_code, confidence, approval_count, approved_by, notes)
       VALUES (?, ?, ?, 1, ?, ?)`,
      [description_pattern || null, hs_code || null, confidence, actor, notes || null]
    );
    const [[row]] = await db.query('SELECT * FROM learned_classifications WHERE id = ?', [result.insertId]);
    await logTimeline({ category: 'learning', event_type: 'created', event_title: `Rule learned: "${description_pattern}" → ${hs_code}`, entity_type: 'learned_classification', entity_id: result.insertId, actor });
    return res.status(201).json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/customs/intelligence/learning/:id
router.put('/:id', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { status, hs_code, notes } = req.body;
    const actor = req.user?.email || 'admin';

    await db.query(
      `UPDATE learned_classifications SET
         status  = COALESCE(?, status),
         hs_code = COALESCE(?, hs_code),
         notes   = COALESCE(?, notes)
       WHERE id = ?`,
      [status || null, hs_code || null, notes || null, id]
    );
    const [[row]] = await db.query('SELECT * FROM learned_classifications WHERE id = ?', [id]);
    if (!row) return res.status(404).json({ error: 'Not found' });
    await logTimeline({ category: 'learning', event_type: 'updated', event_title: `Rule updated: ID ${id}`, entity_type: 'learned_classification', entity_id: id, actor });
    return res.json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/customs/intelligence/learning/:id
router.delete('/:id', verify, requireRole('super_admin'), async (req, res) => {
  try {
    await db.query("UPDATE learned_classifications SET status = 'deleted' WHERE id = ?", [req.params.id]);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/learning/:id/promote
router.post('/:id/promote', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const actor = req.user?.email || 'admin';

    const [[row]] = await db.query('SELECT * FROM learned_classifications WHERE id = ?', [id]);
    if (!row) return res.status(404).json({ error: 'Not found' });

    const newApprovals  = (row.approval_count || 1) + 1;
    const newConfidence = adaptiveConfidence(newApprovals, row.rejection_count || 0);

    await db.query(
      "UPDATE learned_classifications SET status='promoted', approval_count=?, confidence=? WHERE id=?",
      [newApprovals, newConfidence, id]
    );
    const [[updated]] = await db.query('SELECT * FROM learned_classifications WHERE id = ?', [id]);
    await logTimeline({ category: 'learning', event_type: 'promoted', event_title: `Rule promoted: "${row.description_pattern}" → ${row.hs_code} (${newConfidence}% confidence)`, entity_type: 'learned_classification', entity_id: id, actor });
    return res.json({ data: updated });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/learning/:id/approve  — increment approvals, recalculate confidence
router.post('/:id/approve', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const actor = req.user?.email || 'admin';
    const [[row]] = await db.query('SELECT * FROM learned_classifications WHERE id = ?', [id]);
    if (!row) return res.status(404).json({ error: 'Not found' });

    const newApprovals  = (row.approval_count || 0) + 1;
    const newConfidence = adaptiveConfidence(newApprovals, row.rejection_count || 0);

    await db.query(
      'UPDATE learned_classifications SET approval_count=?, confidence=?, times_applied=times_applied+1, last_used_at=NOW() WHERE id=?',
      [newApprovals, newConfidence, id]
    );
    const [[updated]] = await db.query('SELECT * FROM learned_classifications WHERE id = ?', [id]);
    await logTimeline({ category: 'learning', event_type: 'approved', event_title: `Rule approved (${newApprovals}x): confidence now ${newConfidence}%`, entity_type: 'learned_classification', entity_id: id, actor });
    return res.json({ data: updated });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/learning/:id/reject
router.post('/:id/reject', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const actor = req.user?.email || 'admin';
    const [[row]] = await db.query('SELECT * FROM learned_classifications WHERE id = ?', [id]);
    if (!row) return res.status(404).json({ error: 'Not found' });

    const newRejections = (row.rejection_count || 0) + 1;
    const newConfidence = adaptiveConfidence(row.approval_count || 1, newRejections);

    await db.query(
      'UPDATE learned_classifications SET rejection_count=?, confidence=? WHERE id=?',
      [newRejections, newConfidence, id]
    );
    await logTimeline({ category: 'learning', event_type: 'rejected', event_title: `Rule rejected: confidence now ${newConfidence}%`, entity_type: 'learned_classification', entity_id: id, actor });
    return res.json({ success: true, confidence: newConfidence });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
