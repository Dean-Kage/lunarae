'use strict';

const router = require('express').Router();
const db     = require('../../db');
const verify = require('../../middleware/auth');

async function safeQuery(sql, args) {
  try { const [r] = await db.query(sql, args || []); return r; }
  catch (err) { console.warn('[audit] query failed:', err.message); return []; }
}

// GET /api/customs/intelligence/audit/summary
router.get('/summary', verify, async (req, res) => {
  try {
    const rows = await safeQuery(`
      SELECT
        COUNT(*)                             AS total_reviews,
        SUM(status = 'approved')             AS approved,
        SUM(status = 'rejected')             AS rejected,
        SUM(status = 'pending')              AS pending_reviews,
        ROUND(AVG(TIMESTAMPDIFF(MINUTE, created_at, updated_at)), 1) AS avg_review_minutes
      FROM review_classifications
    `);
    const t = rows[0] || {};
    const total   = Number(t.total_reviews  || 0);
    const approved = Number(t.approved      || 0);
    return res.json({ data: {
      total_reviews:     total,
      approved,
      rejected:          Number(t.rejected        || 0),
      pending_reviews:   Number(t.pending_reviews || 0),
      accuracy_pct:      total > 0 ? Math.round((approved / total) * 10000) / 100 : 0,
      avg_review_minutes: Number(t.avg_review_minutes || 0),
    }});
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/audit/growth?period=30d|90d|12m
router.get('/growth', verify, async (req, res) => {
  try {
    const period = req.query.period || '30d';
    const { groupBy, dateFilter } = {
      '12m': { groupBy: "DATE_FORMAT(created_at,'%Y-%u')", dateFilter: 'created_at >= DATE_SUB(NOW(),INTERVAL 12 MONTH)' },
      '90d': { groupBy: "DATE_FORMAT(created_at,'%Y-%u')", dateFilter: 'created_at >= DATE_SUB(NOW(),INTERVAL 90 DAY)' },
    }[period] || { groupBy: 'DATE(created_at)', dateFilter: 'created_at >= DATE_SUB(NOW(),INTERVAL 30 DAY)' };

    const rows = await safeQuery(
      `SELECT ${groupBy} AS label, COUNT(*) AS count FROM review_classifications WHERE ${dateFilter} GROUP BY label ORDER BY label ASC`
    );
    return res.json({ data: rows, period });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/audit/top-corrections
router.get('/top-corrections', verify, async (req, res) => {
  try {
    const rows = await safeQuery(`
      SELECT approved_hs AS hs_code, COUNT(*) AS correction_count
      FROM review_classifications WHERE status='approved' AND approved_hs IS NOT NULL
      GROUP BY approved_hs ORDER BY correction_count DESC LIMIT 20
    `);
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/audit/confidence-distribution
router.get('/confidence-distribution', verify, async (req, res) => {
  try {
    const rows = await safeQuery(`
      SELECT
        SUM(confidence < 55)                  AS tier_none,
        SUM(confidence >= 55 AND confidence < 65) AS tier_55,
        SUM(confidence >= 65 AND confidence < 72) AS tier_65,
        SUM(confidence >= 72 AND confidence < 80) AS tier_72,
        SUM(confidence >= 80 AND confidence < 90) AS tier_80,
        SUM(confidence >= 90 AND confidence < 99) AS tier_90,
        SUM(confidence >= 99)                 AS tier_99
      FROM learned_classifications WHERE status != 'deleted'
    `);
    return res.json({ data: rows[0] || {} });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/audit/active-reviewers
router.get('/active-reviewers', verify, async (req, res) => {
  try {
    const rows = await safeQuery(`
      SELECT reviewed_by AS reviewer, COUNT(*) AS review_count,
             SUM(status='approved') AS approved,
             ROUND(AVG(TIMESTAMPDIFF(MINUTE,created_at,updated_at)),1) AS avg_minutes
      FROM review_classifications
      WHERE reviewed_by IS NOT NULL AND created_at >= DATE_SUB(NOW(),INTERVAL 30 DAY)
      GROUP BY reviewed_by ORDER BY review_count DESC LIMIT 10
    `);
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/audit/corrections-by-month
router.get('/corrections-by-month', verify, async (req, res) => {
  try {
    const rows = await safeQuery(`
      SELECT DATE_FORMAT(created_at,'%Y-%m') AS month, COUNT(*) AS corrections
      FROM review_classifications WHERE status='approved' AND created_at >= DATE_SUB(NOW(),INTERVAL 12 MONTH)
      GROUP BY month ORDER BY month ASC
    `);
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/audit/learning-stats
router.get('/learning-stats', verify, async (req, res) => {
  try {
    const [lc] = await safeQuery(`
      SELECT
        COUNT(*)                             AS total_rules,
        SUM(status='active')                 AS active,
        SUM(status='promoted')               AS promoted,
        ROUND(AVG(confidence),1)             AS avg_confidence,
        SUM(times_applied)                   AS total_applied,
        SUM(approval_count)                  AS total_approvals,
        SUM(rejection_count)                 AS total_rejections
      FROM learned_classifications WHERE status != 'deleted'
    `);
    return res.json({ data: lc[0] || {} });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
