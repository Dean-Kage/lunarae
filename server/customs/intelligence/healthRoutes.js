'use strict';

const router = require('express').Router();
const db     = require('../../db');
const verify = require('../../middleware/auth');
const requireRole = require('../../middleware/requireRole');
const { runIntelligenceInstall, verifySelfHeal, REQUIRED_TABLES } = require('./installer');

const COUNT_TABLES = [
  'learned_classifications',
  'statutory_instruments',
  'tariff_rules',
  'tariff_history',
  'tariff_versions',
  'licence_rules',
  'cbca_rules',
  'knowledge_documents',
  'knowledge_chunks',
  'knowledge_timeline',
  'classification_feedback',
  'classification_training',
  'classification_patterns',
];

const REQUIRED_FULLTEXT = [
  { table: 'learned_classifications', index: 'ft_lc_pattern' },
  { table: 'knowledge_chunks',        index: 'ft_kc_text'    },
  { table: 'classification_training', index: 'ft_ct_desc'    },
];

async function safeCount(table) {
  try {
    const [[r]] = await db.query(`SELECT COUNT(*) AS n FROM \`${table}\``);
    return Number(r.n);
  } catch { return null; }
}

async function getInstalledVersion() {
  try {
    const [[r]] = await db.query(
      "SELECT version FROM system_versions WHERE module = 'intelligence' ORDER BY installed_at DESC LIMIT 1"
    );
    return r?.version || null;
  } catch { return null; }
}

async function checkMissingIndexes(presentSet) {
  const missing = [];
  try {
    const [rows] = await db.query(`
      SELECT TABLE_NAME, INDEX_NAME
      FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
      AND (INDEX_NAME LIKE 'ft_%' OR INDEX_NAME LIKE 'idx_%' OR INDEX_NAME LIKE 'uk_%')
    `);
    const existing = new Set(rows.map(r => `${r.TABLE_NAME}.${r.INDEX_NAME}`));
    for (const { table, index } of REQUIRED_FULLTEXT) {
      if (presentSet.has(table) && !existing.has(`${table}.${index}`)) {
        missing.push(`${table}.${index}`);
      }
    }
  } catch { /* non-fatal */ }
  return missing;
}

// GET /api/customs/intelligence/health
router.get('/', verify, async (req, res) => {
  try {
    const t0 = Date.now();
    const { present, missing } = await verifySelfHeal();
    const presentSet = new Set(present);

    const [version, missingIndexes] = await Promise.all([
      getInstalledVersion(),
      checkMissingIndexes(presentSet),
    ]);

    const counts = {};
    await Promise.all(
      COUNT_TABLES
        .filter(t => presentSet.has(t))
        .map(async t => { counts[t] = await safeCount(t); })
    );

    const status =
      missing.length === 0 && missingIndexes.length === 0 ? 'GREEN' :
      missing.length === 0                                 ? 'YELLOW' :
      missing.length >= Math.ceil(REQUIRED_TABLES.length / 2) ? 'RED' : 'YELLOW';

    return res.json({
      status,
      version:          version || 'not installed',
      total_required:   REQUIRED_TABLES.length,
      total_present:    present.length,
      installed_tables: present,
      missing_tables:   missing,
      missing_indexes:  missingIndexes,
      counts,
      checked_at:       new Date().toISOString(),
      check_ms:         Date.now() - t0,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/customs/intelligence/health/repair
router.post('/repair', verify, requireRole('super_admin'), async (req, res) => {
  try {
    const result = await runIntelligenceInstall();
    const { present, missing } = await verifySelfHeal();
    return res.json({
      success:               true,
      tables_now_present:    present.length,
      tables_still_missing:  missing,
      install_report:        result,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
