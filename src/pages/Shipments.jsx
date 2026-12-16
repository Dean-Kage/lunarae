import { useState, useEffect, useCallback, useMemo, Fragment } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { C, card, input, btn, chip, api, when, day, dateInput, saveDocument, Notice, Field, grid2, MODES } from '../components/shipments/ui.jsx'

/* ── Shipment files: SI<port><YYYYMM><NNN> references, client/supplier, transport documents, uploads ── */

const statusLabel = (meta, s) => (meta && meta.events[s] ? meta.events[s].label : String(s || '').replace(/_/g, ' '))
const docLabel = (meta, mode) => (meta && meta.transport_docs[mode] ? meta.transport_docs[mode].label : 'Transport document number')

/* Quick add of a client or supplier without leaving the form. */
function QuickAdd({ kind, onCreated, notify }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ name: '', tin: '', wa_id: '', country: '' })
  const [busy, setBusy] = useState(false)
  if (!open) return <button type="button" style={{ ...btn('secondary'), padding: '6px 10px', fontSize: 12.5, marginTop: 6 }} onClick={() => setOpen(true)}>
    + New {kind === 'clients' ? 'client' : 'supplier'}</button>
  const save = async () => {
    if (!f.name.trim()) return notify('error', 'Name is required')
    setBusy(true)
    try {
      const body = kind === 'clients' ? { name: f.name, tin: f.tin, wa_id: f.wa_id } : { name: f.name, country: f.country }
      const rec = await api(`/api/${kind}`, { method: 'POST', body: JSON.stringify(body) })
      onCreated(rec); setOpen(false); setF({ name: '', tin: '', wa_id: '', country: '' })
    } catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }
  return <div style={{ border: `1px dashed ${C.line}`, borderRadius: 10, padding: 10, marginTop: 8, display: 'grid', gap: 8 }}>
    <input style={input} placeholder="Name *" value={f.name} autoFocus onChange={e => setF({ ...f, name: e.target.value })} />
    {kind === 'clients' ? <>
      <input style={input} placeholder="TIN" value={f.tin} onChange={e => setF({ ...f, tin: e.target.value })} />
      <input style={input} placeholder="WhatsApp (e.g. 263771234567)" value={f.wa_id} onChange={e => setF({ ...f, wa_id: e.target.value })} />
    </> : <input style={input} placeholder="Country" value={f.country} onChange={e => setF({ ...f, country: e.target.value })} />}
    <div style={{ display: 'flex', gap: 8 }}>
      <button type="button" style={btn()} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Add'}</button>
      <button type="button" style={btn('secondary')} onClick={() => setOpen(false)}>Cancel</button></div>
  </div>
}

function ShipmentForm({ initial, presetClient, meta, ports, clients, suppliers, setClients, setSuppliers, onSaved, onCancel, notify }) {
  const editing = !!initial
  const [f, setF] = useState(() => ({
    port_code: initial ? initial.port_code || '' : (ports.find(p => p.code === 'BB') || ports[0] || {}).code || '',
    client_id: initial ? initial.client_id || '' : presetClient || '',
    supplier_id: initial ? initial.supplier_id || '' : '',
    transport_mode: initial ? initial.transport_mode : 'road',
    transport_doc_number: initial ? initial.transport_doc_number || '' : '',
    container_numbers: initial ? initial.container_numbers || '' : '',
    vessel_or_flight: initial ? initial.vessel_or_flight || '' : '',
    vehicle_reg: initial ? initial.vehicle_reg || '' : '', driver_name: initial ? initial.driver_name || '' : '',
    origin: initial ? initial.origin || '' : '', destination: initial ? initial.destination || '' : '',
    expected_arrival: initial ? dateInput(initial.expected_arrival) : '',
    customer_wa_id: initial ? initial.customer_wa_id || '' : '', customer_opted_in: false, notes: initial ? initial.notes || '' : '',
  }))
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }))
  const client = clients.find(c => String(c.id) === String(f.client_id))
  const port = ports.find(p => p.code === f.port_code)
  const now = new Date()
  const preview = port ? `SI${port.code}${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}###` : ''

  const submit = async e => {
    e.preventDefault()
    if (!editing && !f.port_code) return notify('error', 'Choose the port of entry')
    setBusy(true)
    try {
      const body = { ...f, client_id: f.client_id || null, supplier_id: f.supplier_id || null, expected_arrival: f.expected_arrival || null }
      if (editing) { delete body.port_code; delete body.customer_opted_in }
      if (!body.customer_wa_id) delete body.customer_wa_id          // let the client's WhatsApp fill it in
      const s = editing
        ? await api(`/api/shipments/${initial.id}`, { method: 'PATCH', body: JSON.stringify(body) })
        : await api('/api/shipments', { method: 'POST', body: JSON.stringify(body) })
      notify('ok', editing ? `${s.reference} updated` : `Shipment file ${s.reference} opened`)
      onSaved(s)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }

  const m = f.transport_mode
  return <form onSubmit={submit} style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
      <div style={{ fontWeight: 700, fontSize: 16 }}>{editing ? `Edit ${initial.reference}` : 'New shipment file'}</div>
      {!editing && preview && <span style={chip(C.accent, C.accentBg)} title="The number is assigned when you save">Reference: {preview}</span>}
    </div>
    <div style={grid2}>
      {!editing && <Field label="Port of entry *">
        <select style={input} value={f.port_code} onChange={e => set('port_code', e.target.value)} required>
          <option value="">Choose…</option>
          {ports.filter(p => p.active).map(p => <option key={p.code} value={p.code}>{p.name} ({p.code})</option>)}
        </select></Field>}
      <Field label="Mode of transport">
        <div role="radiogroup" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {MODES.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={m === v} onClick={() => set('transport_mode', v)}
            style={{ ...btn(m === v ? 'primary' : 'secondary'), padding: '7px 12px' }}>{l}</button>)}
        </div></Field>
      <Field label="Importer (client)">
        <select style={input} value={f.client_id} onChange={e => set('client_id', e.target.value)}>
          <option value="">— Not linked —</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}{c.tin ? ` · ${c.tin}` : ''}</option>)}
        </select>
        <QuickAdd kind="clients" notify={notify} onCreated={c => { setClients(list => [...list, c].sort((a, b) => a.name.localeCompare(b.name))); set('client_id', c.id) }} />
      </Field>
      <Field label="Supplier">
        <select style={input} value={f.supplier_id} onChange={e => set('supplier_id', e.target.value)}>
          <option value="">— Not linked —</option>
          {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}{s.country ? ` · ${s.country}` : ''}</option>)}
        </select>
        <QuickAdd kind="suppliers" notify={notify} onCreated={s => { setSuppliers(list => [...list, s].sort((a, b) => a.name.localeCompare(b.name))); set('supplier_id', s.id) }} />
      </Field>
      <Field label={docLabel(meta, m)}>
        <input style={input} value={f.transport_doc_number} onChange={e => set('transport_doc_number', e.target.value)}
          placeholder={m === 'sea' ? 'e.g. MAEU123456789' : m === 'air' ? 'e.g. 176-12345675' : ''} /></Field>
      {(m === 'sea' || m === 'rail') && <Field label="Container number(s)">
        <input style={input} value={f.container_numbers} onChange={e => set('container_numbers', e.target.value)} placeholder="e.g. MSKU1234567, MSKU7654321" /></Field>}
      {(m === 'sea' || m === 'air') && <Field label={m === 'sea' ? 'Vessel / voyage' : 'Flight number'}>
        <input style={input} value={f.vessel_or_flight} onChange={e => set('vessel_or_flight', e.target.value)} /></Field>}
      {m === 'road' && <>
        <Field label="Truck registration"><input style={input} value={f.vehicle_reg} onChange={e => set('vehicle_reg', e.target.value)} /></Field>
        <Field label="Driver"><input style={input} value={f.driver_name} onChange={e => set('driver_name', e.target.value)} /></Field>
      </>}
      <Field label="Origin"><input style={input} value={f.origin} onChange={e => set('origin', e.target.value)} placeholder="e.g. Durban, ZA" /></Field>
      <Field label="Destination"><input style={input} value={f.destination} onChange={e => set('destination', e.target.value)} placeholder="e.g. Harare" /></Field>
      <Field label="Expected arrival"><input style={input} type="date" value={f.expected_arrival} onChange={e => set('expected_arrival', e.target.value)} /></Field>
      <Field label="Customer WhatsApp for updates">
        <input style={input} value={f.customer_wa_id} onChange={e => set('customer_wa_id', e.target.value)}
          placeholder={client && client.wa_id ? `Client's number: ${client.wa_id}` : 'e.g. 263771234567'} /></Field>
      <Field label="Notes" span><textarea style={{ ...input, minHeight: 60, resize: 'vertical' }} value={f.notes} onChange={e => set('notes', e.target.value)} /></Field>
    </div>
    {!editing && <label style={{ display: 'flex', gap: 8, fontSize: 13, margin: '12px 0 0', color: C.sub, alignItems: 'flex-start' }}>
      <input type="checkbox" checked={f.customer_opted_in} onChange={e => set('customer_opted_in', e.target.checked)} style={{ marginTop: 2 }} />
      The customer agreed to receive WhatsApp shipment updates (needed before any update is sent).</label>}
    <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
      <button type="submit" style={btn()} disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Open shipment file'}</button>
      <button type="button" style={btn('secondary')} onClick={onCancel}>Cancel</button>
    </div>
  </form>
}

function Checklist({ checklist }) {
  const items = [['commercial_invoice', 'Commercial invoice'], ['transport_document', 'Transport document'], ['client', 'Client linked'],
                 ['boe', 'Bill of Entry'], ['permits', 'Permit / licence']]
  return <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
    {items.filter(([k]) => checklist[k] !== null && checklist[k] !== undefined)
      .map(([k, l]) => <span key={k} style={chip(checklist[k] ? C.ok : C.warn, checklist[k] ? C.okBg : C.warnBg)}>{checklist[k] ? '✓' : '!'} {l}</span>)}
  </div>
}

const usd = v => (v == null ? '—' : `USD ${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)

function BoeSection({ data, notify, reload, onPrepare }) {
  const s = data.shipment
  const [cands, setCands] = useState(null)
  const [pick, setPick] = useState('')
  const loadCands = () => api(`/api/shipments/${s.id}/boe-candidates`).then(d => setCands(d.boes)).catch(e => notify('error', e.message))
  const link = async () => {
    if (!pick) return
    try { await api(`/api/shipments/${s.id}/boes`, { method: 'POST', body: JSON.stringify({ boe_id: Number(pick) }) }); notify('ok', `Bill of Entry #${pick} linked`); setCands(null); setPick(''); reload() }
    catch (e) { notify('error', e.message) }
  }
  const unlink = async id => {
    if (!window.confirm(`Unlink Bill of Entry #${id} from ${s.reference}? The BOE itself is kept.`)) return
    try { await api(`/api/shipments/${s.id}/boes/${id}`, { method: 'DELETE' }); notify('ok', 'Unlinked'); reload() } catch (e) { notify('error', e.message) }
  }
  const latest = data.boes[0]
  return <div style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
      <div style={{ fontWeight: 700, fontSize: 16 }}>Bill of Entry</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={btn()} onClick={onPrepare}>{latest ? 'Prepare new BOE' : 'Prepare BOE'}</button>
        {cands === null && <button style={btn('secondary')} onClick={loadCands}>Link a saved BOE</button>}
      </div>
    </div>
    {cands !== null && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
      <select style={{ ...input, flex: '1 1 220px', width: 'auto' }} value={pick} onChange={e => setPick(e.target.value)} aria-label="Saved Bills of Entry">
        <option value="">{cands.length ? 'Choose a saved BOE…' : 'No unlinked BOEs'}</option>
        {cands.map(b => <option key={b.boe_id} value={b.boe_id}>#{b.boe_id} · {b.importer || '—'} · {usd(b.total_payable_usd)} · {day(b.created_at)}</option>)}
      </select>
      <button style={btn()} disabled={!pick} onClick={link}>Link</button>
      <button style={btn('secondary')} onClick={() => { setCands(null); setPick('') }}>Cancel</button>
    </div>}
    {!latest ? <div style={{ color: C.sub, fontSize: 14 }}>No Bill of Entry yet. Prepare one from the invoice; choose this file in the BOE page's “Shipment file” box so it links automatically.</div> : <>
      <div style={{ fontSize: 13, color: C.sub, marginBottom: 8 }}>BOE #{latest.boe_id} · {day(latest.created_at)} · {latest.line_count} line{latest.line_count === 1 ? '' : 's'}
        {latest.ready_to_register === false && <span style={{ ...chip(C.warn, C.warnBg), marginLeft: 8 }}>NOT READY TO REGISTER</span>}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10, marginBottom: 12 }}>
        {[['Customs duty', latest.totals.customs_duty_usd], ['VAT', latest.totals.vat_usd], ['Total payable', latest.totals.total_payable_usd]].map(([k, v]) =>
          <div key={k} style={{ background: '#F8FAFC', borderRadius: 10, padding: '10px 12px' }}>
            <div style={{ fontSize: 12, color: C.sub }}>{k}</div><div style={{ fontWeight: 800, fontSize: 16 }}>{usd(v)}</div></div>)}
      </div>
      {latest.totals.total_payable_zwg != null && <div style={{ fontSize: 12.5, color: C.sub, marginBottom: 10 }}>Total payable (ZWG): {Number(latest.totals.total_payable_zwg).toLocaleString()}</div>}
      {[['Import licence required', latest.licence_lines, C.bad, C.badBg], ['CBCA inspection required', latest.cbca_lines, C.warn, C.warnBg], ['Classification needs review', latest.review_lines, C.accent, C.accentBg]]
        .filter(([, lines]) => lines.length).map(([title, lines, c, bg]) => <div key={title} style={{ background: bg, borderRadius: 10, padding: '10px 12px', marginBottom: 8, fontSize: 13.5 }}>
          <b style={{ color: c }}>{title}</b>
          {lines.map(l => <div key={l.line_no} style={{ overflowWrap: 'anywhere' }}>Line {l.line_no}: {l.description}{l.hs_code ? ` (${l.hs_code})` : ''}</div>)}
        </div>)}
      {latest.compliance_alerts.length > 0 && <ul style={{ margin: '0 0 8px', paddingLeft: 18, fontSize: 13.5, color: C.text }}>
        {latest.compliance_alerts.map((a, i) => <li key={i}>{a}</li>)}</ul>}
      <div style={{ fontSize: 12, color: C.muted }}>Figures are as saved by the BOE page; they are not recalculated here.</div>
      {data.boes.map((b, i) => <div key={b.boe_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderTop: `1px solid ${C.line}`, marginTop: i ? 0 : 10, fontSize: 13.5, flexWrap: 'wrap' }}>
        <span>#{b.boe_id} · {day(b.created_at)} · {usd(b.totals.total_payable_usd)} {i === 0 && <span style={chip(C.ok, C.okBg)}>LATEST</span>}</span>
        <button style={{ ...btn('secondary'), padding: '4px 10px', fontSize: 12.5 }} onClick={() => unlink(b.boe_id)}>Unlink</button></div>)}
    </>}
  </div>
}

function Documents({ data, meta, notify, reload }) {
  const s = data.shipment
  const [type, setType] = useState(data.checklist.commercial_invoice ? 'packing_list' : 'commercial_invoice')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [inputKey, setInputKey] = useState(0)
  const upload = async e => {
    e.preventDefault()
    if (!file) return notify('error', 'Choose a file first')
    if (meta && file.size > meta.max_upload_mb * 1048576) return notify('error', `File is larger than ${meta.max_upload_mb} MB`)
    setBusy(true)
    try {
      const fd = new FormData(); fd.append('doc_type', type); fd.append('file', file)
      await api(`/api/shipments/${s.id}/documents`, { method: 'POST', body: fd })
      notify('ok', `${file.name} attached`); setFile(null); setInputKey(k => k + 1); reload()
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }
  return <div style={card}>
    <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Documents</div>
    {data.documents.length === 0 ? <div style={{ color: C.sub, fontSize: 14, marginBottom: 12 }}>No documents yet. Attach the commercial invoice first.</div> :
      data.documents.map(d => <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderTop: `1px solid ${C.line}`, fontSize: 14, flexWrap: 'wrap' }}>
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><b>{(meta && meta.doc_types[d.doc_type]) || (d.source === 'whatsapp' ? 'Received on WhatsApp' : 'Document')}</b>
          <br /><span style={{ fontSize: 12.5, color: C.sub }}>{d.filename || d.mime_type} · {day(d.created_at)}</span></span>
        {d.downloadable ? <button type="button" style={{ ...btn('secondary'), alignSelf: 'center' }}
            onClick={() => saveDocument(s.id, d).catch(err => notify('error', err.message))}>Download</button>
          : <span style={{ fontSize: 12, color: C.sub, alignSelf: 'center' }}>{d.status}</span>}
      </div>)}
    <form onSubmit={upload} style={{ display: 'grid', gap: 8, marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', alignItems: 'end' }}>
      <Field label="Document type">
        <select style={input} value={type} onChange={e => setType(e.target.value)}>
          {meta && Object.entries(meta.doc_types).filter(([k]) => k !== 'boe').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select></Field>
      <Field label={`File (PDF, image, Word, Excel · max ${meta ? meta.max_upload_mb : 15} MB)`}>
        <input key={inputKey} type="file" accept={meta ? meta.upload_accept : undefined} style={{ ...input, padding: 7 }} onChange={e => setFile(e.target.files[0] || null)} /></Field>
      <button type="submit" style={btn()} disabled={busy || !file}>{busy ? 'Uploading…' : 'Attach'}</button>
    </form>
  </div>
}

const money = (v, c) => `${c} ${Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
function FileInvoices({ shipment, onOpen }) {
  const [list, setList] = useState(null)
  useEffect(() => { api(`/api/billing/invoices?shipment_id=${shipment.id}`).then(d => setList(d.invoices)).catch(() => setList([])) }, [shipment.id])
  return <div style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
      <div style={{ fontWeight: 700, fontSize: 16 }}>Billing</div>
      <button style={btn('secondary')} onClick={() => onOpen(`/invoices?new=1&shipment=${shipment.id}${shipment.client_id ? `&client=${shipment.client_id}` : ''}`)}>Create invoice</button></div>
    {list === null ? <div style={{ color: C.sub, fontSize: 14 }}>Loading…</div> : list.length === 0
      ? <div style={{ color: C.sub, fontSize: 14 }}>No invoice for this file yet. Add your fees, then “Duties from BOE” to bill the duty and VAT you paid.</div>
      : list.map(i => <button key={i.id} onClick={() => onOpen(`/invoices?open=${i.id}`)} style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 8, padding: '10px 0',
          border: 'none', borderTop: `1px solid ${C.line}`, background: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: C.text, flexWrap: 'wrap' }}>
          <span><b>{i.number || 'Draft'}</b> <span style={{ fontSize: 13, color: C.sub }}>{money(i.total, i.currency)}</span></span>
          <span style={chip(i.status === 'paid' ? C.ok : i.overdue ? C.bad : C.warn, i.status === 'paid' ? C.okBg : i.overdue ? C.badBg : C.warnBg)}>
            {i.status === 'paid' ? 'PAID' : i.status === 'void' ? 'VOID' : i.status === 'draft' ? 'DRAFT' : i.overdue ? 'OVERDUE' : `OWES ${money(i.balance, i.currency)}`}</span></button>)}
  </div>
}

function ShipmentDetail({ id, meta, onEdit, notify, onChanged, onPrepareBoe, onOpen }) {
  const [data, setData] = useState(null)
  const [ev, setEv] = useState({ event_type: 'in_transit', location: '', note: '' })
  const [link, setLink] = useState(null)
  const load = useCallback(() => api(`/api/shipments/${id}`).then(setData).catch(e => notify('error', e.message)), [id, notify])
  useEffect(() => { setData(null); setLink(null); load() }, [load])
  if (!data) return <div style={card}>Loading…</div>
  const s = data.shipment
  const addEv = async e => {
    e.preventDefault()
    try { await api(`/api/shipments/${s.id}/events`, { method: 'POST', body: JSON.stringify(ev) }); notify('ok', 'Status updated'); setEv({ ...ev, location: '', note: '' }); load(); onChanged() }
    catch (err) { notify('error', err.message) }
  }
  const mkLink = async () => { try { setLink(await api(`/api/shipments/${s.id}/tracking-link`, { method: 'POST', body: JSON.stringify({ days: 30 }) })) } catch (e) { notify('error', e.message) } }
  const info = [
    ['Importer', data.client ? data.client.name : s.customer_name], ['Supplier', data.supplier && data.supplier.name],
    ['Port of entry', s.border_post], ['Mode', s.transport_mode], [docLabel(meta, s.transport_mode).replace(/ number$/, ''), s.transport_doc_number],
    ['Containers', s.container_numbers], [s.transport_mode === 'air' ? 'Flight' : 'Vessel / voyage', s.vessel_or_flight],
    ['Truck', [s.vehicle_reg, s.driver_name].filter(Boolean).join(' · ')], ['Route', (s.origin || s.destination) && `${s.origin || '—'} → ${s.destination || '—'}`],
    ['Expected arrival', s.expected_arrival && day(s.expected_arrival)], ['Customer WhatsApp', s.customer_wa_id && `+${s.customer_wa_id}`],
  ].filter(([, v]) => v)
  return <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
    <div style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div><div style={{ fontWeight: 800, fontSize: 20, letterSpacing: '0.01em' }}>{s.reference}</div>
          <div style={{ fontSize: 12.5, color: C.sub }}>Opened {day(s.created_at)}</div></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={chip(C.accent, C.accentBg)}>{statusLabel(meta, s.current_status)}</span>
          <button style={btn('secondary')} onClick={() => onEdit(s)}>Edit</button></div>
      </div>
      <div style={{ margin: '12px 0' }}><Checklist checklist={data.checklist} /></div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, max-content) 1fr', gap: '6px 14px', margin: 0, fontSize: 14 }}>
        {info.map(([k, v]) => <Fragment key={k}><dt style={{ color: C.sub }}>{k}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere', textTransform: k === 'Mode' ? 'capitalize' : 'none' }}>{v}</dd></Fragment>)}
      </dl>
      {s.notes && <p style={{ fontSize: 14, color: C.sub, whiteSpace: 'pre-wrap', margin: '12px 0 0' }}>{s.notes}</p>}
    </div>
    <BoeSection data={data} notify={notify} reload={() => { load(); onChanged() }} onPrepare={() => onPrepareBoe(s)} />
    <div style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 16 }}>Transport</div>
        <button style={btn('secondary')} onClick={() => onOpen(`/trips?new=1&shipment=${s.id}`)}>Arrange transport</button></div>
      {(data.trips || []).length === 0 ? <div style={{ color: C.sub, fontSize: 14 }}>No trip yet. Use your own truck or request one from a partner transporter; the driver's updates will show on this file and the client's tracking page.</div>
        : data.trips.map(t => <button key={t.id} onClick={() => onOpen(`/trips?open=${t.id}`)} style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 8, padding: '10px 0',
            border: 'none', borderTop: `1px solid ${C.line}`, background: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: C.text, flexWrap: 'wrap' }}>
            <span><b>{t.reference}</b> <span style={{ fontSize: 13, color: C.sub }}>{t.carrier ? t.carrier.name : ''}{t.vehicle ? ` · ${t.vehicle.reg_number}` : ''}</span></span>
            <span style={chip(C.accent, C.accentBg)}>{t.status_label}</span></button>)}
    </div>
    <FileInvoices shipment={s} onOpen={onOpen} />
    <Documents data={data} meta={meta} notify={notify} reload={() => { load(); onChanged() }} />
    <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Timeline</div>
      {data.events.map(e => <div key={e.id} style={{ display: 'flex', gap: 10, padding: '6px 0', fontSize: 14 }}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: C.accent, marginTop: 6, flex: 'none' }} />
        <span style={{ minWidth: 0 }}><b>{e.label}</b>{e.location ? ` — ${e.location}` : ''}<br />
          <span style={{ fontSize: 12, color: C.sub }}>{when(e.occurred_at)}{e.note ? ` · ${e.note}` : ''}</span></span></div>)}
      <form onSubmit={addEv} style={{ ...grid2, marginTop: 12 }}>
        <select style={input} value={ev.event_type} onChange={e => setEv({ ...ev, event_type: e.target.value })} aria-label="New status">
          {meta && Object.entries(meta.events).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <input style={input} placeholder="Location" value={ev.location} onChange={e => setEv({ ...ev, location: e.target.value })} />
        <input style={{ ...input, gridColumn: '1 / -1' }} placeholder="Note (e.g. documents needed)" value={ev.note} onChange={e => setEv({ ...ev, note: e.target.value })} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', gridColumn: '1 / -1' }}>
          <button type="submit" style={btn()}>Add status</button>
          <button type="button" style={btn('secondary')} onClick={mkLink}>Customer tracking link</button></div>
      </form>
      {link && <div style={{ marginTop: 10, fontSize: 13, overflowWrap: 'anywhere', background: '#F8FAFC', padding: 10, borderRadius: 8 }}>
        {link.url}<br /><span style={{ color: C.sub }}>Expires {when(link.expires_at)}. Share only with this customer.</span>
        <button type="button" style={{ ...btn('secondary'), marginLeft: 8, padding: '4px 10px', fontSize: 12 }}
          onClick={() => navigator.clipboard && navigator.clipboard.writeText(link.url).then(() => notify('ok', 'Link copied'))}>Copy</button></div>}
    </div>
  </div>
}

function PortsPanel({ ports, setPorts, notify, onClose }) {
  const [f, setF] = useState({ code: '', name: '' })
  const save = async (p) => {
    try { const r = await api('/api/entry-ports', { method: 'POST', body: JSON.stringify(p) }); setPorts(r.ports); notify('ok', `${p.name} (${String(p.code).toUpperCase()}) saved`); setF({ code: '', name: '' }) }
    catch (e) { notify('error', e.message) }
  }
  return <div style={card}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
      <div style={{ fontWeight: 700, fontSize: 16 }}>Ports of entry</div>
      <button style={btn('secondary')} onClick={onClose}>Close</button></div>
    <div style={{ fontSize: 13, color: C.sub, marginBottom: 12 }}>The code builds the file reference: SI + code + year + month + number, e.g. Beitbridge BB → SIBB202611001.</div>
    {ports.map(p => <div key={p.code} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderTop: `1px solid ${C.line}`, fontSize: 14, alignItems: 'center' }}>
      <span><b>{p.code}</b> · {p.name} {!p.active && <span style={chip(C.sub, '#F1F5F9')}>HIDDEN</span>}</span>
      <button style={{ ...btn('secondary'), padding: '5px 10px', fontSize: 12.5 }} onClick={() => save({ code: p.code, name: p.name, active: !p.active })}>{p.active ? 'Hide' : 'Show'}</button>
    </div>)}
    <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr auto', gap: 8, marginTop: 12 }}>
      <input style={input} placeholder="Code" maxLength={4} value={f.code} onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })} aria-label="Port code" />
      <input style={input} placeholder="Port name, e.g. Chirundu" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} aria-label="Port name" />
      <button style={btn()} onClick={() => save(f)}>Add</button></div>
  </div>
}

export default function Shipments() {
  const { user } = useAuth()
  const isOwner = user && ['company_owner', 'super_admin'].includes(user.role)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [meta, setMeta] = useState(null)
  const [ports, setPorts] = useState([])
  const [clients, setClients] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [list, setList] = useState(null)
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState(null)
  const notify = useCallback((type, text) => setMsg({ type, text }), [])

  const openId = params.get('open')
  const isNew = params.get('new') === '1'
  const editId = params.get('edit')
  const go = useCallback(next => setParams(next, { replace: false }), [setParams])

  const loadList = useCallback(() => api('/api/shipments').then(d => setList(d.shipments)).catch(e => { setList([]); notify('error', e.message) }), [notify])
  useEffect(() => {
    loadList()
    api('/api/shipments/meta').then(setMeta).catch(() => {})
    api('/api/entry-ports').then(d => setPorts(d.ports)).catch(e => notify('error', e.message))
    api('/api/clients').then(d => setClients(d.clients)).catch(() => {})
    api('/api/suppliers').then(d => setSuppliers(d.suppliers)).catch(() => {})
  }, [loadList, notify])

  const clientName = useMemo(() => Object.fromEntries(clients.map(c => [c.id, c.name])), [clients])
  const shown = (list || []).filter(s => {
    const t = q.trim().toLowerCase()
    return !t || [s.reference, s.customer_name, clientName[s.client_id], s.transport_doc_number, s.container_numbers].some(v => v && String(v).toLowerCase().includes(t))
  })
  const editing = editId && list ? list.find(s => String(s.id) === editId) : null

  return <div style={{ padding: 'clamp(16px, 3vw, 24px)', background: C.bg, minHeight: '100%', color: C.text, fontFamily: "'Inter', sans-serif", boxSizing: 'border-box' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 4px' }}>Shipments</h1>
        <div style={{ fontSize: 14, color: C.sub }}>One file per consignment: importer, supplier, transport document, invoice and status.</div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {isOwner && <button style={btn('secondary')} onClick={() => go({ ports: '1' })}>Ports of entry</button>}
        <button style={btn()} onClick={() => go({ new: '1' })}>+ New shipment file</button>
      </div>
    </div>
    <Notice msg={msg} onClose={() => setMsg(null)} />
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', alignItems: 'start' }}>
      <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: 14, borderBottom: `1px solid ${C.line}` }}>
          <input style={input} placeholder="Search reference, client, B/L, container…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search shipments" /></div>
        <div style={{ maxHeight: '66vh', overflowY: 'auto' }}>
          {list === null ? <div style={{ padding: 16, color: C.sub, fontSize: 14 }}>Loading…</div>
            : shown.length === 0 ? <div style={{ padding: 16, color: C.sub, fontSize: 14 }}>{q ? 'No matches.' : 'No shipment files yet. Open the first one with “New shipment file”.'}</div>
            : shown.map(s => <button key={s.id} onClick={() => go({ open: String(s.id) })}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 16px', border: 'none', borderBottom: `1px solid ${C.line}`,
                         background: openId === String(s.id) ? C.accentBg : '#fff', cursor: 'pointer', fontFamily: 'inherit', color: C.text }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <b style={{ fontSize: 14 }}>{s.reference}</b>
                  <span style={chip(C.accent, C.accentBg)}>{statusLabel(meta, s.current_status)}</span></div>
                <div style={{ fontSize: 12.5, color: C.sub, marginTop: 2, overflowWrap: 'anywhere' }}>
                  {[clientName[s.client_id] || s.customer_name, s.transport_mode, s.transport_doc_number].filter(Boolean).join(' · ') || '—'}</div>
              </button>)}
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        {params.get('ports') === '1' && isOwner ? <PortsPanel ports={ports} setPorts={setPorts} notify={notify} onClose={() => go({})} />
          : isNew || editing ? <ShipmentForm key={editing ? `e${editing.id}` : `n${params.get('client') || ''}`} initial={editing} presetClient={params.get('client') || ''}
              meta={meta} ports={ports} clients={clients} suppliers={suppliers} setClients={setClients} setSuppliers={setSuppliers} notify={notify}
              onCancel={() => go(editing ? { open: String(editing.id) } : {})}
              onSaved={s => { loadList(); go({ open: String(s.id) }) }} />
          : openId ? <ShipmentDetail id={openId} meta={meta} notify={notify} onChanged={loadList} onEdit={s => go({ edit: String(s.id) })}
              onPrepareBoe={s => navigate(`/boe?shipment=${s.id}`)} onOpen={p => navigate(p)} />
          : <div style={{ ...card, color: C.sub, fontSize: 14 }}>Select a shipment file, or open a new one.</div>}
      </div>
    </div>
  </div>
}
