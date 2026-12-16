import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { C, card, input, btn, chip, api, when, day, Notice, Field, grid2 } from '../components/shipments/ui.jsx'

/* ── Trips: own-fleet trips, requests to/from partner transporters, driver links ── */

const STATUS_COLOR = { requested: [C.warn, C.warnBg], accepted: [C.accent, C.accentBg], assigned: [C.accent, C.accentBg], loading: [C.accent, C.accentBg],
  in_transit: [C.accent, C.accentBg], at_border: [C.warn, C.warnBg], border_cleared: [C.accent, C.accentBg], delivered: [C.ok, C.okBg], declined: [C.bad, C.badBg], cancelled: [C.sub, '#F1F5F9'] }
const ROLE_LABEL = { own: 'Own fleet', carrier: 'Request to you', requester: 'Sent to transporter' }
const OPEN = t => !['delivered', 'declined', 'cancelled'].includes(t.status)

function Status({ t }) { const [c, bg] = STATUS_COLOR[t.status] || [C.sub, '#F1F5F9']; return <span style={chip(c, bg)}>{t.status_label}</span> }

function NewTrip({ presetShipment, notify, onSaved, onCancel }) {
  const [partners, setPartners] = useState([]); const [vehicles, setVehicles] = useState([]); const [drivers, setDrivers] = useState([]); const [ships, setShips] = useState([])
  const [f, setF] = useState({ carrier: 'own', shipment_id: presetShipment || '', vehicle_id: '', driver_id: '', origin: '', destination: '', border_post: '', cargo_description: '', planned_pickup: '', notes: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api('/api/transport/partners').then(d => setPartners(d.partners.filter(p => p.side === 'my_transporter' && p.status === 'active'))).catch(() => {})
    api('/api/transport/vehicles').then(d => setVehicles(d.vehicles.filter(v => v.status === 'active'))).catch(() => {})
    api('/api/transport/drivers').then(d => setDrivers(d.drivers.filter(v => v.status === 'active'))).catch(() => {})
    api('/api/shipments').then(d => setShips(d.shipments.filter(s => s.current_status !== 'delivered'))).catch(() => {})
  }, [])
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  const own = f.carrier === 'own'
  const ship = ships.find(s => String(s.id) === String(f.shipment_id))
  const submit = async e => {
    e.preventDefault(); setBusy(true)
    try {
      const body = { shipment_id: f.shipment_id || null, origin: f.origin, destination: f.destination, border_post: f.border_post,
        cargo_description: f.cargo_description, planned_pickup: f.planned_pickup || null, notes: f.notes,
        ...(own ? { vehicle_id: f.vehicle_id || null, driver_id: f.driver_id || null } : { carrier_company_id: Number(f.carrier) }) }
      const t = await api('/api/transport/trips', { method: 'POST', body: JSON.stringify(body) })
      notify('ok', own ? `Trip ${t.reference} created` : `Trip request ${t.reference} sent to ${t.carrier.name}`); onSaved(t)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }
  return <form onSubmit={submit} style={card}>
    <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 12 }}>New trip</div>
    <div style={grid2}>
      <Field label="Who carries it?" span>
        <select style={input} value={f.carrier} onChange={e => set('carrier', e.target.value)}>
          <option value="own">Our own truck</option>
          {partners.map(p => <option key={p.other.id} value={p.other.id}>Request from {p.other.name}</option>)}
        </select>
        {partners.length === 0 && <span style={{ fontSize: 12, color: C.sub }}>To request trucks from a transporter, add them under Fleet → Partners.</span>}
      </Field>
      <Field label="Shipment file (optional)" span>
        <select style={input} value={f.shipment_id} onChange={e => set('shipment_id', e.target.value)}>
          <option value="">— None —</option>
          {ships.map(s => <option key={s.id} value={s.id}>{s.reference}{s.customer_name ? ` · ${s.customer_name}` : ''}</option>)}
        </select>
        {ship && <span style={{ fontSize: 12, color: C.sub }}>Route and border are taken from the file unless you type them below. Progress will show on the file and the client's tracking page.</span>}
      </Field>
      {own && <>
        <Field label="Truck"><select style={input} value={f.vehicle_id} onChange={e => set('vehicle_id', e.target.value)}>
          <option value="">— Assign later —</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.reg_number}{v.trailer_reg ? ` / ${v.trailer_reg}` : ''}</option>)}</select></Field>
        <Field label="Driver"><select style={input} value={f.driver_id} onChange={e => set('driver_id', e.target.value)}>
          <option value="">— Assign later —</option>{drivers.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></Field>
      </>}
      <Field label="From"><input style={input} value={f.origin} placeholder={ship && ship.origin ? ship.origin : 'e.g. Durban'} onChange={e => set('origin', e.target.value)} /></Field>
      <Field label="To"><input style={input} value={f.destination} placeholder={ship && ship.destination ? ship.destination : 'e.g. Harare'} onChange={e => set('destination', e.target.value)} /></Field>
      <Field label="Border post"><input style={input} value={f.border_post} placeholder={ship && ship.border_post ? ship.border_post : 'e.g. Beitbridge'} onChange={e => set('border_post', e.target.value)} /></Field>
      <Field label="Pickup date"><input style={input} type="date" value={f.planned_pickup} onChange={e => set('planned_pickup', e.target.value)} /></Field>
      <Field label="Cargo" span><input style={input} value={f.cargo_description} placeholder="e.g. 20 pallets of tiles, 28 t, 1 × 40ft container" onChange={e => set('cargo_description', e.target.value)} /></Field>
      <Field label={own ? 'Notes (internal)' : 'Notes for the transporter'} span><textarea style={{ ...input, minHeight: 56, resize: 'vertical' }} value={f.notes} onChange={e => set('notes', e.target.value)} /></Field>
    </div>
    {!own && <div style={{ fontSize: 12.5, color: C.sub, marginTop: 10 }}>The transporter sees the route, cargo, dates, your notes and the shipment reference — not your client, documents or duties.</div>}
    <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
      <button type="submit" style={btn()} disabled={busy}>{busy ? 'Saving…' : own ? 'Create trip' : 'Send request'}</button>
      <button type="button" style={btn('secondary')} onClick={onCancel}>Cancel</button></div>
  </form>
}

function TripDetail({ id, meta, notify, onChanged }) {
  const [t, setT] = useState(null); const [vehicles, setVehicles] = useState([]); const [drivers, setDrivers] = useState([])
  const [asg, setAsg] = useState({ vehicle_id: '', driver_id: '' }); const [pr, setPr] = useState({ location: '', note: '' }); const [link, setLink] = useState(null)
  const load = useCallback(() => api(`/api/transport/trips/${id}`).then(x => { setT(x); setAsg({ vehicle_id: x.vehicle ? x.vehicle.id : '', driver_id: x.driver ? x.driver.id : '' }) }).catch(e => notify('error', e.message)), [id, notify])
  useEffect(() => { setT(null); setLink(null); load() }, [load])
  const carrier = t && t.my_role !== 'requester'
  useEffect(() => {
    if (!carrier) return
    api('/api/transport/vehicles').then(d => setVehicles(d.vehicles.filter(v => v.status === 'active'))).catch(() => {})
    api('/api/transport/drivers').then(d => setDrivers(d.drivers.filter(v => v.status === 'active'))).catch(() => {})
  }, [carrier])
  if (!t) return <div style={card}>Loading…</div>
  const run = async (path, body, okMsg) => { try { const x = await api(`/api/transport/trips/${t.id}/${path}`, { method: 'POST', body: JSON.stringify(body || {}) }); if (x && x.id) setT(x); notify('ok', okMsg); onChanged(); return x } catch (e) { notify('error', e.message) } }
  const progress = meta ? meta.progress : ['loading', 'in_transit', 'at_border', 'border_cleared', 'delivered']
  const idx = progress.indexOf(t.status)
  const nextSteps = OPEN(t) && !['requested'].includes(t.status) ? progress.slice(idx + 1) : []
  const label = s => (meta && meta.trip_statuses[s] ? meta.trip_statuses[s].label : s)
  const rows = [['Transporter', t.carrier && t.carrier.name], ['Requested by', t.requester && t.requester.name], ['Shipment file', t.shipment && t.shipment.reference],
    ['Route', (t.origin || t.destination) && `${t.origin || '—'} → ${t.destination || '—'}`], ['Border post', t.border_post], ['Cargo', t.cargo_description],
    ['Pickup', t.planned_pickup && day(t.planned_pickup)], ['Truck', t.vehicle && [t.vehicle.reg_number, t.vehicle.trailer_reg].filter(Boolean).join(' / ')],
    ['Driver', t.driver && [t.driver.full_name, t.driver.phone].filter(Boolean).join(' · ')], ['Notes from agent', t.requester_notes], ['Internal notes', t.carrier_notes],
    ['Declined because', t.decline_reason]].filter(([, v]) => v)
  return <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
    <div style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div><div style={{ fontWeight: 800, fontSize: 20 }}>{t.reference}</div><div style={{ fontSize: 12.5, color: C.sub }}>{ROLE_LABEL[t.my_role]} · created {day(t.created_at)}</div></div>
        <Status t={t} /></div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, max-content) 1fr', gap: '6px 14px', margin: '14px 0 0', fontSize: 14 }}>
        {rows.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt style={{ color: C.sub }}>{k}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{v}</dd></div>)}
      </dl>
    </div>

    {carrier && t.status === 'requested' && <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Trip request from {t.requester ? t.requester.name : 'a client'}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={btn()} onClick={() => run('respond', { accept: true }, 'Trip accepted — now assign a truck and driver')}>Accept</button>
        <button style={btn('secondary')} onClick={() => { const reason = window.prompt('Reason for declining (shown to the agent):', 'No trucks available'); if (reason !== null) run('respond', { accept: false, reason }, 'Declined') }}>Decline</button></div>
    </div>}

    {carrier && OPEN(t) && t.status !== 'requested' && <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Truck and driver</div>
      <div style={grid2}>
        <Field label="Truck"><select style={input} value={asg.vehicle_id} onChange={e => setAsg({ ...asg, vehicle_id: e.target.value })}>
          <option value="">—</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.reg_number}{v.trailer_reg ? ` / ${v.trailer_reg}` : ''}</option>)}</select></Field>
        <Field label="Driver"><select style={input} value={asg.driver_id} onChange={e => setAsg({ ...asg, driver_id: e.target.value })}>
          <option value="">—</option>{drivers.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></Field>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button style={btn()} onClick={() => run('assign', { vehicle_id: asg.vehicle_id || null, driver_id: asg.driver_id || null }, 'Truck and driver saved')}>Save</button>
        {t.driver && <button style={btn('secondary')} onClick={async () => { const x = await run('driver-link', {}, 'Driver link created'); if (x && x.url) setLink(x) }}>{t.driver_link_active ? 'New driver link' : 'Driver link'}</button>}
      </div>
      {link && <div style={{ marginTop: 10, fontSize: 13, overflowWrap: 'anywhere', background: '#F8FAFC', padding: 10, borderRadius: 8 }}>
        {link.url}<br /><span style={{ color: C.sub }}>Send this to {t.driver.full_name} (e.g. on WhatsApp). They tap it to post Loading, In transit, At the border and Delivered — no login. Expires {when(link.expires_at)}; a new link replaces this one.</span>
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <button style={{ ...btn('secondary'), padding: '5px 10px', fontSize: 12.5 }} onClick={() => navigator.clipboard && navigator.clipboard.writeText(link.url).then(() => notify('ok', 'Link copied'))}>Copy</button>
          <a style={{ ...btn('secondary'), padding: '5px 10px', fontSize: 12.5, textDecoration: 'none' }} target="_blank" rel="noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(`Trip ${t.reference}: ${t.origin || ''} → ${t.destination || ''}. Update your progress here: ${link.url}`)}`}>Share on WhatsApp</a></div>
      </div>}
    </div>}

    {carrier && nextSteps.length > 0 && <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Update progress</div>
      <div style={grid2}>
        <Field label="Location"><input style={input} value={pr.location} onChange={e => setPr({ ...pr, location: e.target.value })} placeholder="e.g. Beitbridge" /></Field>
        <Field label="Note"><input style={input} value={pr.note} onChange={e => setPr({ ...pr, note: e.target.value })} /></Field></div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        {nextSteps.map((s, i) => <button key={s} style={btn(i === 0 ? 'primary' : 'secondary')} onClick={() => run('progress', { status: s, ...pr }, `${label(s)} recorded`).then(() => setPr({ location: '', note: '' }))}>{label(s)}</button>)}</div>
      {t.shipment && <div style={{ fontSize: 12.5, color: C.sub, marginTop: 8 }}>Updates also appear on shipment file {t.shipment.reference} and its tracking page.</div>}
    </div>}

    <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>Timeline</div>
      {(t.events || []).map(e => <div key={e.id} style={{ display: 'flex', gap: 10, padding: '6px 0', fontSize: 14 }}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: C.accent, marginTop: 6, flex: 'none' }} />
        <span style={{ minWidth: 0 }}><b>{e.label}</b>{e.location ? ` — ${e.location}` : ''}<br />
          <span style={{ fontSize: 12, color: C.sub }}>{when(e.occurred_at)}{e.source === 'driver_link' ? ' · by driver' : ''}{e.note ? ` · ${e.note}` : ''}</span></span></div>)}
      {OPEN(t) && (carrier || !['loading', 'in_transit', 'at_border', 'border_cleared'].includes(t.status)) &&
        <button style={{ ...btn('danger'), marginTop: 12 }} onClick={() => { const reason = window.prompt('Cancel this trip? Reason:', ''); if (reason !== null) run('cancel', { reason }, 'Trip cancelled') }}>Cancel trip</button>}
    </div>
  </div>
}

export default function Trips() {
  const [params, setParams] = useSearchParams()
  const [list, setList] = useState(null)
  const [meta, setMeta] = useState(null)
  const [filter, setFilter] = useState('open')
  const [msg, setMsg] = useState(null)
  const notify = useCallback((type, text) => setMsg({ type, text }), [])
  const load = useCallback(() => api('/api/transport/trips').then(d => setList(d.trips)).catch(e => { setList([]); notify('error', e.message) }), [notify])
  useEffect(() => { load(); api('/api/transport/profile').then(setMeta).catch(() => {}) }, [load])
  const openId = params.get('open'), isNew = params.get('new') === '1'
  const go = p => setParams(p)
  const incoming = (list || []).filter(t => t.my_role === 'carrier' && t.status === 'requested')
  const shown = (list || []).filter(t => filter === 'all' ? true : filter === 'open' ? OPEN(t) : filter === 'requests' ? (t.my_role === 'carrier' && t.status === 'requested') : !OPEN(t))
  return <div style={{ padding: 'clamp(16px, 3vw, 24px)', background: C.bg, minHeight: '100%', color: C.text, fontFamily: "'Inter', sans-serif", boxSizing: 'border-box' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
      <div><h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 4px' }}>Trips</h1>
        <div style={{ fontSize: 14, color: C.sub }}>Your own trucks, requests to partner transporters, and requests sent to you.</div></div>
      <button style={btn()} onClick={() => go({ new: '1' })}>+ New trip</button>
    </div>
    <Notice msg={msg} onClose={() => setMsg(null)} />
    {incoming.length > 0 && filter !== 'requests' && <button onClick={() => setFilter('requests')} style={{ ...card, display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', borderColor: '#FCD34D', background: C.warnBg, color: C.text, marginBottom: 16, fontFamily: 'inherit', fontSize: 14 }}>
      <b>{incoming.length} new trip request{incoming.length === 1 ? '' : 's'}</b> waiting for your answer →</button>}
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', alignItems: 'start' }}>
      <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: 12, borderBottom: `1px solid ${C.line}`, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[['open', 'Open'], ['requests', `Requests (${incoming.length})`], ['closed', 'Closed'], ['all', 'All']].map(([v, l]) =>
            <button key={v} onClick={() => setFilter(v)} style={{ ...btn(filter === v ? 'primary' : 'secondary'), padding: '5px 12px', fontSize: 13 }}>{l}</button>)}</div>
        <div style={{ maxHeight: '64vh', overflowY: 'auto' }}>
          {list === null ? <div style={{ padding: 16, color: C.sub }}>Loading…</div>
            : shown.length === 0 ? <div style={{ padding: 16, color: C.sub, fontSize: 14 }}>No trips here.</div>
            : shown.map(t => <button key={t.id} onClick={() => go({ open: String(t.id) })} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 16px', border: 'none',
                borderBottom: `1px solid ${C.line}`, background: openId === String(t.id) ? C.accentBg : '#fff', cursor: 'pointer', fontFamily: 'inherit', color: C.text }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}><b style={{ fontSize: 14 }}>{t.reference}</b><Status t={t} /></div>
                <div style={{ fontSize: 12.5, color: C.sub, marginTop: 2, overflowWrap: 'anywhere' }}>
                  {[ROLE_LABEL[t.my_role], t.my_role === 'carrier' && t.requester ? t.requester.name : t.my_role === 'requester' && t.carrier ? t.carrier.name : null,
                    (t.origin || t.destination) && `${t.origin || '—'} → ${t.destination || '—'}`, t.vehicle && t.vehicle.reg_number].filter(Boolean).join(' · ')}</div>
              </button>)}
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        {isNew ? <NewTrip presetShipment={params.get('shipment') || ''} notify={notify} onCancel={() => go({})} onSaved={t => { load(); go({ open: String(t.id) }) }} />
          : openId ? <TripDetail id={openId} meta={meta} notify={notify} onChanged={load} />
          : <div style={{ ...card, color: C.sub, fontSize: 14 }}>Select a trip, or create a new one.</div>}
      </div>
    </div>
  </div>
}
