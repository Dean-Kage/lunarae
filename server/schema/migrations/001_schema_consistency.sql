-- ═══════════════════════════════════════════════════════════════════════════
--  Migration 001 — Schema Consistency (Non-destructive)
--  Sprint 1 · 2026-07-27
--
--  All statements use IF NOT EXISTS / MODIFY COLUMN where safe.
--  DO NOT run on production without reading each statement.
--  DO NOT drop any tables or columns.
-- ═══════════════════════════════════════════════════════════════════════════

USE lunarae_db;

-- ── Fix companies.subscription_plan ENUM ─────────────────────────────────
-- Old: trial, basic, pro, enterprise
-- New: adds 'starter' and 'professional' used by invoices and route code
-- Existing values (trial, basic, pro, enterprise) are preserved as valid options.
ALTER TABLE companies
  MODIFY COLUMN subscription_plan
    ENUM('trial','basic','pro','enterprise','starter','professional','free')
    DEFAULT 'trial';

-- ── Add missing indexes on payments ──────────────────────────────────────
ALTER TABLE payments
  ADD INDEX IF NOT EXISTS idx_payments_status     (status),
  ADD INDEX IF NOT EXISTS idx_payments_company    (company_id),
  ADD INDEX IF NOT EXISTS idx_payments_invoice    (invoice_id),
  ADD INDEX IF NOT EXISTS idx_payments_created    (created_at);

-- ── Add missing indexes on invoices ──────────────────────────────────────
ALTER TABLE invoices
  ADD INDEX IF NOT EXISTS idx_invoices_created    (created_at);

-- ── Add paynow_reference column to payments if missing ───────────────────
-- Referenced by paynowService.js but may not exist in older schemas
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS paynow_reference VARCHAR(100) NULL AFTER gateway_reference,
  ADD COLUMN IF NOT EXISTS poll_url         VARCHAR(500) NULL AFTER paynow_reference;

-- ── Add plan_id column to invoices if missing ────────────────────────────
-- Referenced by paynowService.js (Stack 2 billing)
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS plan_id INT NULL AFTER plan;

-- ── Widen payment_method to accept 'paynow' from Stack 3 ─────────────────
-- Stack 3 (paynowController) inserts method='paynow' which was not in ENUM
ALTER TABLE payments
  MODIFY COLUMN payment_method
    ENUM('ecocash','zipit','visa','mastercard','paynow') NOT NULL;

-- ── Add billing_cycle to invoices if missing ─────────────────────────────
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS billing_cycle ENUM('monthly','annual') NULL AFTER plan_id;

-- ── Verify ───────────────────────────────────────────────────────────────
SELECT 'Migration 001 complete' AS status;
