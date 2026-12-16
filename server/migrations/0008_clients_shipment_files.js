'use strict'
/**
 * 0008 — Client (importer) management and the shipment file.
 *
 *  - clients / suppliers: per-company registers (company_id on every row).
 *  - entry_ports: each company's port-of-entry list with its reference code
 *    (e.g. BB → SIBB…, FB → SIFB…). Defaults live in code (logistics/entryPorts.js).
 *  - shipment_ref_counters: per company, per port, per month running number,
 *    so references read SIFB202611001, SIBB202611001 independently.
 *  - shipments: links to client/supplier, port code, transport document
 *    (bill of lading / air waybill / road manifest / rail note), containers.
 *  - shipment_documents: typed, stored uploads (invoice, packing list, …).
 *
 * Additive only: no existing column is changed or dropped.
 */
const { revertCreated } = require('./runner')

const T = (name, body) => [name, `CREATE TABLE ${name} (\n${body}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`]

const TABLES = [
  T('clients', `  id INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  name VARCHAR(255) NOT NULL,
  tin VARCHAR(32) NULL,
  vat_number VARCHAR(32) NULL,
  contact_person VARCHAR(255) NULL,
  email VARCHAR(255) NULL,
  phone VARCHAR(32) NULL,
  wa_id VARCHAR(20) NULL,
  address VARCHAR(500) NULL,
  notes TEXT NULL,
  archived_at DATETIME NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_clients_tin (company_id, tin),
  INDEX idx_clients_name (company_id, name)`),
  T('suppliers', `  id INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  name VARCHAR(255) NOT NULL,
  country VARCHAR(100) NULL,
  address VARCHAR(500) NULL,
  email VARCHAR(255) NULL,
  phone VARCHAR(32) NULL,
  notes TEXT NULL,
  archived_at DATETIME NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_suppliers_name (company_id, name)`),
  T('entry_ports', `  id INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  code VARCHAR(4) NOT NULL,
  name VARCHAR(100) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_entry_ports (company_id, code)`),
  T('shipment_ref_counters', `  company_id INT NOT NULL,
  port_code VARCHAR(4) NOT NULL,
  period CHAR(6) NOT NULL,
  last_no INT NOT NULL,
  PRIMARY KEY (company_id, port_code, period)`),
]

const COLUMNS = [
  ['shipments', 'client_id', 'INT NULL'],
  ['shipments', 'supplier_id', 'INT NULL'],
  ['shipments', 'port_code', 'VARCHAR(4) NULL'],
  ['shipments', 'transport_doc_type', 'VARCHAR(24) NULL'],
  ['shipments', 'transport_doc_number', 'VARCHAR(64) NULL'],
  ['shipments', 'container_numbers', 'VARCHAR(500) NULL'],
  ['shipments', 'vessel_or_flight', 'VARCHAR(100) NULL'],
  ['shipments', 'expected_arrival', 'DATE NULL'],
  ['shipment_documents', 'doc_type', 'VARCHAR(32) NULL'],
  ['shipment_documents', 'storage_key', 'VARCHAR(255) NULL'],
  ['shipment_documents', 'sha256', 'CHAR(64) NULL'],
  ['shipment_documents', 'uploaded_by', 'INT NULL'],
]

const INDEXES = [
  ['shipments', 'idx_ship_client', 'company_id, client_id'],
  ['shipments', 'idx_ship_supplier', 'company_id, supplier_id'],
]

module.exports = {
  id: '0008',
  name: 'clients_shipment_files',
  TABLE_NAMES: TABLES.map(([n]) => n),
  async up(ctx) {
    for (const [n, ddl] of TABLES) await ctx.createTable(n, ddl)
    // In a read-only plan, shipments / shipment_documents may still be pending from 0006 (planned, not
    // created). Record the intended change instead of failing the precondition. A real apply runs 0006
    // first, and addColumn still refuses if the table is genuinely missing.
    const pending = async t => ctx.dryRun && !(await ctx.hasTable(t))
    for (const [t, c, def] of COLUMNS) {
      if (await pending(t)) await ctx.query(`ALTER TABLE \`${t}\` ADD COLUMN \`${c}\` ${def}  -- after 0006 creates ${t}`)
      else await ctx.addColumn(t, c, def)
    }
    for (const [t, i, cols] of INDEXES) {
      if (await pending(t)) await ctx.query(`ALTER TABLE \`${t}\` ADD INDEX \`${i}\` (${cols})  -- after 0006 creates ${t}`)
      else await ctx.addIndex(t, i, cols)
    }
  },
  async verify(ctx) {
    const p = []
    for (const [n] of TABLES) if (!(await ctx.hasTable(n))) p.push(`${n} missing`)
    for (const [t, c] of COLUMNS) if ((await ctx.hasTable(t)) && !(await ctx.hasColumn(t, c))) p.push(`${t}.${c} missing`)
    return p
  },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
