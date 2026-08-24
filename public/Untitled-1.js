/**
 * server/ingestion/ingestionRoutes.js
 * 
 * Express routes for the new Universal Document Ingestion Engine.
 * Mounted at /api/ingestion
 */
const express = require('express');
const router = express.Router();

// POST /api/ingestion/upload
router.post('/upload', (req, res) => {
  res.status(501).json({ error: 'Not Implemented' });
});

module.exports = router;
