import { useState, useEffect, useCallback, Fragment } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { C, card, input, btn, chip, api, day, Notice, Field, grid2 } from '../components/shipments/ui.jsx'
import SupplierWebProfile from '../components/suppliers/SupplierWebProfile.jsx'

/* ── Clients (importers) and suppliers register ───────────────────────────── */

const CLIENT_BLANK = { name: '', tin: '', vat_number: '', contact_person: '', email: '', phone: '', wa_id: '', address: '', notes: '' }
const SUPPLIER_BLANK = { name: '', country: '', address: '', email: '', phone: '', notes: '' }

const CLIENT_FIELDS = [
  ['name', 'Company / importer name *', true], ['tin', 'TIN'], ['vat_number', 'VAT number'], ['contact_person', 'Contact person'],
  ['email', 'Email'], ['phone', 'Phone'], ['wa_id', 'WhatsApp (e.g. 263771234567)'], ['address', 'Address', true], ['notes', 'Notes', true],
]
const SUPPLIER_FIELDS = [
  ['name', 'Supplier name *', true], ['country', 'Country'], ['email', 'Email'], ['phone', 'Phone'], ['address', 'Address', true], ['notes', 'Notes', true],
]

function RecordForm({ kind, initial, onSaved, onCancel, notify }) {
  const fields = kind === 'clients' ? CLIENT_FIELDS : SUPPLIER_FIELDS
  const [f, setF] = useState(() => {
    const base = kind === 'clients' ? CLIENT_BLANK : SUPPLIER_BLANK
    return Object.fromEntries(Object.keys(base).map(k => [k, (initial && initial[k]) || '']))
  })
  const [busy, setBusy] = useState(false)
  const save = async e => {
    e.preventDefault()
    if (!f.name.trim()) return notify('error', 'Name is required')
    setBusy(true)
    try {
      const rec = initial
        ? await api(`/api/${kind}/${initial.id}`, { method: 'PUT', body: JSON.stringify(f) })
        : await api(`/api/${kind}`, { method: 'POST', body: JSON.stringify(f) })
      notify('ok', `${rec.name} saved`)
      onSaved(rec)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }
  return <form onSubmit={save} style={card}>
    <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 14 }}>{initial ? `Edit ${initial.name}` : kind === 'clients' ? 'New client' : 'New supplier'}</div>
    <div style={grid2}>
      {fields.map(([k, l, span]) => <Field key={k} label={l} span={span}>
        {k === 'notes' || k === 'address'
          ? <textarea style={{ ...input, minHeight: k === 'notes' ? 70 : 44, resize: 'vertical' }} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} />
          : <input style={input} value={f[k]} type={k === 'email' ? 'email' : 'text'} autoFocus={k === 'name' && !initial}
              onChange={e => setF({ ...f, [k]: e.target.value })} />}
      </Field>)}
    </div>
    <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
      <button type="submit" style={btn()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      <button type="button" style={btn('secondary')} onClick={onCancel}>Cancel</button>
    </div>
  </form>
}

const money = (v, c) => `${c} ${Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
function ClientAccount({ client, onNavigate }) {
  const [bal, setBal] = useState(null)
  useEffect(() => { api(`/api/billing/clients/${client.id}/balance`).then(setBal).catch(() => setBal({ by_currency: {}, open_invoices: 0 })) }, [client.id])
  const rows = bal ? Object.entries(bal.by_currency) : []
  return <div style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
      <div style={{ fontWeight: 700, fontSize: 16 }}>Account</div>
      <button style={btn('secondary')} onClick={() => onNavigate(`/invoices?new=1&client=${client.id}`)}>New invoice</button></div>
    {!bal ? <div style={{ color: C.sub, fontSize: 14 }}>Loading…</div> : rows.length === 0 ? <div style={{ color: C.sub, fontSize: 14 }}>Nothing owed.</div>
      : rows.map(([cur, b]) => <div key={cur} style={{ fontSize: 14, padding: '4px 0' }}>Owes <b>{money(b.outstanding, cur)}</b> on {b.open_invoices} invoice{b.open_invoices === 1 ? '' : 's'}
          {b.overdue > 0 && <span style={{ ...chip(C.bad, C.badBg), marginLeft: 8 }}>{money(b.overdue, cur)} OVERDUE</span>}</div>)}
  </div>
}

function Detail({ kind, id, isOwner, onEdit, onChanged, onNavigate, notify }) {
  const [d, setD] = useState(null)
  const load = useCallback(() => api(`/api/${kind}/${id}`).then(setD).catch(e => notify('error', e.message)), [kind, id, notify])
  useEffect(() => { setD(null); load() }, [load])
  if (!d) return <div style={card}>Loading…</div>
  const r = d.record
  const archive = async archived => {
    if (archived && !window.confirm(`Archive ${r.name}? Existing shipment files stay linked.`)) return
    try { await api(`/api/${kind}/${r.id}/archive`, { method: 'POST', body: JSON.stringify({ archived }) }); notify('ok', archived ? 'Archived' : 'Restored'); load(); onChanged() }
    catch (e) { notify('error', e.message) }
  }
  const rows = (kind === 'clients'
    ? [['TIN', r.tin], ['VAT number', r.vat_number], ['Contact', r.contact_person], ['Email', r.email], ['Phone', r.phone], ['WhatsApp', r.wa_id && `+${r.wa_id}`], ['Address', r.address]]
    : [['Country', r.country], ['Email', r.email], ['Phone', r.phone], ['Address', r.address]]).filter(([, v]) => v)
  return <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
    <div style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 18, overflowWrap: 'anywhere' }}>{r.name}</div>
          {r.archived_at && <span style={{ ...chip(C.sub, '#F1F5F9'), marginTop: 6 }}>ARCHIVED</span>}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button style={btn('secondary')} onClick={() => onEdit(r)}>Edit</button>
          {isOwner && (r.archived_at
            ? <button style={btn('secondary')} onClick={() => archive(false)}>Restore</button>
            : <button style={btn('danger')} onClick={() => archive(true)}>Archive</button>)}
        </div>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, max-content) 1fr', gap: '6px 14px', margin: '14px 0 0', fontSize: 14 }}>
        {rows.length ? rows.map(([k, v]) => <Fragment key={k}><dt style={{ color: C.sub }}>{k}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{v}</dd></Fragment>)
          : <dd style={{ margin: 0, color: C.sub, gridColumn: '1 / -1' }}>No contact details yet.</dd>}
      </dl>
      {r.notes && <p style={{ fontSize: 14, color: C.sub, whiteSpace: 'pre-wrap', margin: '12px 0 0' }}>{r.notes}</p>}
    </div>
    {kind === 'suppliers' && !r.archived_at && <SupplierWebProfile supplier={r} notify={notify} onUpdated={() => { load(); onChanged() }} />}
    {kind === 'clients' && <ClientAccount client={r} onNavigate={onNavigate} />}
    {kind === 'clients' && <div style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <div style={{ fontWeight: 700, fontSize: 16 }}>Shipment files ({d.shipments.length})</div>
        {!r.archived_at && <button style={btn()} onClick={() => onNavigate(`/shipments?new=1&client=${r.id}`)}>New shipment file</button>}
      </div>
      {d.shipments.length === 0 ? <div style={{ color: C.sub, fontSize: 14 }}>No shipment files for this client yet.</div> :
        d.shipments.map(s => <button key={s.id} onClick={() => onNavigate(`/shipments?open=${s.id}`)}
          style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 8, padding: '10px 0', border: 'none', borderTop: `1px solid ${C.line}`,
                   background: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: C.text }}>
          <span style={{ minWidth: 0 }}><b>{s.reference}</b> <span style={{ color: C.sub, fontSize: 13 }}>{s.transport_mode} · {day(s.created_at)}</span></span>
          <span style={chip(C.accent, C.accentBg)}>{String(s.current_status).replace(/_/g, ' ')}</span>
        </button>)}
    </div>}
  </div>
}

export default function Clients({ onNavigate }) {
  const { user } = useAuth()
  const isOwner = user && ['company_owner', 'super_admin'].includes(user.role)
  const [kind, setKind] = useState('clients')
  const [q, setQ] = useState('')
  const [archived, setArchived] = useState(false)
  const [list, setList] = useState(null)
  const [view, setView] = useState({ mode: 'none' })   // none | new | edit | detail
  const [msg, setMsg] = useState(null)
  const notify = useCallback((type, text) => setMsg({ type, text }), [])
  const go = onNavigate || (p => { window.location.href = p })

  const load = useCallback(() => {
    const qs = new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(archived ? { archived: '1' } : {}) }).toString()
    api(`/api/${kind}${qs ? `?${qs}` : ''}`).then(d => setList(d[kind])).catch(e => { setList([]); notify('error', e.message) })
  }, [kind, q, archived, notify])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])
  useEffect(() => { setView({ mode: 'none' }) }, [kind])

  return <div style={{ padding: 'clamp(16px, 3vw, 24px)', background: C.bg, minHeight: '100%', color: C.text, fontFamily: "'Inter', sans-serif", boxSizing: 'border-box' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 4px' }}>Clients</h1>
        <div style={{ fontSize: 14, color: C.sub }}>Your importers and their suppliers. Shipment files link to these records.</div>
      </div>
      <button style={btn()} onClick={() => setView({ mode: 'new' })}>{kind === 'clients' ? '+ New client' : '+ New supplier'}</button>
    </div>
    <div role="tablist" style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
      {[['clients', 'Clients (importers)'], ['suppliers', 'Suppliers']].map(([id, l]) =>
        <button key={id} role="tab" aria-selected={kind === id} onClick={() => setKind(id)} style={{ ...btn(kind === id ? 'primary' : 'secondary'), padding: '7px 14px' }}>{l}</button>)}
    </div>
    <Notice msg={msg} onClose={() => setMsg(null)} />
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', alignItems: 'start' }}>
      <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: 14, borderBottom: `1px solid ${C.line}`, display: 'grid', gap: 8 }}>
          <input style={input} placeholder={kind === 'clients' ? 'Search name, TIN or contact' : 'Search name or country'} value={q}
            onChange={e => setQ(e.target.value)} aria-label="Search" />
          <label style={{ fontSize: 13, color: C.sub, display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} /> Show archived</label>
        </div>
        <div style={{ maxHeight: '62vh', overflowY: 'auto' }}>
          {list === null ? <div style={{ padding: 16, color: C.sub, fontSize: 14 }}>Loading…</div>
            : list.length === 0 ? <div style={{ padding: 16, color: C.sub, fontSize: 14 }}>
                {q ? 'No matches.' : kind === 'clients' ? 'No clients yet. Add your first importer to start opening shipment files for them.' : 'No suppliers yet.'}</div>
            : list.map(r => {
              const active = view.mode === 'detail' && view.id === r.id
              return <button key={r.id} onClick={() => setView({ mode: 'detail', id: r.id })}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 16px', border: 'none', borderBottom: `1px solid ${C.line}`,
                         background: active ? C.accentBg : '#fff', cursor: 'pointer', fontFamily: 'inherit', color: C.text }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <b style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{r.name}</b>
                  {kind === 'clients' && <span style={{ fontSize: 12, color: C.sub, whiteSpace: 'nowrap' }}>{Number(r.shipment_count || 0)} file{Number(r.shipment_count) === 1 ? '' : 's'}</span>}
                </div>
                <div style={{ fontSize: 12, color: C.sub }}>{kind === 'clients' ? [r.tin && `TIN ${r.tin}`, r.contact_person].filter(Boolean).join(' · ') || '—' : r.country || '—'}</div>
              </button>
            })}
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        {view.mode === 'none' && <div style={{ ...card, color: C.sub, fontSize: 14 }}>Select a {kind === 'clients' ? 'client' : 'supplier'} to see details{kind === 'clients' ? ' and shipment files' : ''}.</div>}
        {(view.mode === 'new' || view.mode === 'edit') && <RecordForm key={`${view.mode}-${view.record ? view.record.id : 'new'}`} kind={kind} initial={view.record} notify={notify}
          onCancel={() => setView(view.record ? { mode: 'detail', id: view.record.id } : { mode: 'none' })}
          onSaved={rec => { load(); setView({ mode: 'detail', id: rec.id }) }} />}
        {view.mode === 'detail' && <Detail kind={kind} id={view.id} isOwner={isOwner} notify={notify} onChanged={load} onNavigate={go}
          onEdit={rec => setView({ mode: 'edit', record: rec })} />}
      </div>
    </div>
  </div>
}
