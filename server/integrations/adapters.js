'use strict'
/**
 * Integration adapter registry. Adapters translate between Lunarae events and an
 * external system; the WhatsApp and shipment modules never know about them.
 *
 * Contract:
 *   {
 *     id, name, category,              // e.g. 'generic_webhook', 'Generic webhook', 'any'
 *     status: 'available' | 'planned',
 *     validateConfig(config) -> string|null,
 *     async onEvent({ company_id, type, data, connection }) -> { ok, detail }
 *   }
 * Inbound data from external systems arrives through the public API (/api/v1)
 * authenticated with organisation API keys.
 */
const ADAPTERS = {
  generic_webhook: {
    id: 'generic_webhook', name: 'Generic signed webhook', category: 'any', status: 'available',
    description: 'Sends signed JSON events to any HTTPS endpoint (ERP, CRM, TMS, accounting, Zapier/Make).',
    validateConfig: () => null,
  },
  public_api: {
    id: 'public_api', name: 'Lunarae public API (v1)', category: 'any', status: 'available',
    description: 'External systems create shipments and post status events with an organisation API key.',
    validateConfig: () => null,
  },
  // Planned vendor-specific adapters: listed so the UI can show the roadmap honestly.
  sage:       { id: 'sage',       name: 'Sage',                 category: 'accounting', status: 'planned' },
  quickbooks: { id: 'quickbooks', name: 'QuickBooks Online',    category: 'accounting', status: 'planned' },
  odoo:       { id: 'odoo',       name: 'Odoo ERP',             category: 'erp',        status: 'planned' },
  hubspot:    { id: 'hubspot',    name: 'HubSpot CRM',          category: 'crm',        status: 'planned' },
  fleet_gps:  { id: 'fleet_gps',  name: 'Fleet GPS / telematics', category: 'fleet',    status: 'planned' },
}

const listAdapters = () => Object.values(ADAPTERS).map(({ id, name, category, status, description }) => ({ id, name, category, status, description: description || null }))
module.exports = { ADAPTERS, listAdapters }
