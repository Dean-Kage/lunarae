'use strict';

const router = require('express').Router();
const db     = require('../../db');
const verify = require('../../middleware/auth');
const requireRole = require('../../middleware/requireRole');
const { logTimeline } = require('./timelineLog');

// GET /api/customs/intelligence/knowledge/documents
router.get('/documents', verify, async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT * FROM knowledge_documents ORDER BY created_at DESC'
    );
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/knowledge/documents
router.post('/documents', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { title, document_type, file_path, file_size, parent_document_id } = req.body;
    // Uploader identity always comes from the authenticated session, never from the request body.
    const actor = req.user?.email || req.user?.full_name || `user:${req.user?.id}`;

    // If this is a new version of an existing document, mark old as non-current
    let version_number = 1;
    if (parent_document_id) {
      const [[prev]] = await db.query(
        'SELECT COALESCE(MAX(version_number),0) AS vmax FROM knowledge_documents WHERE id = ? OR parent_document_id = ?',
        [parent_document_id, parent_document_id]
      );
      version_number = (prev?.vmax || 1) + 1;
      await db.query('UPDATE knowledge_documents SET is_current = 0 WHERE id = ? OR parent_document_id = ?', [parent_document_id, parent_document_id]);
    }

    const [result] = await db.query(
      `INSERT INTO knowledge_documents (title, document_type, uploaded_by, file_path, file_size, version_number, parent_document_id, is_current)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [title || null, document_type || null, actor, file_path || null, file_size || 0, version_number, parent_document_id || null]
    );

    const [[row]] = await db.query('SELECT * FROM knowledge_documents WHERE id = ?', [result.insertId]);
    await logTimeline({ category: 'knowledge', event_type: 'uploaded', event_title: `Document uploaded: ${title} (v${version_number})`, entity_type: 'knowledge_document', entity_id: result.insertId, actor });
    return res.status(201).json({ data: row });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/customs/intelligence/knowledge/documents/:id
// Chunks cascade via FK
router.delete('/documents/:id', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id } = req.params;
    await db.query('DELETE FROM knowledge_documents WHERE id = ?', [id]);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/knowledge/documents/:id/chunks
router.get('/documents/:id/chunks', verify, async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT id, chunk_text, chunk_type, chunk_index FROM knowledge_chunks WHERE document_id = ? ORDER BY chunk_index ASC',
      [req.params.id]
    );
    return res.json({ data: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/knowledge/documents/:id/chunks
// Body: { chunks: [{chunk_text, chunk_type, chunk_index}] }
router.post('/documents/:id/chunks', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const { id }     = req.params;
    const { chunks } = req.body;

    if (!Array.isArray(chunks) || chunks.length === 0) {
      return res.status(400).json({ error: 'chunks array is required and must not be empty' });
    }

    // Bulk insert
    const values = chunks.map(c => [id, c.chunk_text || '', c.chunk_type || null, c.chunk_index != null ? c.chunk_index : 0]);
    await db.query(
      'INSERT INTO knowledge_chunks (document_id, chunk_text, chunk_type, chunk_index) VALUES ?',
      [values]
    );

    // Update chunk_count on parent document
    await db.query(
      'UPDATE knowledge_documents SET chunk_count = (SELECT COUNT(*) FROM knowledge_chunks WHERE document_id = ?) WHERE id = ?',
      [id, id]
    );

    return res.status(201).json({ success: true, inserted: chunks.length });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/knowledge/search
// Query: ?q=<query>
// Full-text search against knowledge_chunks.chunk_text, returns top 20 with document title
router.get('/search', verify, async (req, res) => {
  try {
    const q = req.query.q || '';
    if (!q.trim()) return res.status(400).json({ error: 'q query parameter is required' });

    const [rows] = await db.query(
      `SELECT
         kc.id,
         kc.document_id,
         kc.chunk_text,
         kc.chunk_type,
         kc.chunk_index,
         kd.title AS document_title,
         kd.document_type,
         MATCH(kc.chunk_text) AGAINST(? IN NATURAL LANGUAGE MODE) AS relevance
       FROM knowledge_chunks kc
       JOIN knowledge_documents kd ON kd.id = kc.document_id
       WHERE MATCH(kc.chunk_text) AGAINST(? IN NATURAL LANGUAGE MODE)
       ORDER BY relevance DESC
       LIMIT 20`,
      [q, q]
    );

    return res.json({ data: rows, query: q });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/customs/intelligence/knowledge/stats
router.get('/stats', verify, async (req, res) => {
  try {
    const [[counts]] = await db.query(
      `SELECT
         COUNT(DISTINCT kd.id)  AS total_documents,
         COUNT(kc.id)           AS total_chunks
       FROM knowledge_documents kd
       LEFT JOIN knowledge_chunks kc ON kc.document_id = kd.id`
    );

    const [types] = await db.query(
      `SELECT document_type, COUNT(*) AS count
       FROM knowledge_documents
       GROUP BY document_type
       ORDER BY count DESC`
    );

    return res.json({
      data: {
        total_documents: counts.total_documents,
        total_chunks:    counts.total_chunks,
        document_types:  types
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
