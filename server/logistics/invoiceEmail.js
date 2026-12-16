'use strict'
/**
 * Email body for an agency invoice (HTML + plain text). Every value from the
 * database or the user is HTML-escaped; the subject has newlines removed.
 * The invoice itself is in the email body (no attachment), so it reads on any phone.
 */
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const oneLine = s => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim()
const fmt = v => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const day = v => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }) : '—')

function buildInvoiceEmail({ inv, settings, message }) {
  const from = settings.business_name || 'Your clearing agent'
  const cur = inv.currency
  const owing = Number(inv.balance) > 0
  const subject = oneLine(`${owing ? 'Invoice' : 'Paid invoice'} ${inv.number} from ${from}${inv.shipment ? ` — ${inv.shipment.reference}` : ''}`).slice(0, 200)
  const td = 'padding:6px 8px;border-bottom:1px solid #E5E7EB;font-size:13px;vertical-align:top'
  const rows = kind => inv.lines.filter(l => l.kind === kind).map(l =>
    `<tr><td style="${td}">${esc(l.description)}${l.taxable ? ' *' : ''}</td><td style="${td};text-align:right">${esc(l.quantity)}</td><td style="${td};text-align:right">${fmt(l.unit_amount)}</td><td style="${td};text-align:right">${fmt(l.line_total)}</td></tr>`).join('')
  const section = (kind, title) => (inv.lines.some(l => l.kind === kind)
    ? `<tr><td colspan="4" style="${td};font-weight:700;background:#F8FAFC">${title}</td></tr>${rows(kind)}` : '')
  const tot = (k, v, strong) => `<tr><td style="padding:3px 8px;font-size:13px;${strong ? 'font-weight:700' : 'color:#475569'}">${k}</td><td style="padding:3px 8px;font-size:13px;text-align:right;${strong ? 'font-weight:700' : ''}">${v}</td></tr>`
  const msg = message ? `<p style="font-size:14px;line-height:1.6;white-space:pre-wrap;margin:0 0 16px">${esc(message)}</p>` : ''
  const html = `<!doctype html><html><body style="margin:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;color:#0F172A">
<div style="max-width:640px;margin:0 auto;padding:20px 12px"><div style="background:#fff;border-radius:12px;padding:24px">
<div style="font-size:18px;font-weight:700">${esc(from)}</div>
<div style="font-size:12px;color:#475569;white-space:pre-line">${esc([settings.address, settings.phone, settings.email].filter(Boolean).join('\n'))}</div>
<div style="font-size:12px;color:#475569">${esc([settings.tin && `TIN ${settings.tin}`, settings.vat_number && `VAT No. ${settings.vat_number}`].filter(Boolean).join(' · '))}</div>
<hr style="border:none;border-top:1px solid #E5E7EB;margin:16px 0">
${msg}
<table role="presentation" style="width:100%;font-size:13px;margin-bottom:12px"><tr>
<td style="vertical-align:top"><div style="color:#64748B;font-size:11px;text-transform:uppercase">Bill to</div><b>${esc(inv.client && inv.client.name)}</b>${inv.client && inv.client.tin ? `<br><span style="color:#475569">TIN ${esc(inv.client.tin)}</span>` : ''}</td>
<td style="vertical-align:top;text-align:right"><div style="font-size:20px;font-weight:800">INVOICE</div><b>${esc(inv.number)}</b><br>
<span style="color:#475569">Date ${esc(day(inv.issue_date))} · Due ${esc(day(inv.due_date))}</span>${inv.shipment ? `<br><span style="color:#475569">Shipment ${esc(inv.shipment.reference)}</span>` : ''}</td></tr></table>
<table role="presentation" style="width:100%;border-collapse:collapse">
<tr><th style="text-align:left;padding:6px 8px;border-bottom:2px solid #0F172A;font-size:11px">DESCRIPTION</th><th style="text-align:right;padding:6px 8px;border-bottom:2px solid #0F172A;font-size:11px">QTY</th>
<th style="text-align:right;padding:6px 8px;border-bottom:2px solid #0F172A;font-size:11px">AMOUNT</th><th style="text-align:right;padding:6px 8px;border-bottom:2px solid #0F172A;font-size:11px">TOTAL (${esc(cur)})</th></tr>
${section('fee', 'Fees')}${section('disbursement', 'Disbursements (paid on your behalf)')}
</table>
<table role="presentation" style="margin-left:auto;margin-top:10px;border-collapse:collapse">
${tot('Fees', fmt(inv.subtotal_fees))}${tot('Disbursements', fmt(inv.subtotal_disbursements))}
${tot(`${esc(inv.tax_label)}${inv.tax_rate != null ? ` @ ${esc(inv.tax_rate)}%` : ''} (lines marked *)`, fmt(inv.tax_amount))}
${tot(`Total ${esc(cur)}`, fmt(inv.total), true)}
${Number(inv.amount_paid) > 0 ? tot('Paid', fmt(inv.amount_paid)) : ''}${tot('Balance due', `${esc(cur)} ${fmt(inv.balance)}`, true)}
</table>
${inv.notes ? `<p style="font-size:13px;white-space:pre-wrap;margin-top:16px">${esc(inv.notes)}</p>` : ''}
${settings.bank_details ? `<div style="margin-top:16px;font-size:13px"><div style="color:#64748B;font-size:11px;text-transform:uppercase">Payment details</div><div style="white-space:pre-line">${esc(settings.bank_details)}</div></div>` : ''}
${settings.footer_note ? `<div style="margin-top:16px;font-size:12px;color:#64748B;white-space:pre-line">${esc(settings.footer_note)}</div>` : ''}
</div><div style="text-align:center;font-size:11px;color:#94A3B8;margin-top:10px">Sent by ${esc(from)} using Lunarae AI · reply to this email to contact ${esc(from)}</div></div></body></html>`

  const lines = inv.lines.map(l => `- ${oneLine(l.description)}: ${fmt(l.line_total)}${l.taxable ? ' *' : ''}`).join('\n')
  const text = [message ? `${message}\n` : '', `${from}`, `INVOICE ${inv.number}  Date ${day(inv.issue_date)}  Due ${day(inv.due_date)}`,
    `Bill to: ${inv.client ? inv.client.name : ''}`, inv.shipment ? `Shipment: ${inv.shipment.reference}` : '', '', lines, '',
    `Fees ${fmt(inv.subtotal_fees)} | Disbursements ${fmt(inv.subtotal_disbursements)} | ${inv.tax_label} ${fmt(inv.tax_amount)}`,
    `Total ${cur} ${fmt(inv.total)}`, Number(inv.amount_paid) > 0 ? `Paid ${fmt(inv.amount_paid)}` : '', `Balance due ${cur} ${fmt(inv.balance)}`,
    settings.bank_details ? `\nPayment details:\n${settings.bank_details}` : ''].filter(x => x !== '').join('\n')
  return { subject, html, text }
}

module.exports = { buildInvoiceEmail }
