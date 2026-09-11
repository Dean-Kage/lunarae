-- ═══════════════════════════════════════════════════════════════════════════
--  Migration 002 — Customs Worksheets
--  Sprint 2 · 2026-08-24
--
--  Adds the worksheets table used by the worksheet + Excel export feature.
--  References existing boes and users tables — run 001 first.
--  All statements use IF NOT EXISTS — safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

USE lunarae_db;

-- ── Worksheets ────────────────────────────────────────────────────────────────
-- A worksheet is a structured customs declaration snapshot, derived from a BOE
-- or built standalone. It carries all data needed for Excel export and review.
CREATE TABLE IF NOT EXISTS worksheets (
  id                INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  company_id        INT          NOT NULL,
  user_id           INT          NOT NULL,
  boe_id            INT          NULL,        -- Optional FK to boes table
  title             VARCHAR(255) NOT NULL DEFAULT 'Customs Worksheet',
  status            ENUM('draft','reviewed','approved','exported') DEFAULT 'draft',

  -- Shipment header (mirrors BOE header fields)
  importer          VARCHAR(255) NULL,
  exporter          VARCHAR(255) NULL,
  consignee         VARCHAR(255) NULL,
  supplier          VARCHAR(255) NULL,
  invoice_number    VARCHAR(100) NULL,
  invoice_date      DATE         NULL,
  transport_mode    ENUM('sea','air','road','rail','courier') NULL,
  country_of_origin VARCHAR(100) NULL,
  country_of_export VARCHAR(100) NULL,
  destination       VARCHAR(100) DEFAULT 'Zimbabwe',
  incoterms         VARCHAR(20)  NULL,

  -- Financial summary (USD)
  currency          VARCHAR(3)   DEFAULT 'USD',
  exchange_rate     DECIMAL(12,6) NULL,        -- RBZ rate at time of export
  invoice_value_usd DECIMAL(15,4) NULL,
  freight_usd       DECIMAL(15,4) NULL,
  insurance_usd     DECIMAL(15,4) NULL,
  cif_value_usd     DECIMAL(15,4) NULL,
  total_duty_usd    DECIMAL(15,4) NULL,
  total_vat_usd     DECIMAL(15,4) NULL,
  total_surtax_usd  DECIMAL(15,4) NULL,
  total_payable_usd DECIMAL(15,4) NULL,
  total_payable_zwg DECIMAL(15,4) NULL,

  -- Line items stored as JSON (array of classified cargo lines)
  line_items        LONGTEXT     NULL,         -- JSON array
  notes             TEXT         NULL,

  -- Review / approval
  reviewed_by       INT          NULL,         -- users.id
  reviewed_at       DATETIME     NULL,
  approved_by       INT          NULL,
  approved_at       DATETIME     NULL,

  created_at        TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  FOREIGN KEY (company_id)  REFERENCES companies(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id)     REFERENCES users(id)     ON DELETE CASCADE,
  FOREIGN KEY (reviewed_by) REFERENCES users(id)     ON DELETE SET NULL,
  FOREIGN KEY (approved_by) REFERENCES users(id)     ON DELETE SET NULL,

  INDEX idx_ws_company  (company_id),
  INDEX idx_ws_boe      (boe_id),
  INDEX idx_ws_status   (status),
  INDEX idx_ws_created  (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── Verify ───────────────────────────────────────────────────────────────────
SELECT 'Migration 002 complete — worksheets table ready' AS status;
