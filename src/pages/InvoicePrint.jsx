import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../components/shipments/ui.jsx'

/* Printable invoice (A4). Use the browser's Print → "Save as PDF" to make a PDF. */
const fmt = v => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const d = v => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }) : '—')

export default function InvoicePrint() {
  const { id } = useParams()
  const [inv, setInv] = useState(null); const [s, setS] = useState(null); const [err, setErr] = useState(null)
  useEffect(() => {
    Promise.all([api(`/api/billing/invoices/${id}`), api('/api/billing/settings')]).then(([i, st]) => { setInv(i); setS(st) }).catch(e => setErr(e.message))
  }, [id])
  useEffect(() => { if (inv && s) document.title = `${inv.number || 'Invoice'} — ${inv.client ? inv.client.name : ''}` }, [inv, s])
  if (err) return <div style={{ padding: 24, fontFamily: 'sans-serif', color: '#DC2626' }}>{err}</div>
  if (!inv || !s) return <div style={{ padding: 24, fontFamily: 'sans-serif' }}>Loading…</div>
  const cur = inv.currency
  const th = { textAlign: 'left', padding: '8px 6px', borderBottom: '2px solid #0F172A', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em' }
  const td = { padding: '8px 6px', borderBottom: '1px solid #E5E7EB', verticalAlign: 'top' }
  const fees = inv.lines.filter(l => l.kind === 'fee'), disb = inv.lines.filter(l => l.kind === 'disbursement')
  const Rows = ({ rows }) => rows.map(l => <tr key={l.id}><td style={td}>{l.description}{l.taxable ? ' *' : ''}</td><td style={{ ...td, textAlign: 'right' }}>{l.quantity}</td>
    <td style={{ ...td, textAlign: 'right' }}>{fmt(l.unit_amount)}</td><td style={{ ...td, textAlign: 'right' }}>{fmt(l.line_total)}</td></tr>)
  return <div style={{ background: '#F1F5F9', minHeight: '100vh', padding: '24px 12px', fontFamily: "'Inter', Arial, sans-serif", color: '#0F172A' }}>
    <style>{`@media print { body { background: #fff } .noprint { display: none !important } .sheet { box-shadow: none !important; margin: 0 !important; padding: 0 !important; max-width: none !important } @page { size: A4; margin: 16mm } }`}</style>
    <div className="noprint" style={{ maxWidth: 794, margin: '0 auto 12px', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
      <button onClick={() => window.print()} style={{ padding: '9px 16px', borderRadius: 9, border: 'none', background: '#4F46E5', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Print / Save as PDF</button>
    </div>
    <div className="sheet" style={{ maxWidth: 794, margin: '0 auto', background: '#fff', padding: '40px 44px', boxShadow: '0 8px 30px rgba(15,23,42,.08)', fontSize: 13, lineHeight: 1.5 }}>
      {inv.status === 'void' && <div style={{ border: '2px solid #DC2626', color: '#DC2626', fontWeight: 800, textAlign: 'center', padding: 6, marginBottom: 16, letterSpacing: '.2em' }}>VOID — {inv.void_reason}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>
        <div style={{ maxWidth: 360 }}>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{s.business_name || ''}</div>
          <div style={{ whiteSpace: 'pre-line', color: '#475569' }}>{[s.address, s.phone, s.email].filter(Boolean).join('\n')}</div>
          <div style={{ color: '#475569' }}>{[s.tin && `TIN ${s.tin}`, s.vat_number && `VAT No. ${s.vat_number}`].filter(Boolean).join(' · ')}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: '.04em' }}>INVOICE</div>
          <div><b>{inv.number || 'DRAFT'}</b></div>
          <div style={{ color: '#475569' }}>Date: {d(inv.issue_date)}<br />Due: {d(inv.due_date)}</div>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, marginTop: 28, flexWrap: 'wrap' }}>
        <div><div style={{ fontSize: 11, textTransform: 'uppercase', color: '#64748B', letterSpacing: '.05em' }}>Bill to</div>
          <div style={{ fontWeight: 700 }}>{inv.client && inv.client.name}</div>
          <div style={{ color: '#475569', whiteSpace: 'pre-line' }}>{inv.client && [inv.client.address, inv.client.tin && `TIN ${inv.client.tin}`, inv.client.vat_number && `VAT No. ${inv.client.vat_number}`].filter(Boolean).join('\n')}</div></div>
        {inv.shipment && <div style={{ textAlign: 'right' }}><div style={{ fontSize: 11, textTransform: 'uppercase', color: '#64748B', letterSpacing: '.05em' }}>Shipment</div>
          <div style={{ fontWeight: 700 }}>{inv.shipment.reference}</div>{inv.shipment.transport_doc_number && <div style={{ color: '#475569' }}>{inv.shipment.transport_doc_number}</div>}</div>}
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 24 }}>
        <thead><tr><th style={th}>Description</th><th style={{ ...th, textAlign: 'right', width: 60 }}>Qty</th><th style={{ ...th, textAlign: 'right', width: 110 }}>Amount</th><th style={{ ...th, textAlign: 'right', width: 120 }}>Total ({cur})</th></tr></thead>
        <tbody>
          {fees.length > 0 && <><tr><td colSpan={4} style={{ ...td, fontWeight: 700, background: '#F8FAFC' }}>Fees</td></tr><Rows rows={fees} /></>}
          {disb.length > 0 && <><tr><td colSpan={4} style={{ ...td, fontWeight: 700, background: '#F8FAFC' }}>Disbursements (paid on your behalf)</td></tr><Rows rows={disb} /></>}
        </tbody>
      </table>
      <table style={{ marginLeft: 'auto', marginTop: 12, borderCollapse: 'collapse', minWidth: 280 }}><tbody>
        {[['Fees', inv.subtotal_fees], ['Disbursements', inv.subtotal_disbursements], [`${inv.tax_label}${inv.tax_rate != null ? ` @ ${inv.tax_rate}%` : ''} (lines marked *)`, inv.tax_amount]].map(([k, v]) =>
          <tr key={k}><td style={{ padding: '4px 6px', color: '#475569' }}>{k}</td><td style={{ padding: '4px 6px', textAlign: 'right' }}>{fmt(v)}</td></tr>)}
        <tr><td style={{ padding: '8px 6px', fontWeight: 800, borderTop: '2px solid #0F172A' }}>Total {cur}</td><td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 800, borderTop: '2px solid #0F172A' }}>{fmt(inv.total)}</td></tr>
        {Number(inv.amount_paid) > 0 && <><tr><td style={{ padding: '4px 6px', color: '#475569' }}>Paid</td><td style={{ padding: '4px 6px', textAlign: 'right' }}>{fmt(inv.amount_paid)}</td></tr>
          <tr><td style={{ padding: '4px 6px', fontWeight: 700 }}>Balance due</td><td style={{ padding: '4px 6px', textAlign: 'right', fontWeight: 700 }}>{fmt(inv.balance)}</td></tr></>}
      </tbody></table>
      {inv.notes && <p style={{ marginTop: 20, whiteSpace: 'pre-wrap' }}>{inv.notes}</p>}
      {s.bank_details && <div style={{ marginTop: 20 }}><div style={{ fontSize: 11, textTransform: 'uppercase', color: '#64748B', letterSpacing: '.05em' }}>Payment details</div>
        <div style={{ whiteSpace: 'pre-line' }}>{s.bank_details}</div></div>}
      {s.footer_note && <div style={{ marginTop: 24, color: '#64748B', fontSize: 12, whiteSpace: 'pre-line' }}>{s.footer_note}</div>}
    </div>
  </div>
}
