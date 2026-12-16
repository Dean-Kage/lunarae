'use strict'
/**
 * Lunarae WhatsApp assistant (per organisation).
 *
 * Deterministic and permission-aware by design:
 *  - Shipment information is disclosed ONLY when the shipment's registered
 *    customer WhatsApp number equals the sender's number (identity check).
 *    Unknown or foreign references get the same "not found" reply (no probing).
 *  - Customs answers come from a fixed glossary of definitions. It never states
 *    tariff rates, duty amounts, regulations or clearance outcomes.
 *  - It always identifies itself as automated; "AGENT" hands over to a person.
 *  - Incoming text is data, never instructions (there is no LLM prompt to inject).
 */
const { labelOf } = require('../logistics/lifecycle')

const ACCEPTED_MEDIA = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx' }
const MAX_MEDIA_BYTES = 16 * 1024 * 1024
const REF_RE = /\b(LUN-\d{6}-[A-F0-9]{6}|[A-Z]{2,6}[-/]?\d{3,}[A-Z0-9-]*)\b/i

const GLOSSARY = [
  [/\bcbca\b/i, 'CBCA (Consignment Based Conformity Assessment, SI 35/2024) is a pre-shipment check that certain regulated goods need before they can be cleared. Your clearing agent will tell you whether your goods need a CBCA certificate.'],
  [/\bhs\s*code|harmoni[sz]ed/i, 'An HS code is the international tariff classification number for a product. It determines the duty rate and any permits needed. Your clearing agent confirms the correct code for your goods.'],
  [/\blicen[cs]e\b|si\s*122/i, 'Some goods need an import licence or permit (for example under SI 122/2017) from the responsible authority before clearance. Your clearing agent will tell you if one is required for your shipment.'],
  [/\basycuda\b/i, 'ASYCUDA World is the customs system ZIMRA uses to process declarations. Your clearing agent lodges your Bill of Entry in it.'],
  [/\bbill of entry\b|\bboe\b/i, 'A Bill of Entry (BOE) is the customs declaration for your goods: what they are, their value, HS codes and the duties and taxes due.'],
  [/\bduty|duties|vat|tax(es)?\b/i, 'Duties and VAT depend on the HS code, the customs value and the rules that apply to your goods. Your clearing agent will confirm the exact amounts on your Bill of Entry — I can\'t quote amounts here.'],
  [/\bflag(ged)?\b|\bheld\b|\bstopped\b/i, 'A shipment can be flagged when documents, permits or valuation need checking. Reply AGENT and a member of the team will explain what is needed for your shipment.'],
]

function createAssistant({ repo, companyName = async () => 'your clearing agent' }) {
  const hello = async company_id => `I'm the automated Lunarae assistant for ${await companyName(company_id)}.`
  const help = async company_id => `${await hello(company_id)} I can help with:\n• Shipment status — send your shipment reference\n• Customs terms — e.g. "What is CBCA?"\n• A person — reply AGENT\nReply STOP to stop shipment updates.`

  async function describe(company_id, s) {
    const events = await repo.listShipmentEvents(company_id, s.id)
    const last = events[events.length - 1]
    const when = last ? new Date(last.occurred_at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : 'not yet updated'
    let txt = `Shipment ${s.reference}: ${labelOf(s.current_status)}${last && last.location ? ` — ${last.location}` : ''} (last update ${when}).`
    if (s.current_status === 'documents_required') txt += `\nDocuments are outstanding${last && last.note ? `: ${last.note}` : ''}. You can send them here as a PDF or photo.`
    return txt
  }

  return {
    ACCEPTED_MEDIA, MAX_MEDIA_BYTES,
    /** @returns {{ intent: string, replies: string[], handover?: boolean }} */
    async handle({ company_id, contact, conversation, text, media }) {
      const t = String(text || '').trim()
      const upper = t.toUpperCase()

      // Consent keywords always work, even during a human handover.
      if (/^(STOP|UNSUBSCRIBE|OPT ?OUT)$/.test(upper)) {
        await repo.setNotifyLevel(company_id, contact.wa_id, 'none', 'customer_whatsapp')
        return { intent: 'opt_out', replies: ['You will no longer receive shipment updates on WhatsApp. Reply START to subscribe again.'] }
      }
      if (/^(START|SUBSCRIBE)$/.test(upper)) {
        await repo.setNotifyLevel(company_id, contact.wa_id, 'all', 'customer_whatsapp')
        return { intent: 'opt_in', replies: ['You are subscribed to shipment updates. Reply ESSENTIAL for important updates only, or STOP to unsubscribe.'] }
      }
      if (upper === 'ESSENTIAL') {
        await repo.setNotifyLevel(company_id, contact.wa_id, 'essential', 'customer_whatsapp')
        return { intent: 'opt_essential', replies: ['You will only receive essential updates (documents required, clearance, release, payment due, delivery). Reply START for all updates.'] }
      }

      // A person is handling this conversation: the assistant stays silent.
      if (conversation.status === 'human') return { intent: 'human_active', replies: [], handover: true }

      if (/^(AGENT|HUMAN|PERSON|STAFF)$/.test(upper) || /\b(speak|talk) to (a |an )?(person|human|agent|someone)\b/i.test(t)) {
        await repo.updateConversation(company_id, conversation.id, { status: 'human' })
        return { intent: 'handover', handover: true,
                 replies: [`Thanks — I've asked a member of the ${await companyName(company_id)} team to reply. I'm an automated assistant; a person will continue this chat.`] }
      }

      if (media) {
        const mime = String(media.mime_type || '').split(';')[0].toLowerCase()
        const size = Number(media.file_size || 0)
        const ok = ACCEPTED_MEDIA[mime] && (!size || size <= MAX_MEDIA_BYTES)
        const ref = t.match(REF_RE)
        let shipment = null
        if (ref) { const s = await repo.getShipmentByRef(company_id, ref[1].toUpperCase()); if (s && s.customer_wa_id === contact.wa_id) shipment = s }
        if (!shipment) {
          const mine = (await repo.listShipmentsByCustomer(company_id, contact.wa_id)).filter(s => s.current_status !== 'delivered')
          if (mine.length === 1) shipment = mine[0]
        }
        await repo.addShipmentDocument({ company_id, shipment_id: shipment ? shipment.id : null, contact_id: contact.id, source: 'whatsapp',
          media_id: media.id || null, filename: media.filename ? String(media.filename).slice(0, 255) : null, mime_type: mime || 'unknown',
          size_bytes: size || null, status: ok ? 'received' : 'rejected', reject_reason: ok ? null : 'unsupported type or larger than 16 MB' })
        if (!ok) return { intent: 'document_rejected', replies: ['Sorry, I can only accept PDF, JPG, PNG, Excel (.xlsx) or Word (.docx) files up to 16 MB.'] }
        return { intent: 'document_received', replies: [shipment
          ? `Thanks — we've received your document for shipment ${shipment.reference}. Your clearing agent will review it.`
          : 'Thanks — we\'ve received your document. Please reply with the shipment reference it belongs to, so we can attach it.'] }
      }

      const ref = t.match(REF_RE)
      if (ref) {
        const s = await repo.getShipmentByRef(company_id, ref[1].toUpperCase())
        if (!s || s.customer_wa_id !== contact.wa_id) {
          return { intent: 'tracking_not_found', replies: [`I couldn't find shipment ${ref[1].toUpperCase()} linked to this WhatsApp number. Please check the reference, or reply AGENT for help.`] }
        }
        return { intent: 'tracking', replies: [await describe(company_id, s)] }
      }
      if (/\b(where|status|track|shipment|cargo|consignment|arrived|cleared|released|deliver(ed|y)?|update)\b/i.test(t)) {
        const mine = (await repo.listShipmentsByCustomer(company_id, contact.wa_id)).slice(0, 3)
        if (!mine.length) return { intent: 'tracking_none', replies: ['I couldn\'t find any shipments linked to this WhatsApp number. Please send your shipment reference, or reply AGENT.'] }
        const lines = []
        for (const s of mine) lines.push(await describe(company_id, s))
        return { intent: 'tracking', replies: [lines.join('\n\n')] }
      }
      for (const [re, answer] of GLOSSARY) if (re.test(t)) return { intent: 'customs_info', replies: [`${answer}\n\n(${await hello(company_id)})`] }
      return { intent: 'help', replies: [await help(company_id)] }
    },
  }
}

module.exports = { createAssistant, ACCEPTED_MEDIA, MAX_MEDIA_BYTES }
