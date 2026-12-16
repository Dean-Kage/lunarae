'use strict';

const db = require('../db');

const VALID_STEPS = [
  'company_created',
  'profile_completed',
  'first_invoice_uploaded',
  'ai_reviewed',
  'first_boe_generated',
  'first_xml_downloaded',
  'team_invited',
  'completed',
];

async function initTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS user_onboarding (
      id                    INT      AUTO_INCREMENT PRIMARY KEY,
      user_id               INT      NOT NULL UNIQUE,
      company_created       DATETIME DEFAULT NULL,
      profile_completed     DATETIME DEFAULT NULL,
      first_invoice_uploaded DATETIME DEFAULT NULL,
      ai_reviewed           DATETIME DEFAULT NULL,
      first_boe_generated   DATETIME DEFAULT NULL,
      first_xml_downloaded  DATETIME DEFAULT NULL,
      team_invited          DATETIME DEFAULT NULL,
      completed             DATETIME DEFAULT NULL,
      created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                            ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_ob_user      (user_id),
      INDEX idx_ob_completed (completed),
      INDEX idx_ob_created   (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // Add new columns to existing tables — idempotent (safe to run repeatedly)
  const migrations = [
    `ALTER TABLE user_onboarding ADD COLUMN IF NOT EXISTS profile_completed      DATETIME DEFAULT NULL AFTER company_created`,
    `ALTER TABLE user_onboarding ADD COLUMN IF NOT EXISTS first_invoice_uploaded DATETIME DEFAULT NULL AFTER profile_completed`,
    `ALTER TABLE user_onboarding ADD COLUMN IF NOT EXISTS ai_reviewed            DATETIME DEFAULT NULL AFTER first_invoice_uploaded`,
  ];
  for (const sql of migrations) {
    await db.query(sql).catch(() => {}); // safe: column may already exist
  }

  // Add ZIMRA/profile columns to companies if missing
  const companyMigrations = [
    `ALTER TABLE companies ADD COLUMN IF NOT EXISTS zimra_code       VARCHAR(50)  DEFAULT NULL`,
    `ALTER TABLE companies ADD COLUMN IF NOT EXISTS tin_number       VARCHAR(50)  DEFAULT NULL`,
    `ALTER TABLE companies ADD COLUMN IF NOT EXISTS physical_address TEXT         DEFAULT NULL`,
  ];
  for (const sql of companyMigrations) {
    await db.query(sql).catch(() => {});
  }

  // Google SSO columns on users — added when Google Sign-In is enabled.
  // has_password is the explicit flag; existing email/password rows are backfilled to 1.
  const userMigrations = [
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id           VARCHAR(128) DEFAULT NULL`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS has_password        TINYINT(1)   NOT NULL DEFAULT 1`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_picture_url VARCHAR(512) DEFAULT NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id)`,
    `UPDATE users SET has_password = 1 WHERE google_id IS NULL AND has_password = 0`,
  ];
  for (const sql of userMigrations) {
    await db.query(sql).catch(() => {});
  }
}

async function ensureRecord(user_id) {
  await db.query(
    `INSERT IGNORE INTO user_onboarding (user_id) VALUES (?)`,
    [user_id]
  );
  const [rows] = await db.query(
    'SELECT * FROM user_onboarding WHERE user_id = ?',
    [user_id]
  );
  return rows[0];
}

async function getByUser(user_id) {
  const [rows] = await db.query(
    'SELECT * FROM user_onboarding WHERE user_id = ?',
    [user_id]
  );
  return rows[0] || null;
}

/**
 * Mark a step as completed now — only updates if the column is currently NULL.
 * Idempotent: safe to call multiple times.
 */
async function markStep(user_id, column) {
  if (!VALID_STEPS.includes(column)) throw new Error(`Invalid step: ${column}`);
  await db.query(
    `UPDATE user_onboarding SET ${column} = NOW() WHERE user_id = ? AND ${column} IS NULL`,
    [user_id]
  );
}

async function getAdminMetrics() {
  const [[totals]] = await db.query(`
    SELECT
      COUNT(*)                                                                    AS total_users,
      COUNT(completed)                                                            AS completed_users,
      COUNT(*) - COUNT(completed)                                                 AS pending_users,
      ROUND(COUNT(completed) / NULLIF(COUNT(*), 0) * 100, 1)                    AS completion_rate_pct,
      ROUND(AVG(
        CASE WHEN first_boe_generated IS NOT NULL
             THEN TIMESTAMPDIFF(MINUTE, created_at, first_boe_generated)
        END
      ), 0)                                                                       AS avg_minutes_to_first_boe,
      ROUND(AVG(
        CASE WHEN completed IS NOT NULL
             THEN TIMESTAMPDIFF(MINUTE, created_at, completed)
        END
      ), 0)                                                                       AS avg_minutes_to_complete,
      COUNT(company_created)         AS step1_count,
      COUNT(profile_completed)       AS step2_count,
      COUNT(first_invoice_uploaded)  AS step3_count,
      COUNT(ai_reviewed)             AS step4_count,
      COUNT(first_boe_generated)     AS step5_count,
      COUNT(first_xml_downloaded)    AS step6_count,
      COUNT(team_invited)            AS step7_count
    FROM user_onboarding
  `);
  return totals;
}

async function getDropOffAnalysis() {
  const [[{ total }]] = await db.query(
    'SELECT COUNT(*) AS total FROM user_onboarding'
  );
  if (!total) return [];

  const steps = [
    { key: 'company_created',       label: 'Account Created'       },
    { key: 'profile_completed',     label: 'Profile Completed'     },
    { key: 'first_invoice_uploaded',label: 'First Invoice Uploaded'},
    { key: 'ai_reviewed',           label: 'AI Review Done'        },
    { key: 'first_boe_generated',   label: 'First BOE Generated'   },
    { key: 'first_xml_downloaded',  label: 'First XML Downloaded'  },
    { key: 'team_invited',          label: 'Team Invited'          },
    { key: 'completed',             label: 'Onboarding Complete'   },
  ];

  const [rows] = await db.query(`
    SELECT
      SUM(company_created        IS NOT NULL) AS company_created,
      SUM(profile_completed      IS NOT NULL) AS profile_completed,
      SUM(first_invoice_uploaded IS NOT NULL) AS first_invoice_uploaded,
      SUM(ai_reviewed            IS NOT NULL) AS ai_reviewed,
      SUM(first_boe_generated    IS NOT NULL) AS first_boe_generated,
      SUM(first_xml_downloaded   IS NOT NULL) AS first_xml_downloaded,
      SUM(team_invited           IS NOT NULL) AS team_invited,
      SUM(completed              IS NOT NULL) AS completed
    FROM user_onboarding
  `);
  const counts = rows[0];

  return steps.map(s => ({
    step:    s.key,
    label:   s.label,
    reached: Number(counts[s.key] || 0),
    pct:     total > 0 ? Math.round(Number(counts[s.key] || 0) / total * 100) : 0,
    dropped: total > 0 ? total - Number(counts[s.key] || 0) : total,
  }));
}

module.exports = { initTable, ensureRecord, getByUser, markStep, getAdminMetrics, getDropOffAnalysis };
