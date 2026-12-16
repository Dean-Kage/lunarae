'use strict';

const router = require('express').Router();
const db     = require('../../db');
const verify = require('../../middleware/auth');
const requireRole = require('../../middleware/requireRole');
const { logTimeline } = require('./timelineLog');

// GET /api/customs/intelligence/licences
// Query: ?hs_code=&status=active
router.get('/', verify, async (req, res) => {
  try {
    const hs_code = req.query.hs_code || null;
    const status  = req.query.status  || null;

    let sql    = 'SELECT * FROM licence_rules WHERE 1=1';
    const args = [];

    if (status) {
      sql += ' AND status = ?';
      args.push(status);
    }

    if (hs_code) {
      sql += ' AND hs_code = ?';
      args.push(hs_code);
    }

    sql += ' ORDER BY hs_code ASC, id ASC';
    const [rows] = await db.query(sql, args);
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/licences
router.post('/', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { hs_code, licence_name, issuing_authority, required, notes } = req.body;

    const [result] = await db.query(
      `INSERT INTO licence_rules
         (hs_code, licence_name, issuing_authority, required, notes)
       VALUES (?, ?, ?, ?, ?)`,
      [
        hs_code            || null,
        licence_name       || null,
        issuing_authority  || null,
        required != null ? (required ? 1 : 0) : 1,
        notes              || null
      ]
    );

    const [[row]] = await db.query(
      'SELECT * FROM licence_rules WHERE id = ?',
      [result.insertId]
    );

    return res.status(201).json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/customs/intelligence/licences/:id
router.put('/:id', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { hs_code, licence_name, issuing_authority, required, notes, status } = req.body;

    await db.query(
      `UPDATE licence_rules
       SET hs_code           = COALESCE(?, hs_code),
           licence_name      = COALESCE(?, licence_name),
           issuing_authority = COALESCE(?, issuing_authority),
           required          = COALESCE(?, required),
           notes             = COALESCE(?, notes),
           status            = COALESCE(?, status)
       WHERE id = ?`,
      [
        hs_code           || null,
        licence_name      || null,
        issuing_authority || null,
        required != null ? (required ? 1 : 0) : null,
        notes             || null,
        status            || null,
        id
      ]
    );

    const [[row]] = await db.query(
      'SELECT * FROM licence_rules WHERE id = ?',
      [id]
    );

    if (!row) return res.status(404).json({ error: 'Licence rule not found' });
    return res.json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/customs/intelligence/licences/:id  (soft delete)
router.delete('/:id', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    await db.query(
      "UPDATE licence_rules SET status = 'deleted' WHERE id = ?",
      [id]
    );
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
