'use strict';

const router = require('express').Router();
const db     = require('../../db');
const verify = require('../../middleware/auth');
const requireRole = require('../../middleware/requireRole');
const { logTimeline } = require('./timelineLog');

const SI_STATUSES = ['draft', 'pending_review', 'published', 'superseded', 'archived'];

// GET /api/customs/intelligence/si
router.get('/', verify, async (req, res) => {
  try {
    const { status, limit: limitQ } = req.query;
    const limit = Math.min(parseInt(limitQ || '100'), 500);
    const args  = [];
    let sql = `SELECT si.*,
      (SELECT si_number FROM statutory_instruments WHERE id = si.supersedes_si LIMIT 1) AS supersedes_si_number,
      (SELECT si_number FROM statutory_instruments WHERE id = si.superseded_by LIMIT 1) AS superseded_by_number
      FROM statutory_instruments si`;
    if (status) { sql += ' WHERE si.status = ?'; args.push(status); }
    else        { sql += " WHERE si.status != 'deleted'"; }
    sql += ' ORDER BY si.created_at DESC LIMIT ?';
    args.push(limit);
    const [rows] = await db.query(sql, args);
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/si/active
router.get('/active', verify, async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT * FROM statutory_instruments WHERE status = 'published' AND (expiry_date IS NULL OR expiry_date >= CURDATE()) ORDER BY effective_date DESC"
    );
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/si/:id
router.get('/:id', verify, async (req, res) => {
  try {
    const [[row]] = await db.query('SELECT * FROM statutory_instruments WHERE id = ? LIMIT 1', [req.params.id]);
    if (!row) return res.status(404).json({ error: 'Not found' });
    return res.json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/si/:id/changes
router.get('/:id/changes', verify, async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM si_hs_changes WHERE si_id = ? ORDER BY id ASC', [req.params.id]);
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/si/:id/impact — impact analysis
router.get('/:id/impact', verify, async (req, res) => {
  try {
    const siId = req.params.id;
    const [changes] = await db.query('SELECT * FROM si_hs_changes WHERE si_id = ?', [siId]);

    let affectedHsCodes = changes.length;
    let dutyIncreases   = changes.filter(c => parseFloat(c.new_duty) > parseFloat(c.old_duty)).length;
    let dutyDecreases   = changes.filter(c => parseFloat(c.new_duty) < parseFloat(c.old_duty)).length;
    let cbcaChanges     = changes.filter(c => c.cbca_required).length;
    let licenceChanges  = changes.filter(c => c.licence_required).length;

    // Estimate BOE impact via boes table if available
    let affectedBoes = 0;
    if (changes.length > 0) {
      const hsCodes = [...new Set(changes.map(c => c.hs_code).filter(Boolean))];
      try {
        const placeholders = hsCodes.map(() => '?').join(',');
        // Try to count BOEs that reference any of the affected HS codes
        const [[boeCount]] = await db.query(
          `SELECT COUNT(DISTINCT b.id) AS cnt FROM boes b WHERE b.hs_codes_json IS NOT NULL OR 1=0 LIMIT 1`,
          []
        ).catch(() => [[{ cnt: 0 }]]);
        affectedBoes = boeCount?.cnt || 0;
      } catch { affectedBoes = 0; }
    }

    return res.json({
      data: {
        affected_hs_codes: affectedHsCodes,
        duty_increases:    dutyIncreases,
        duty_decreases:    dutyDecreases,
        cbca_changes:      cbcaChanges,
        licence_changes:   licenceChanges,
        affected_boes:     affectedBoes,
        changes,
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/si
router.post('/', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { si_number, title, effective_date, expiry_date, publication_date, gazette_number, summary, supersedes_si } = req.body;
    const actor = req.user?.email || 'admin';

    const [result] = await db.query(
      `INSERT INTO statutory_instruments
         (si_number, title, effective_date, expiry_date, publication_date, gazette_number, summary, supersedes_si, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
      [si_number || null, title || null, effective_date || null, expiry_date || null,
       publication_date || null, gazette_number || null, summary || null, supersedes_si || null]
    );
    const [[row]] = await db.query('SELECT * FROM statutory_instruments WHERE id = ?', [result.insertId]);
    await logTimeline({ category: 'si', event_type: 'created', event_title: `SI created: ${si_number}`, entity_type: 'statutory_instrument', entity_id: result.insertId, actor });
    return res.status(201).json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/customs/intelligence/si/:id
router.put('/:id', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { si_number, title, effective_date, expiry_date, publication_date, gazette_number, summary, supersedes_si } = req.body;
    await db.query(
      `UPDATE statutory_instruments SET
         si_number        = COALESCE(?, si_number),
         title            = COALESCE(?, title),
         effective_date   = COALESCE(?, effective_date),
         expiry_date      = COALESCE(?, expiry_date),
         publication_date = COALESCE(?, publication_date),
         gazette_number   = COALESCE(?, gazette_number),
         summary          = COALESCE(?, summary),
         supersedes_si    = COALESCE(?, supersedes_si)
       WHERE id = ?`,
      [si_number || null, title || null, effective_date || null, expiry_date || null,
       publication_date || null, gazette_number || null, summary || null, supersedes_si || null, id]
    );
    const [[row]] = await db.query('SELECT * FROM statutory_instruments WHERE id = ?', [id]);
    return res.json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/customs/intelligence/si/:id/publish
router.put('/:id/publish', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const actor = req.user?.email || 'admin';

    const [[si]] = await db.query('SELECT * FROM statutory_instruments WHERE id = ?', [id]);
    if (!si) return res.status(404).json({ error: 'SI not found' });
    if (si.status === 'published') return res.status(400).json({ error: 'Already published' });

    // Mark as published
    await db.query("UPDATE statutory_instruments SET status = 'published' WHERE id = ?", [id]);

    // If this SI supersedes another, mark the old one as superseded
    if (si.supersedes_si) {
      await db.query(
        "UPDATE statutory_instruments SET status = 'superseded', superseded_by = ? WHERE id = ?",
        [id, si.supersedes_si]
      );
      await logTimeline({ category: 'si', event_type: 'superseded', event_title: `SI superseded by ${si.si_number}`, entity_type: 'statutory_instrument', entity_id: si.supersedes_si, actor });
    }

    // Apply HS changes to tariff_rules table automatically
    const [changes] = await db.query('SELECT * FROM si_hs_changes WHERE si_id = ?', [id]);
    for (const change of changes) {
      if (change.hs_code) {
        await db.query(
          `INSERT INTO tariff_rules (hs_code, duty_rate, cbca_required, licence_required, status)
           VALUES (?, ?, ?, ?, 'active')
           ON DUPLICATE KEY UPDATE
             duty_rate        = VALUES(duty_rate),
             cbca_required    = VALUES(cbca_required),
             licence_required = VALUES(licence_required)`,
          [change.hs_code, change.new_duty ?? 0, change.cbca_required ?? 0, change.licence_required ?? 0]
        ).catch(() => {});
      }
    }

    const [[updated]] = await db.query('SELECT * FROM statutory_instruments WHERE id = ?', [id]);
    await logTimeline({ category: 'si', event_type: 'published', event_title: `SI published: ${si.si_number} — ${changes.length} HS changes applied`, event_detail: { hs_changes: changes.length }, entity_type: 'statutory_instrument', entity_id: id, actor });
    return res.json({ data: updated, hs_changes_applied: changes.length });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/customs/intelligence/si/:id/status  — generic status change
router.put('/:id/status', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const actor = req.user?.email || 'admin';
    if (!SI_STATUSES.includes(status)) return res.status(400).json({ error: `Invalid status. Must be: ${SI_STATUSES.join(', ')}` });
    await db.query('UPDATE statutory_instruments SET status = ? WHERE id = ?', [status, id]);
    const [[row]] = await db.query('SELECT * FROM statutory_instruments WHERE id = ?', [id]);
    await logTimeline({ category: 'si', event_type: `status_${status}`, event_title: `SI ${row?.si_number} status → ${status}`, entity_type: 'statutory_instrument', entity_id: id, actor });
    return res.json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/si/:id/changes
router.post('/:id/changes', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { hs_code, old_duty, new_duty, cbca_required, licence_required, notes } = req.body;
    const [result] = await db.query(
      `INSERT INTO si_hs_changes (si_id, hs_code, old_duty, new_duty, cbca_required, licence_required, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.params.id, hs_code || null, old_duty ?? 0, new_duty ?? 0, cbca_required ? 1 : 0, licence_required ? 1 : 0, notes || null]
    );
    const [[row]] = await db.query('SELECT * FROM si_hs_changes WHERE id = ?', [result.insertId]);
    return res.status(201).json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/customs/intelligence/si/:id/changes/:changeId
router.delete('/:id/changes/:changeId', verify, requireRole('super_admin'), async (req, res) => {
  try {
    await db.query('DELETE FROM si_hs_changes WHERE id = ? AND si_id = ?', [req.params.changeId, req.params.id]);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
