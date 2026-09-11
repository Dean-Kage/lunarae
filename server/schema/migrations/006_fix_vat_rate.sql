-- Sprint 5 P0-2: Fix VAT rate default
-- Correct Zimbabwe VAT rate is 15.5%.
-- Admin-created rules prior to this migration may have vat_rate=15 (wrong default)
-- or vat_rate=14.5 (old standard rate) — update both to 15.5.
-- VAT-exempt records (vat_rate=0) are intentionally excluded.
--
-- This migration is idempotent: running it twice produces the same result.

UPDATE tariff_rules
SET vat_rate = 15.5
WHERE vat_rate IN (15, 14.5)
  AND status != 'deleted';

UPDATE tariff_versions
SET vat_rate = 15.5
WHERE vat_rate IN (15, 14.5)
  AND status IN ('active', 'historical');
