'use strict';

const router = require('express').Router();
const db     = require('../../db');
const verify = require('../../middleware/auth');

// GET /api/customs/intelligence/timeline
// Query: ?period=today|week|month|year  &category=tariff|si|learning|knowledge  &actor=
router.get('/', verify, async (req, res) => {
  try {
    const { period, category, actor, limit: limitQ } = req.query;
    const limit = Math.min(parseInt(limitQ || '100'), 500);
    const args  = [];
    const where = [];

    if (period) {
      const map = { today: 'DAY', week: 'WEEK', month: 'MONTH', year: 'YEAR' };
      const interval = map[period] || 'MONTH';
      where.push(`created_at >= DATE_SUB(NOW(), INTERVAL 1 ${interval})`);
    }
    if (category) { where.push('category = ?'); args.push(category); }
    if (actor)    { where.push('actor LIKE ?');  args.push(`%${actor}%`); }

    const sql = `SELECT * FROM knowledge_timeline ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT ?`;
    args.push(limit);
    const [rows] = await db.query(sql, args);
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/timeline/categories
router.get('/categories', verify, async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT category, COUNT(*) AS count FROM knowledge_timeline GROUP BY category ORDER BY count DESC'
    );
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
