'use strict';

const fs   = require('fs');
const path = require('path');
const db   = require('../../db');

const INSTALL_FILE = path.join(__dirname, 'install.sql');

const REQUIRED_TABLES = [
  'learned_classifications',
  'classification_feedback',
  'classification_training',
  'classification_patterns',
  'statutory_instruments',
  'si_hs_changes',
  'tariff_rules',
  'tariff_history',
  'tariff_versions',
  'licence_rules',
  'cbca_rules',
  'knowledge_documents',
  'knowledge_chunks',
  'knowledge_embeddings',
  'knowledge_timeline',
  'system_versions',
];

function parseSqlStatements(sql) {
  return sql
    .replace(/--[^\n]*/g, '')         // strip line comments
    .replace(/\/\*[\s\S]*?\*\//g, '') // strip block comments
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0);
}

async function runSqlFile(filePath, label) {
  const t0 = Date.now();
  const report = {
    executed:      0,
    skipped:       0,
    errors:        0,
    ms:            0,
    tablesCreated: [],
    indexesCreated: [],
    warnings:      [],
  };

  let sql;
  try {
    sql = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    console.warn(`⚠  [${label}] File not found: ${filePath}`);
    return report;
  }

  const stmts = parseSqlStatements(sql);

  for (const stmt of stmts) {
    if (!stmt) continue;
    try {
      await db.query(stmt);
      report.executed++;

      const upper = stmt.trimStart().toUpperCase();
      if (upper.startsWith('CREATE TABLE')) {
        const m = stmt.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?(\w+)`?/i);
        if (m) report.tablesCreated.push(m[1]);
      } else if (upper.startsWith('CREATE') && (upper.includes(' INDEX ') || upper.includes(' FULLTEXT '))) {
        const m = stmt.match(/CREATE\s+(?:UNIQUE\s+|FULLTEXT\s+)?INDEX\s+`?(\w+)`?/i);
        if (m) report.indexesCreated.push(m[1]);
      }
    } catch (e) {
      // 1050 = table exists  1060 = column exists  1061 = key name exists  1062 = dup entry
      if ([1050, 1060, 1061, 1062].includes(e.errno)) {
        report.skipped++;
        continue;
      }
      const msg = `(${e.errno || e.code}) ${e.message.slice(0, 160)}`;
      report.warnings.push(msg);
      report.errors++;
      console.warn(`⚠  [${label}] ${msg}`);
    }
  }

  report.ms = Date.now() - t0;

  const parts = [
    `${report.executed} executed`,
    `${report.skipped} skipped`,
    ...(report.errors ? [`${report.errors} errors`] : []),
    `${report.ms}ms`,
  ];
  console.log(`✓  [${label}] ${parts.join(', ')}`);
  if (report.tablesCreated.length)  console.log(`   Tables  created : ${report.tablesCreated.join(', ')}`);
  if (report.indexesCreated.length) console.log(`   Indexes created : ${report.indexesCreated.join(', ')}`);
  if (report.warnings.length)       console.log(`   Warnings        : ${report.warnings.length}`);

  return report;
}

async function runIntelligenceInstall() {
  return runSqlFile(INSTALL_FILE, 'Intelligence');
}

async function verifySelfHeal() {
  try {
    const [rows] = await db.query('SHOW TABLES');
    const existing = new Set(rows.map(r => Object.values(r)[0]));
    const missing  = REQUIRED_TABLES.filter(t => !existing.has(t));

    if (missing.length === 0) {
      console.log('✓  Intelligence: all 16 tables verified');
    } else {
      console.warn(`⚠  Intelligence: ${missing.length} table(s) still missing — ${missing.join(', ')}`);
    }

    return {
      present: REQUIRED_TABLES.filter(t => existing.has(t)),
      missing,
    };
  } catch (e) {
    console.error('⚠  Intelligence: verifySelfHeal error:', e.message);
    return { present: [], missing: REQUIRED_TABLES };
  }
}

module.exports = { runSqlFile, runIntelligenceInstall, verifySelfHeal, REQUIRED_TABLES };
