-- Sprint 5 P1-B: Add ASYCUDA XML declaration fields to worksheets table.
-- These fields are required for server-side XML generation.
-- All ALTER TABLE statements are safe to re-run (errno 1060 when column already exists).

-- port_of_entry: Zimbabwe customs entry point (e.g. "Beitbridge", "Chirundu", "Forbes (Mutare)")
-- Used to derive the ASYCUDA customs office code (ZWBB, ZWCH, ZWMT, etc.)
ALTER TABLE worksheets ADD COLUMN port_of_entry VARCHAR(100) DEFAULT NULL;

-- importer_tin: Zimbabwe ZIMRA TIN / taxpayer registration number for the declarant
-- Populated in the ASYCUDA <Declarant_code> field
ALTER TABLE worksheets ADD COLUMN importer_tin VARCHAR(50) DEFAULT NULL;

-- xml_generated_at: Timestamp of the most recent successful XML generation (audit trail)
ALTER TABLE worksheets ADD COLUMN xml_generated_at DATETIME DEFAULT NULL;

-- xml_generated_by: user_id of the user who triggered XML generation
ALTER TABLE worksheets ADD COLUMN xml_generated_by INT DEFAULT NULL;
