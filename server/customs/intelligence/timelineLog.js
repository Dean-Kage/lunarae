'use strict';

let _db = null;
function getDb() {
  if (!_db) { try { _db = require('../../db'); } catch {} }
  return _db;
}

async function logTimeline({ category, event_type, event_title, event_detail, entity_type, entity_id, actor }) {
  const db = getDb();
  if (!db) return;
  try {
    await db.query(
      `INSERT INTO knowledge_timeline (category, event_type, event_title, event_detail, entity_type, entity_id, actor)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        category    || 'general',
        event_type  || 'unknown',
        event_title || null,
        typeof event_detail === 'object' ? JSON.stringify(event_detail) : (event_detail || null),
        entity_type || null,
        entity_id   || null,
        actor       || null,
      ]
    );
  } catch { /* non-blocking — timeline failure must never break the main operation */ }
}

module.exports = { logTimeline };
