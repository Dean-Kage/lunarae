'use strict'
/**
 * 0010 — Transport: organisation type, fleet (vehicles, drivers), agent↔transporter
 * partnerships and trips.
 *
 * Scenarios covered:
 *  - clearing agent with its own trucks   → trip.carrier_company_id = the agent itself
 *  - agent hiring a transporter on the platform → trip requested by the agent,
 *    carried (accepted, assigned, updated) by the transporter company
 *  - transporter working alone            → trips with no requesting agent / shipment
 * A transporter sees only the trip (route, cargo description, dates) — never the
 * agent's BOE, duties, client details or documents.
 * Additive only.
 */
const { revertCreated } = require('./runner')

const T = (name, body) => [name, `CREATE TABLE ${name} (\n${body}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`]

const TABLES = [
  T('vehicles', `  id INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  reg_number VARCHAR(20) NOT NULL,
  vehicle_type VARCHAR(20) NOT NULL DEFAULT 'truck',
  make_model VARCHAR(100) NULL,
  trailer_reg VARCHAR(40) NULL,
  capacity_tonnes DECIMAL(6,2) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  notes VARCHAR(1000) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_vehicles_reg (company_id, reg_number)`),
  T('drivers', `  id INT AUTO_INCREMENT PRIMARY KEY,
  company_id INT NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  phone VARCHAR(32) NULL,
  wa_id VARCHAR(20) NULL,
  licence_number VARCHAR(40) NULL,
  licence_expiry DATE NULL,
  passport_number VARCHAR(40) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  notes VARCHAR(1000) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_drivers_company (company_id)`),
  T('transport_partners', `  id INT AUTO_INCREMENT PRIMARY KEY,
  agent_company_id INT NOT NULL,
  transporter_company_id INT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  requested_by INT NULL,
  responded_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_tp_pair (agent_company_id, transporter_company_id),
  INDEX idx_tp_transporter (transporter_company_id)`),
  T('trips', `  id INT AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(24) NOT NULL,
  carrier_company_id INT NOT NULL,
  requester_company_id INT NULL,
  shipment_id INT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'requested',
  vehicle_id INT NULL,
  driver_id INT NULL,
  origin VARCHAR(255) NULL,
  destination VARCHAR(255) NULL,
  border_post VARCHAR(64) NULL,
  cargo_description VARCHAR(500) NULL,
  planned_pickup DATE NULL,
  requester_notes VARCHAR(1000) NULL,
  carrier_notes VARCHAR(1000) NULL,
  decline_reason VARCHAR(255) NULL,
  driver_token_hash CHAR(64) NULL,
  driver_token_expires DATETIME NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_trips_ref (reference),
  UNIQUE KEY uk_trips_driver_token (driver_token_hash),
  INDEX idx_trips_carrier (carrier_company_id, status),
  INDEX idx_trips_requester (requester_company_id, status),
  INDEX idx_trips_shipment (shipment_id)`),
  T('trip_events', `  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  trip_id INT NOT NULL,
  status VARCHAR(20) NOT NULL,
  location VARCHAR(255) NULL,
  note VARCHAR(1000) NULL,
  source VARCHAR(16) NOT NULL DEFAULT 'user',
  actor_company_id INT NULL,
  created_by INT NULL,
  occurred_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_te_trip (trip_id, occurred_at)`),
]

const COLUMNS = [
  ['companies', 'company_type', "VARCHAR(20) NOT NULL DEFAULT 'clearing_agent'"],
  ['companies', 'partner_code', 'CHAR(8) NULL'],
]
const INDEXES = [['companies', 'uk_companies_partner_code', 'partner_code', 'UNIQUE KEY']]

module.exports = {
  id: '0010',
  name: 'transport_fleet',
  TABLE_NAMES: TABLES.map(([n]) => n),
  async up(ctx) {
    for (const [n, ddl] of TABLES) await ctx.createTable(n, ddl)
    for (const [t, c, def] of COLUMNS) await ctx.addColumn(t, c, def)
    for (const [t, i, cols, kind] of INDEXES) await ctx.addIndex(t, i, cols, kind)
  },
  async verify(ctx) {
    const p = []
    for (const [n] of TABLES) if (!(await ctx.hasTable(n))) p.push(`${n} missing`)
    for (const [t, c] of COLUMNS) if (!(await ctx.hasColumn(t, c))) p.push(`${t}.${c} missing`)
    return p
  },
  async down(ctx, created) { await revertCreated(ctx, created) },
}
