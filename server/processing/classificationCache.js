'use strict';

const crypto = require('crypto');
const db     = require('../db');

// L1: in-process LRU-style cache (capped at 5000 entries to bound memory)
const L1     = new Map();
const L1_MAX = 5000;

function normalizeDesc(desc) {
  return String(desc)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hashDesc(normalized) {
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function evictL1() {
  if (L1.size >= L1_MAX) L1.delete(L1.keys().next().value);
}

/*
 * The cache stores the classification DECISION only (HS code, confidence, source),
 * scoped to one company. Rates, VAT, excise, surtax and controls are never served from
 * here: the caller always looks them up fresh for the cached code and the line's own
 * value (D1/D9, 2026-12-10). Rows written before this change used an unscoped key and
 * are simply no longer matched.
 */
const scopeKey = (norm, companyId) => `c${companyId != null ? companyId : 0}|${norm}`;

async function getCache(description, companyId) {
  const norm = normalizeDesc(description);
  const hash = hashDesc(scopeKey(norm, companyId));

  // L1 hit
  if (L1.has(hash)) return L1.get(hash);

  // L2 hit (MySQL)
  try {
    const [rows] = await db.query(
      'SELECT * FROM classification_cache WHERE desc_hash = ? LIMIT 1',
      [hash]
    );
    if (rows.length) {
      const row = rows[0];
      const entry = {
        hs_code:          row.hs_code,
        confidence:       parseFloat(row.confidence),
        source:           row.source,
      };
      evictL1();
      L1.set(hash, entry);
      db.query('UPDATE classification_cache SET hit_count = hit_count + 1 WHERE desc_hash = ?', [hash]).catch(() => {});
      return entry;
    }
  } catch {}
  return null;
}

async function setCache(description, data, companyId) {
  const norm  = normalizeDesc(description);
  const hash  = hashDesc(scopeKey(norm, companyId));
  const entry = {
    hs_code:          data.hs_code          || null,
    confidence:       data.confidence        ?? 0,
    source:           data.source            || 'engine',
  };

  evictL1();
  L1.set(hash, entry);

  try {
    await db.query(
      `INSERT INTO classification_cache
         (desc_hash, desc_normalized, hs_code, duty_rate, cbca_required, licence_required, confidence, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         hs_code          = VALUES(hs_code),
         duty_rate        = VALUES(duty_rate),
         cbca_required    = VALUES(cbca_required),
         licence_required = VALUES(licence_required),
         confidence       = VALUES(confidence),
         source           = VALUES(source),
         hit_count        = hit_count + 1`,
      [
        hash,
        norm.slice(0, 500),
        entry.hs_code,
        null,   // duty_rate: rates are never cached
        0,      // cbca_required: controls are never cached
        0,      // licence_required
        entry.confidence,
        entry.source,
      ]
    );
  } catch {}
}

async function getCacheStats() {
  try {
    const [[stats]] = await db.query(
      `SELECT
         COUNT(*)                                              AS total_entries,
         SUM(hit_count)                                        AS total_hits,
         AVG(confidence)                                       AS avg_confidence,
         SUM(CASE WHEN source='kb'      THEN 1 ELSE 0 END)   AS kb_entries,
         SUM(CASE WHEN source='engine'  THEN 1 ELSE 0 END)   AS engine_entries,
         SUM(CASE WHEN source='learned' THEN 1 ELSE 0 END)   AS learned_entries,
         SUM(CASE WHEN source='ai'      THEN 1 ELSE 0 END)   AS ai_entries
       FROM classification_cache`
    );
    return { ...stats, l1_size: L1.size };
  } catch {
    return { total_entries: 0, l1_size: L1.size };
  }
}

module.exports = { getCache, setCache, getCacheStats, normalizeDesc };
