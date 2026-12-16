import { useState, useEffect, useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { C, card, input, btn, chip, api, day, Notice, Field, grid2 } from '../components/shipments/ui.jsx'

/* ── Agency billing: invoices to clients for fees and disbursements ─────── */

const fmt = (v, cur) => `${cur || ''} ${Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim()
const STATUS = { draft: ['DRAFT', C.sub, '#F1F5F9'], issued: ['UNPAID', C.warn, C.warnBg], part_paid: ['PART PAID', C.accent, C.accentBg], paid: ['PAID', C.ok, C.okBg], void: ['VOID', C.bad, C.badBg] }
const METHOD_LABEL = { cash: 'Cash', bank_transfer: 'Bank transfer', ecocash: 'EcoCash', card: 'Card', other: 'Other' }
function StatusChip({ inv }) {
  if (inv.overdue) return <span style={chip(C.bad, C.badBg)}>OVERDUE</span>
  const [l, c, bg] = STATUS[inv.status] || STATUS.draft; return <span style={chip(c, bg)}>{l}</span>
}

/* Same arithmetic as the server (integer cents) — preview only; the server recomputes. */
function previewTotals(lines, rate) {
  let fees = 0, disb = 0, tax = 0
  for (const l of lines) {
    const unit = Math.round(Number(String(l.unit_amount || 0).replace(/,/g, '')) * 100) || 0
    const total = Math.round((Number(l.quantity) || 0) * unit)
    if (l.kind === 'disbursement') disb += total; else fees += total
    if (l.taxable && rate) tax += Math.round(total * Number(rate) / 100)
  }
  return { fees: fees / 100, disb: disb / 100, tax: tax / 100, total: (fees + disb + tax) / 100 }
}

function Editor({ initial, preset, settings, notify, onSaved, onCancel }) {
  const [clients, setClients] = useState([]); const [ships, setShips] = useState([]); const [fees, setFees] = useState([])
  const [h, setH] = useState({ client_id: initial ? initial.client_id : preset.client || '', shipment_id: initial ? initial.shipment_id || '' : preset.shipment || '',
    currency: initial ? initial.currency : settings.default_currency, notes: initial ? initial.notes || '' : '' })
  const [lines, setLines] = useState(() => initial ? initial.lines.map(l => ({ ...l, taxable: !!l.taxable })) : [])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api('/api/clients').then(d => setClients(d.clients)).catch(() => {})
    api('/api/shipments').then(d => setShips(d.shipments)).catch(() => {})
    api('/api/billing/fee-items').then(d => setFees(d.items.filter(f => f.active))).catch(() => {})
  }, [])
  // A shipment chosen first fills in its client.
  useEffect(() => { const s = ships.find(x => String(x.id) === String(h.shipment_id)); if (s && s.client_id && !h.client_id) setH(p => ({ ...p, client_id: s.client_id })) }, [h.shipment_id, ships, h.client_id])
  const setLine = (i, k, v) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const add = l => setLines(ls => [...ls, { kind: 'fee', description: '', quantity: 1, unit_amount: '', taxable: true, ...l }])
  const fromBoe = async () => {
    if (!h.shipment_id) return notify('error', 'Choose the shipment file first')
    if (h.currency !== 'USD') return notify('error', 'BOE amounts are in USD — set the invoice currency to USD to add them')
    try { const d = await api(`/api/billing/boe-lines?shipment_id=${h.shipment_id}`)
      if (!d.lines.length) return notify('error', 'This shipment file has no Bill of Entry yet')
      setLines(ls => [...ls.filter(l => !String(l.source || '').startsWith('boe:')), ...d.lines]); notify('ok', `${d.lines.length} disbursement line(s) added from the BOE`)
    } catch (e) { notify('error', e.message) }
  }
  const t = previewTotals(lines, settings.tax_rate)
  const save = async issueAfter => {
    setBusy(true)
    try {
      const body = { ...h, shipment_id: h.shipment_id || null, lines: lines.map(({ kind, description, quantity, unit_amount, taxable, source }) => ({ kind, description, quantity, unit_amount, taxable, source })) }
      let inv = initial ? await api(`/api/billing/invoices/${initial.id}`, { method: 'PUT', body: JSON.stringify(body) })
                        : await api('/api/billing/invoices', { method: 'POST', body: JSON.stringify(body) })
      if (issueAfter) inv = await api(`/api/billing/invoices/${inv.id}/issue`, { method: 'POST', body: '{}' })
      notify('ok', issueAfter ? `Invoice ${inv.number} issued` : 'Draft saved'); onSaved(inv)
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }
  const clientShips = ships.filter(s => !h.client_id || !s.client_id || String(s.client_id) === String(h.client_id))
  return <div style={card}>
    <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 12 }}>{initial ? 'Edit draft invoice' : 'New invoice'}</div>
    <div style={grid2}>
      <Field label="Client *"><select style={input} value={h.client_id} onChange={e => setH({ ...h, client_id: e.target.value })}>
        <option value="">Choose…</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Shipment file"><select style={input} value={h.shipment_id} onChange={e => setH({ ...h, shipment_id: e.target.value })}>
        <option value="">— None —</option>{clientShips.map(s => <option key={s.id} value={s.id}>{s.reference}</option>)}</select></Field>
      <Field label="Currency"><select style={input} value={h.currency} onChange={e => setH({ ...h, currency: e.target.value })}>
        {(settings.currencies || ['USD']).map(c => <option key={c}>{c}</option>)}</select></Field>
    </div>

    <div style={{ marginTop: 16, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, minWidth: 620 }}>
        <thead><tr style={{ textAlign: 'left', color: C.sub, fontSize: 12 }}>
          <th style={{ padding: '6px 4px', width: 120 }}>Type</th><th style={{ padding: '6px 4px' }}>Description</th><th style={{ padding: '6px 4px', width: 70 }}>Qty</th>
          <th style={{ padding: '6px 4px', width: 110 }}>Amount</th><th style={{ padding: '6px 4px', width: 60 }}>{settings.tax_label}</th><th style={{ width: 30 }} /></tr></thead>
        <tbody>{lines.map((l, i) => <tr key={i} style={{ borderTop: `1px solid ${C.line}` }}>
          <td style={{ padding: 4 }}><select style={{ ...input, padding: 6 }} value={l.kind} onChange={e => setLine(i, 'kind', e.target.value)} aria-label="Line type">
            <option value="fee">Fee</option><option value="disbursement">Disbursement</option></select></td>
          <td style={{ padding: 4 }}><input style={{ ...input, padding: 6 }} value={l.description || ''} onChange={e => setLine(i, 'description', e.target.value)} aria-label="Description" /></td>
          <td style={{ padding: 4 }}><input style={{ ...input, padding: 6 }} inputMode="decimal" value={l.quantity} onChange={e => setLine(i, 'quantity', e.target.value)} aria-label="Quantity" /></td>
          <td style={{ padding: 4 }}><input style={{ ...input, padding: 6 }} inputMode="decimal" value={l.unit_amount} onChange={e => setLine(i, 'unit_amount', e.target.value)} aria-label="Amount" /></td>
          <td style={{ padding: 4, textAlign: 'center' }}><input type="checkbox" checked={!!l.taxable} onChange={e => setLine(i, 'taxable', e.target.checked)} aria-label="Taxable" /></td>
          <td><button type="button" aria-label="Remove line" onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.sub, fontSize: 16 }}>✕</button></td>
        </tr>)}</tbody>
      </table>
    </div>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
      <button type="button" style={btn('secondary')} onClick={() => add({})}>+ Fee line</button>
      <button type="button" style={btn('secondary')} onClick={() => add({ kind: 'disbursement', taxable: false })}>+ Disbursement</button>
      {fees.length > 0 && <select style={{ ...input, width: 'auto' }} value="" onChange={e => { const f = fees.find(x => String(x.id) === e.target.value); if (f) add({ description: f.name, unit_amount: f.default_amount ?? '', taxable: !!f.taxable }) }} aria-label="Add a saved fee">
        <option value="">+ Saved fee…</option>{fees.map(f => <option key={f.id} value={f.id}>{f.name}{f.default_amount != null ? ` (${f.default_amount})` : ''}</option>)}</select>}
      <button type="button" style={btn('secondary')} onClick={fromBoe} disabled={!h.shipment_id}>+ Duties from BOE</button>
    </div>
    <div style={{ marginLeft: 'auto', maxWidth: 320, marginTop: 14, fontSize: 14, display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 16px' }}>
      <span style={{ color: C.sub }}>Fees</span><span>{fmt(t.fees, h.currency)}</span>
      <span style={{ color: C.sub }}>Disbursements</span><span>{fmt(t.disb, h.currency)}</span>
      <span style={{ color: C.sub }}>{settings.tax_label}{settings.tax_rate != null ? ` (${settings.tax_rate}%)` : ' (no rate set)'}</span><span>{fmt(t.tax, h.currency)}</span>
      <b>Total</b><b>{fmt(t.total, h.currency)}</b>
    </div>
    <Field label="Notes (printed on the invoice)" span><textarea style={{ ...input, minHeight: 56, marginTop: 4, resize: 'vertical' }} value={h.notes} onChange={e => setH({ ...h, notes: e.target.value })} /></Field>
    <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
      <button style={btn('secondary')} disabled={busy} onClick={() => save(false)}>Save draft</button>
      <button style={btn()} disabled={busy || !h.client_id || !lines.length} onClick={() => window.confirm('Issue this invoice? It gets the next number and can no longer be edited.') && save(true)}>Save and issue</button>
      <button style={btn('secondary')} onClick={onCancel}>Cancel</button>
    </div>
  </div>
}

function EmailBox({ inv, notify }) {
  const [to, setTo] = useState((inv.client && inv.client.email) || '')
  const [message, setMessage] = useState(`Dear ${inv.client ? inv.client.name : 'client'},\n\nPlease find invoice ${inv.number}${inv.shipment ? ` for shipment ${inv.shipment.reference}` : ''} below.\n\nKind regards`)
  const [log, setLog] = useState([]); const [busy, setBusy] = useState(false)
  const loadLog = useCallback(() => api(`/api/billing/invoices/${inv.id}/emails`).then(d => setLog(d.emails)).catch(() => {}), [inv.id])
  useEffect(() => { loadLog() }, [loadLog])
  const send = async e => {
    e.preventDefault(); setBusy(true)
    try {
      const r = await api(`/api/billing/invoices/${inv.id}/email`, { method: 'POST', body: JSON.stringify({ to, message }) })
      notify('ok', r.status === 'sent' ? `Invoice emailed to ${r.to}. Some email providers (e.g. Gmail) can take a few hours to deliver.` : 'Email is not set up on this server — nothing was sent')
      loadLog()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }
  return <form onSubmit={send} style={card}>
    <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Email to client</div>
    <div style={grid2}>
      <Field label="To"><input style={input} type="email" value={to} onChange={e => setTo(e.target.value)} placeholder="client@example.com" required /></Field>
      <Field label="Message" span><textarea style={{ ...input, minHeight: 90, resize: 'vertical' }} value={message} onChange={e => setMessage(e.target.value)} /></Field>
    </div>
    <div style={{ fontSize: 12.5, color: C.sub, margin: '8px 0' }}>The full invoice is included in the email. Replies go to your billing email (Settings & fees).</div>
    <button type="submit" style={btn()} disabled={busy || !to}>{busy ? 'Sending…' : 'Send invoice'}</button>
    {log.length > 0 && <div style={{ marginTop: 12, fontSize: 13, color: C.sub }}>
      {log.map((l, i) => <div key={i}>{l.status === 'sent' ? 'Emailed' : 'Not sent (email not set up)'} to {l.to} · {new Date(l.at).toLocaleString()}</div>)}</div>}
  </form>
}

function View({ id, settings, isOwner, notify, onChanged, onEdit, onDeleted }) {
  const [inv, setInv] = useState(null)
  const [pay, setPay] = useState({ amount: '', method: 'bank_transfer', reference: '', paid_on: '' })
  const load = useCallback(() => api(`/api/billing/invoices/${id}`).then(x => { setInv(x); setPay(p => ({ ...p, amount: x.balance > 0 ? String(x.balance) : '' })) }).catch(e => notify('error', e.message)), [id, notify])
  useEffect(() => { setInv(null); load() }, [load])
  if (!inv) return <div style={card}>Loading…</div>
  const act = async (fn, okMsg) => { try { const x = await fn(); if (x && x.id) setInv(x); notify('ok', okMsg); onChanged() } catch (e) { notify('error', e.message) } }
  const cur = inv.currency
  return <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
    <div style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div><div style={{ fontWeight: 800, fontSize: 20 }}>{inv.number || 'Draft invoice'}</div>
          <div style={{ fontSize: 13, color: C.sub }}>{inv.client ? inv.client.name : ''}{inv.shipment ? ` · ${inv.shipment.reference}` : ''}
            {inv.issue_date ? ` · issued ${day(inv.issue_date)} · due ${day(inv.due_date)}` : ''}</div></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><StatusChip inv={inv} />
          {inv.status !== 'draft' && <a href={`/invoices/${inv.id}/print`} target="_blank" rel="noreferrer" style={{ ...btn('secondary'), textDecoration: 'none' }}>Print / PDF</a>}</div>
      </div>
      <div style={{ overflowX: 'auto', marginTop: 14 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, minWidth: 480 }}>
          <thead><tr style={{ textAlign: 'left', color: C.sub, fontSize: 12 }}><th style={{ padding: 6 }}>Description</th><th style={{ padding: 6 }}>Type</th><th style={{ padding: 6, textAlign: 'right' }}>Qty</th><th style={{ padding: 6, textAlign: 'right' }}>Amount</th><th style={{ padding: 6, textAlign: 'right' }}>Total</th></tr></thead>
          <tbody>{inv.lines.map(l => <tr key={l.id} style={{ borderTop: `1px solid ${C.line}` }}>
            <td style={{ padding: 6 }}>{l.description}{l.taxable ? <span style={{ color: C.sub }}> *</span> : ''}</td><td style={{ padding: 6, color: C.sub }}>{l.kind === 'fee' ? 'Fee' : 'Disbursement'}</td>
            <td style={{ padding: 6, textAlign: 'right' }}>{l.quantity}</td><td style={{ padding: 6, textAlign: 'right' }}>{fmt(l.unit_amount)}</td><td style={{ padding: 6, textAlign: 'right' }}>{fmt(l.line_total)}</td></tr>)}</tbody>
        </table>
      </div>
      <div style={{ marginLeft: 'auto', maxWidth: 320, marginTop: 12, fontSize: 14, display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 16px' }}>
        <span style={{ color: C.sub }}>Fees</span><span>{fmt(inv.subtotal_fees, cur)}</span>
        <span style={{ color: C.sub }}>Disbursements</span><span>{fmt(inv.subtotal_disbursements, cur)}</span>
        <span style={{ color: C.sub }}>{inv.tax_label}{inv.tax_rate != null ? ` (${inv.tax_rate}%)` : ''} on * lines</span><span>{fmt(inv.tax_amount, cur)}</span>
        <b>Total</b><b>{fmt(inv.total, cur)}</b>
        {inv.status !== 'draft' && <><span style={{ color: C.sub }}>Paid</span><span>{fmt(inv.amount_paid, cur)}</span><b>Balance</b><b style={{ color: inv.balance > 0 ? C.bad : C.ok }}>{fmt(inv.balance, cur)}</b></>}
      </div>
      {inv.notes && <p style={{ fontSize: 13.5, color: C.sub, whiteSpace: 'pre-wrap' }}>{inv.notes}</p>}
      {inv.status === 'void' && <div style={{ background: C.badBg, color: C.bad, borderRadius: 10, padding: 10, fontSize: 13.5, marginTop: 10 }}>Voided: {inv.void_reason}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        {inv.status === 'draft' && <>
          <button style={btn('secondary')} onClick={() => onEdit(inv)}>Edit</button>
          <button style={btn()} onClick={() => window.confirm('Issue this invoice? It gets the next number and can no longer be edited.') && act(() => api(`/api/billing/invoices/${inv.id}/issue`, { method: 'POST', body: '{}' }), 'Invoice issued')}>Issue</button>
          <button style={btn('danger')} onClick={() => window.confirm('Delete this draft?') && api(`/api/billing/invoices/${inv.id}`, { method: 'DELETE' }).then(() => { notify('ok', 'Draft deleted'); onDeleted() }, e => notify('error', e.message))}>Delete draft</button></>}
        {isOwner && inv.status === 'issued' && <button style={btn('danger')} onClick={() => { const reason = window.prompt('Reason for voiding (kept on record):'); if (reason) act(() => api(`/api/billing/invoices/${inv.id}/void`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Invoice voided') }}>Void</button>}
      </div>
    </div>
    {!['draft', 'void'].includes(inv.status) && <EmailBox inv={inv} notify={notify} />}
    {inv.status !== 'draft' && <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Payments</div>
      {inv.payments.length === 0 ? <div style={{ color: C.sub, fontSize: 14 }}>No payments yet.</div> : inv.payments.map(p =>
        <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderTop: `1px solid ${C.line}`, fontSize: 14, flexWrap: 'wrap' }}>
          <span>{day(p.paid_on)} · {METHOD_LABEL[p.method] || p.method}{p.reference ? ` · ${p.reference}` : ''}</span><b>{fmt(p.amount, cur)}</b></div>)}
      {['issued', 'part_paid'].includes(inv.status) && <form onSubmit={e => { e.preventDefault(); act(() => api(`/api/billing/invoices/${inv.id}/payments`, { method: 'POST', body: JSON.stringify(pay) }), 'Payment recorded') }} style={{ ...grid2, marginTop: 12, alignItems: 'end' }}>
        <Field label={`Amount (${cur})`}><input style={input} inputMode="decimal" value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} /></Field>
        <Field label="Method"><select style={input} value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })}>
          {(settings.methods || Object.keys(METHOD_LABEL)).map(m => <option key={m} value={m}>{METHOD_LABEL[m] || m}</option>)}</select></Field>
        <Field label="Reference"><input style={input} value={pay.reference} onChange={e => setPay({ ...pay, reference: e.target.value })} placeholder="e.g. bank ref / EcoCash ID" /></Field>
        <Field label="Date paid"><input style={input} type="date" value={pay.paid_on} onChange={e => setPay({ ...pay, paid_on: e.target.value })} /></Field>
        <button type="submit" style={btn()}>Record payment</button>
      </form>}
    </div>}
  </div>
}

function Settings({ settings, setSettings, isOwner, notify }) {
  const [f, setF] = useState(() => ({ ...settings, tax_rate: settings.tax_rate ?? '' }))
  const [fees, setFees] = useState([]); const [nf, setNf] = useState({ name: '', default_amount: '', taxable: true })
  const loadFees = useCallback(() => api('/api/billing/fee-items').then(d => setFees(d.items)).catch(() => {}), [])
  useEffect(() => { loadFees() }, [loadFees])
  const save = async e => { e.preventDefault(); try { const s = await api('/api/billing/settings', { method: 'PUT', body: JSON.stringify(f) }); setSettings(p => ({ ...p, ...s })); notify('ok', 'Billing settings saved') } catch (err) { notify('error', err.message) } }
  const T = (k, l, props = {}) => <Field label={l} span={props.span}><input style={input} value={f[k] ?? ''} disabled={!isOwner} onChange={e => setF({ ...f, [k]: e.target.value })} {...props.input} /></Field>
  return <div style={{ display: 'grid', gap: 16 }}>
    <form onSubmit={save} style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>Invoice settings</div>
      <div style={{ fontSize: 13, color: C.sub, marginBottom: 12 }}>Printed on every invoice. Tax on fees is only added if you set a rate — confirm the correct rate with your accountant.</div>
      <div style={grid2}>
        {T('business_name', 'Business name on invoices')} {T('invoice_prefix', 'Invoice number prefix')}
        {T('tin', 'TIN')} {T('vat_number', 'VAT number')} {T('phone', 'Phone')} {T('email', 'Email')}
        {T('address', 'Address', { span: true })}
        <Field label="Default currency"><select style={input} disabled={!isOwner} value={f.default_currency} onChange={e => setF({ ...f, default_currency: e.target.value })}>
          {(settings.currencies || ['USD']).map(c => <option key={c}>{c}</option>)}</select></Field>
        {T('tax_label', 'Tax name')} {T('tax_rate', 'Tax rate on taxable lines (%) — blank = none', { input: { inputMode: 'decimal' } })}
        {T('payment_terms_days', 'Payment terms (days)', { input: { inputMode: 'numeric' } })}
        <Field label="Bank / payment details" span><textarea style={{ ...input, minHeight: 60 }} disabled={!isOwner} value={f.bank_details ?? ''} onChange={e => setF({ ...f, bank_details: e.target.value })} /></Field>
        <Field label="Footer note" span><textarea style={{ ...input, minHeight: 44 }} disabled={!isOwner} value={f.footer_note ?? ''} onChange={e => setF({ ...f, footer_note: e.target.value })} /></Field>
      </div>
      {isOwner ? <button type="submit" style={{ ...btn(), marginTop: 14 }}>Save settings</button> : <div style={{ fontSize: 12.5, color: C.sub, marginTop: 10 }}>Only the company owner can change these.</div>}
    </form>
    <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Saved fees</div>
      {fees.map(x => <div key={x.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderTop: `1px solid ${C.line}`, fontSize: 14, flexWrap: 'wrap', opacity: x.active ? 1 : 0.5 }}>
        <span>{x.name}{x.default_amount != null ? ` · ${fmt(x.default_amount)}` : ''}{x.taxable ? ` · ${settings.tax_label}` : ''}</span>
        {isOwner && <button style={{ ...btn('secondary'), padding: '4px 10px', fontSize: 12.5 }} onClick={() => api(`/api/billing/fee-items/${x.id}`, { method: 'PUT', body: JSON.stringify({ active: !x.active }) }).then(loadFees, e => notify('error', e.message))}>{x.active ? 'Hide' : 'Show'}</button>}</div>)}
      {isOwner && <form onSubmit={e => { e.preventDefault(); api('/api/billing/fee-items', { method: 'POST', body: JSON.stringify(nf) }).then(() => { setNf({ name: '', default_amount: '', taxable: true }); loadFees() }, err => notify('error', err.message)) }}
        style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }}>
        <input style={{ ...input, flex: '2 1 180px', width: 'auto' }} placeholder="e.g. Agency fee" value={nf.name} onChange={e => setNf({ ...nf, name: e.target.value })} aria-label="Fee name" />
        <input style={{ ...input, flex: '1 1 90px', width: 'auto' }} placeholder="Amount" inputMode="decimal" value={nf.default_amount} onChange={e => setNf({ ...nf, default_amount: e.target.value })} aria-label="Default amount" />
        <label style={{ fontSize: 13, display: 'flex', gap: 6 }}><input type="checkbox" checked={nf.taxable} onChange={e => setNf({ ...nf, taxable: e.target.checked })} /> {settings.tax_label}</label>
        <button type="submit" style={btn()}>Add</button></form>}
    </div>
  </div>
}

export default function Invoices() {
  const { user } = useAuth()
  const isOwner = user && ['company_owner', 'super_admin'].includes(user.role)
  const [params, setParams] = useSearchParams()
  const [list, setList] = useState(null)
  const [settings, setSettings] = useState(null)
  const [filter, setFilter] = useState('open')
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState(null)
  const notify = useCallback((type, text) => setMsg({ type, text }), [])
  const load = useCallback(() => api('/api/billing/invoices').then(d => setList(d.invoices)).catch(e => { setList([]); notify('error', e.message) }), [notify])
  useEffect(() => { load(); api('/api/billing/settings').then(setSettings).catch(e => notify('error', e.message)) }, [load, notify])
  const openId = params.get('open'), isNew = params.get('new') === '1', editId = params.get('edit'), tab = params.get('tab')
  const [editing, setEditing] = useState(null)
  useEffect(() => { if (editId) api(`/api/billing/invoices/${editId}`).then(setEditing).catch(e => notify('error', e.message)); else setEditing(null) }, [editId, notify])
  const go = p => setParams(p)
  const shown = useMemo(() => (list || []).filter(i => {
    const ok = filter === 'all' || (filter === 'open' ? ['issued', 'part_paid'].includes(i.status) : filter === 'overdue' ? i.overdue : i.status === filter)
    const t = q.trim().toLowerCase()
    return ok && (!t || [i.number, i.client_name, i.shipment_reference].some(v => v && String(v).toLowerCase().includes(t)))
  }), [list, filter, q])
  const owed = useMemo(() => { const by = {}; for (const i of list || []) if (['issued', 'part_paid'].includes(i.status)) by[i.currency] = (by[i.currency] || 0) + Math.round(i.balance * 100); return Object.entries(by) }, [list])
  return <div style={{ padding: 'clamp(16px, 3vw, 24px)', background: C.bg, minHeight: '100%', color: C.text, fontFamily: "'Inter', sans-serif", boxSizing: 'border-box' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
      <div><h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 4px' }}>Invoices</h1>
        <div style={{ fontSize: 14, color: C.sub }}>Bill clients for your fees and the duties you paid for them.{owed.length > 0 && <> · Owed to you: <b style={{ color: C.text }}>{owed.map(([c, v]) => fmt(v / 100, c)).join(' · ')}</b></>}</div></div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={btn('secondary')} onClick={() => go({ tab: 'settings' })}>Settings & fees</button>
        <button style={btn()} onClick={() => go({ new: '1' })}>+ New invoice</button></div>
    </div>
    <Notice msg={msg} onClose={() => setMsg(null)} />
    {settings && settings.tax_rate == null && !settings.business_name && tab !== 'settings' &&
      <div style={{ ...card, background: C.warnBg, borderColor: '#FCD34D', marginBottom: 16, fontSize: 14 }}>Set your business details, invoice prefix and tax rate under <button style={{ border: 'none', background: 'none', color: C.accent, cursor: 'pointer', padding: 0, font: 'inherit', textDecoration: 'underline' }} onClick={() => go({ tab: 'settings' })}>Settings & fees</button> before issuing your first invoice.</div>}
    {tab === 'settings' && settings ? <Settings settings={settings} setSettings={setSettings} isOwner={isOwner} notify={notify} /> :
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', alignItems: 'start' }}>
      <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: 12, borderBottom: `1px solid ${C.line}`, display: 'grid', gap: 8 }}>
          <input style={input} placeholder="Search number, client, shipment" value={q} onChange={e => setQ(e.target.value)} aria-label="Search invoices" />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{[['open', 'Unpaid'], ['overdue', 'Overdue'], ['draft', 'Drafts'], ['paid', 'Paid'], ['all', 'All']].map(([v, l]) =>
            <button key={v} onClick={() => setFilter(v)} style={{ ...btn(filter === v ? 'primary' : 'secondary'), padding: '5px 12px', fontSize: 13 }}>{l}</button>)}</div></div>
        <div style={{ maxHeight: '64vh', overflowY: 'auto' }}>
          {list === null ? <div style={{ padding: 16, color: C.sub }}>Loading…</div>
            : shown.length === 0 ? <div style={{ padding: 16, color: C.sub, fontSize: 14 }}>No invoices here.</div>
            : shown.map(i => <button key={i.id} onClick={() => go({ open: String(i.id) })} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 16px', border: 'none',
                borderBottom: `1px solid ${C.line}`, background: openId === String(i.id) ? C.accentBg : '#fff', cursor: 'pointer', fontFamily: 'inherit', color: C.text }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}><b style={{ fontSize: 14 }}>{i.number || 'Draft'}</b><StatusChip inv={i} /></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, color: C.sub, marginTop: 2 }}>
                  <span style={{ overflowWrap: 'anywhere' }}>{[i.client_name, i.shipment_reference].filter(Boolean).join(' · ')}</span>
                  <span style={{ whiteSpace: 'nowrap' }}>{fmt(['issued', 'part_paid'].includes(i.status) ? i.balance : i.total, i.currency)}</span></div>
              </button>)}
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        {!settings ? <div style={card}>Loading…</div>
          : isNew ? <Editor preset={{ client: params.get('client'), shipment: params.get('shipment') }} settings={settings} notify={notify} onCancel={() => go({})} onSaved={inv => { load(); go({ open: String(inv.id) }) }} />
          : editId ? (editing ? <Editor key={editing.id} initial={editing} preset={{}} settings={settings} notify={notify} onCancel={() => go({ open: editId })} onSaved={inv => { load(); go({ open: String(inv.id) }) }} /> : <div style={card}>Loading…</div>)
          : openId ? <View id={openId} settings={settings} isOwner={isOwner} notify={notify} onChanged={load} onEdit={inv => go({ edit: String(inv.id) })} onDeleted={() => { load(); go({}) }} />
          : <div style={{ ...card, color: C.sub, fontSize: 14 }}>Select an invoice, or create a new one.</div>}
      </div>
    </div>}
  </div>
}
