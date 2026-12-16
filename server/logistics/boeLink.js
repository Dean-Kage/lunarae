'use strict'
/**
 * Bills of Entry ↔ shipment files.
 *
 * Linking records the BOE on the file and adds "Bill of Entry prepared" to the
 * timeline (which the client sees when tracking). The figures shown on the file
 * are read from what the BOE page saved — nothing is recalculated here.
 * Flags (licence / CBCA / review) are surfaced so the agent can collect permits;
 * no "documents required" message is ever sent to the customer automatically.
 */
class LinkError extends Error { constructor(m, status = 400) { super(m); this.status = status } }

const num = v => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v))

/** Read-only summary of a saved BOE row for the shipment file. Never throws on bad JSON. */
function summarize(boe) {
  let r = {}
  try { r = boe.result_json ? (typeof boe.result_json === 'string' ? JSON.parse(boe.result_json) : boe.result_json) : {} } catch { r = {} }
  const lines = Array.isArray(r.line_items) ? r.line_items : []
  const pick = pred => lines.filter(pred).map(l => ({ line_no: l.line_no, description: String(l.description || '').slice(0, 120), hs_code: l.approved_hs || l.hs_code || null }))
  const flags = l => l.regulatory_flags || {}
  const t = r.totals || {}
  return {
    boe_id: boe.id,
    created_at: boe.created_at,
    importer: boe.importer || r.importer || null,
    exporter: boe.exporter || r.exporter || null,
    port_of_entry: r.port_of_entry || null,
    mode_of_transport: r.mode_of_transport || null,
    line_count: lines.length,
    totals: {
      cif_usd: num(t.total_cif_usd),
      customs_duty_usd: num(boe.total_duty) ?? num(t.total_customs_duty_usd),
      vat_usd: num(boe.total_vat) ?? num(t.total_vat_usd),
      total_payable_usd: num(boe.total_payable) ?? num(t.total_duty_payable_usd),
      total_payable_zwg: num(t.total_duty_payable_zwg),
    },
    licence_lines: pick(l => l.import_licence_required === true || flags(l).licence_required === true),
    cbca_lines: pick(l => l.cbca_required === true || flags(l).cbca_required === true),
    review_lines: pick(l => l.review_required === true),
    compliance_alerts: (Array.isArray(r.compliance_alerts) ? r.compliance_alerts : []).filter(a => a != null).slice(0, 20)
      .map(a => String(typeof a === 'string' ? a : a.message || a.text || JSON.stringify(a)).slice(0, 300)),
    ready_to_register: r.ready_to_register === true ? true : r.ready_to_register === false ? false : null,
  }
}

function createBoeLinkService({ repo, shipments }) {
  async function relinkLatest(company_id, shipment_id) {
    const list = await repo.listBoesForShipment(company_id, shipment_id)
    await repo.updateShipment(company_id, shipment_id, { boe_id: list.length ? list[0].id : null })
  }
  return {
    summarize,
    /** Link a saved BOE to a shipment file (both must belong to company_id). Idempotent. */
    async link(company_id, shipment_id, boe_id, { userId } = {}) {
      const s = await repo.getShipment(company_id, Number(shipment_id))
      if (!s) throw new LinkError('Shipment file not found in your company', 404)
      const b = await repo.getBoe(company_id, Number(boe_id))
      if (!b) throw new LinkError('Bill of Entry not found in your company', 404)
      if (b.shipment_id && b.shipment_id !== s.id) throw new LinkError('This Bill of Entry is already linked to another shipment file. Unlink it there first.', 409)
      await repo.setBoeShipment(company_id, b.id, s.id)
      await repo.updateShipment(company_id, s.id, { boe_id: b.id })
      // Timeline: once per BOE. Status never moves backwards (e.g. a file already cleared stays cleared).
      const late = ['customs_cleared', 'charges_awaiting_payment', 'released', 'out_for_delivery', 'delivered'].includes(s.current_status)
      const occurred_at = late && s.current_status_at ? new Date(s.current_status_at) : undefined
      await shipments.addEvent(company_id, s.id, {
        event_type: 'boe_prepared', idempotency_key: `boe_prepared:${b.id}`, note: `Bill of Entry #${b.id}`,
        ...(occurred_at ? { occurred_at: new Date(occurred_at.getTime() - 1000).toISOString() } : {}),
      }, { userId, source: 'system' })
      return summarize({ ...b, shipment_id: s.id })
    },
    async unlink(company_id, shipment_id, boe_id) {
      const b = await repo.getBoe(company_id, Number(boe_id))
      if (!b || b.shipment_id !== Number(shipment_id)) throw new LinkError('This Bill of Entry is not linked to this shipment file', 404)
      await repo.setBoeShipment(company_id, b.id, null)
      await relinkLatest(company_id, Number(shipment_id))
      return { unlinked: true }
    },
    async forShipment(company_id, shipment_id) {
      return (await repo.listBoesForShipment(company_id, Number(shipment_id))).map(summarize)
    },
    /** Recent BOEs not yet on any file — choices for "Link a saved BOE". */
    async candidates(company_id) {
      return (await repo.listUnlinkedBoes(company_id)).map(b => ({ boe_id: b.id, created_at: b.created_at, importer: b.importer, exporter: b.exporter,
        total_payable_usd: num(b.total_payable) }))
    },
  }
}

module.exports = { createBoeLinkService, summarize, LinkError }
