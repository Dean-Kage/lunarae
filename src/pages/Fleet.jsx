import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { C, card, input, btn, chip, api, day, Notice, Field, grid2 } from '../components/shipments/ui.jsx'

/* ── Fleet: vehicles, drivers, transport partners and organisation type ───── */

const VT_LABEL = { truck: 'Truck', truck_trailer: 'Truck + trailer', tanker: 'Tanker', flatbed: 'Flatbed', van: 'Van', other: 'Other' }
const ST = { active: [C.ok, C.okBg, 'ACTIVE'], maintenance: [C.warn, C.warnBg, 'IN MAINTENANCE'], inactive: [C.sub, '#F1F5F9', 'INACTIVE'] }
const TYPE_LABEL = { clearing_agent: 'Clearing agent', transporter: 'Transporter', both: 'Clearing agent and transporter' }

function StatusChip({ s }) { const [c, bg, l] = ST[s] || ST.active; return <span style={chip(c, bg)}>{l}</span> }

function ItemForm({ kind, initial, onSaved, onCancel, notify }) {
  const isV = kind === 'vehicles'
  const [f, setF] = useState(() => isV
    ? { reg_number: '', vehicle_type: 'truck', trailer_reg: '', make_model: '', capacity_tonnes: '', status: 'active', notes: '', ...(initial || {}) }
    : { full_name: '', phone: '', wa_id: '', licence_number: '', licence_expiry: '', passport_number: '', status: 'active', notes: '', ...(initial || {}),
        ...(initial && initial.licence_expiry ? { licence_expiry: String(initial.licence_expiry).slice(0, 10) } : {}) })
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setF(p => ({ ...p, [k]: v ?? '' }))
  const save = async e => {
    e.preventDefault(); setBusy(true)
    try {
      const body = Object.fromEntries(Object.entries(f).filter(([k]) => !['id', 'company_id', 'created_at', 'updated_at'].includes(k)).map(([k, v]) => [k, v === null ? '' : v]))
      const rec = initial ? await api(`/api/transport/${kind}/${initial.id}`, { method: 'PUT', body: JSON.stringify(body) })
                          : await api(`/api/transport/${kind}`, { method: 'POST', body: JSON.stringify(body) })
      notify('ok', `${isV ? rec.reg_number : rec.full_name} saved`); onSaved(rec)
    } catch (err) { notify('error', err.message) } finally { setBusy(false) }
  }
  const T = (k, l, extra = {}) => <Field label={l} span={extra.span}><input style={input} value={f[k] ?? ''} onChange={e => set(k, e.target.value)} {...extra.props} /></Field>
  return <form onSubmit={save} style={{ ...card, marginBottom: 16 }}>
    <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 12 }}>{initial ? 'Edit' : 'Add'} {isV ? 'vehicle' : 'driver'}</div>
    <div style={grid2}>
      {isV ? <>
        {T('reg_number', 'Registration *', { props: { required: true, autoFocus: !initial } })}
        <Field label="Type"><select style={input} value={f.vehicle_type} onChange={e => set('vehicle_type', e.target.value)}>
          {Object.entries(VT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        {T('trailer_reg', 'Trailer registration(s)')}
        {T('make_model', 'Make / model')}
        {T('capacity_tonnes', 'Capacity (tonnes)', { props: { inputMode: 'decimal' } })}
      </> : <>
        {T('full_name', 'Full name *', { props: { required: true, autoFocus: !initial } })}
        {T('phone', 'Phone')}
        {T('wa_id', 'WhatsApp (e.g. 263771234567)')}
        {T('licence_number', 'Licence number')}
        {T('licence_expiry', 'Licence expiry', { props: { type: 'date' } })}
        {T('passport_number', 'Passport number')}
      </>}
      <Field label="Status"><select style={input} value={f.status} onChange={e => set('status', e.target.value)}>
        <option value="active">Active</option><option value="maintenance">{isV ? 'In maintenance' : 'On leave'}</option><option value="inactive">Inactive</option></select></Field>
      <Field label="Notes" span><textarea style={{ ...input, minHeight: 56, resize: 'vertical' }} value={f.notes ?? ''} onChange={e => set('notes', e.target.value)} /></Field>
    </div>
    <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
      <button type="submit" style={btn()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      <button type="button" style={btn('secondary')} onClick={onCancel}>Cancel</button></div>
  </form>
}

function FleetList({ kind, notify }) {
  const [list, setList] = useState(null)
  const [edit, setEdit] = useState(null)   // null | 'new' | record
  const load = useCallback(() => api(`/api/transport/${kind}`).then(d => setList(d[kind])).catch(e => { setList([]); notify('error', e.message) }), [kind, notify])
  useEffect(() => { setEdit(null); load() }, [load])
  const isV = kind === 'vehicles'
  const soon = d => d && (new Date(d) - Date.now()) < 30 * 86400000
  return <div>
    {edit ? <ItemForm key={edit === 'new' ? 'new' : edit.id} kind={kind} initial={edit === 'new' ? null : edit} notify={notify} onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />
      : <div style={{ marginBottom: 12 }}><button style={btn()} onClick={() => setEdit('new')}>+ Add {isV ? 'vehicle' : 'driver'}</button></div>}
    <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
      {list === null ? <div style={{ padding: 16, color: C.sub }}>Loading…</div>
        : list.length === 0 ? <div style={{ padding: 16, color: C.sub, fontSize: 14 }}>{isV ? 'No vehicles yet. Add your trucks so you can assign them to trips.' : 'No drivers yet.'}</div>
        : list.map(r => <button key={r.id} onClick={() => setEdit(r)} style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 10, padding: '12px 16px',
            border: 'none', borderBottom: `1px solid ${C.line}`, background: '#fff', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: C.text, flexWrap: 'wrap' }}>
          <span style={{ minWidth: 0 }}>
            <b style={{ fontSize: 14 }}>{isV ? r.reg_number : r.full_name}</b>
            <span style={{ display: 'block', fontSize: 12.5, color: C.sub, overflowWrap: 'anywhere' }}>
              {isV ? [VT_LABEL[r.vehicle_type], r.trailer_reg && `Trailer ${r.trailer_reg}`, r.make_model, r.capacity_tonnes && `${Number(r.capacity_tonnes)} t`].filter(Boolean).join(' · ')
                   : [r.phone, r.licence_number && `Licence ${r.licence_number}`].filter(Boolean).join(' · ') || '—'}
              {!isV && r.licence_expiry && <span style={{ color: soon(r.licence_expiry) ? C.bad : C.sub }}> · expires {day(r.licence_expiry)}{soon(r.licence_expiry) ? ' ⚠' : ''}</span>}
            </span>
          </span>
          <StatusChip s={r.status} />
        </button>)}
    </div>
  </div>
}

function Partners({ profile, isOwner, notify }) {
  const [list, setList] = useState(null)
  const [code, setCode] = useState('')
  const load = useCallback(() => api('/api/transport/partners').then(d => setList(d.partners)).catch(e => { setList([]); notify('error', e.message) }), [notify])
  useEffect(() => { load() }, [load])
  const act = async (path, body, okMsg) => { try { await api(path, { method: 'POST', body: JSON.stringify(body || {}) }); notify('ok', okMsg); load() } catch (e) { notify('error', e.message) } }
  const transporter = profile && profile.company_type !== 'clearing_agent'
  const agent = profile && profile.company_type !== 'transporter'
  const S = { pending: [C.warn, C.warnBg, 'PENDING'], active: [C.ok, C.okBg, 'ACTIVE'], declined: [C.bad, C.badBg, 'DECLINED'], ended: [C.sub, '#F1F5F9', 'ENDED'] }
  return <div style={{ display: 'grid', gap: 16 }}>
    {transporter && <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>Your Transporter code</div>
      <div style={{ fontSize: 13.5, color: C.sub, marginBottom: 10 }}>Give this code to clearing agents. They enter it to send you a partner request; once you accept, they can send you trip requests.</div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <code style={{ fontSize: 24, fontWeight: 800, letterSpacing: '0.12em', background: '#F8FAFC', padding: '8px 14px', borderRadius: 10 }}>{profile.partner_code}</code>
        <button style={btn('secondary')} onClick={() => navigator.clipboard && navigator.clipboard.writeText(profile.partner_code).then(() => notify('ok', 'Code copied'))}>Copy</button></div>
    </div>}
    {agent && isOwner && <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>Add a transporter</div>
      <div style={{ fontSize: 13.5, color: C.sub, marginBottom: 10 }}>Ask the transport company for their 8-character Transporter code.</div>
      <form onSubmit={e => { e.preventDefault(); act('/api/transport/partners', { code }, 'Request sent — the transporter must accept it').then(() => setCode('')) }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input style={{ ...input, flex: '1 1 180px', width: 'auto', textTransform: 'uppercase', letterSpacing: '0.1em' }} placeholder="e.g. 7KQ2MX9D" value={code} maxLength={9} onChange={e => setCode(e.target.value)} aria-label="Transporter code" />
        <button type="submit" style={btn()} disabled={code.replace(/[^A-Za-z0-9]/g, '').length !== 8}>Send request</button></form>
    </div>}
    <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '14px 16px', fontWeight: 700, fontSize: 16, borderBottom: `1px solid ${C.line}` }}>Partners</div>
      {list === null ? <div style={{ padding: 16, color: C.sub }}>Loading…</div>
        : list.length === 0 ? <div style={{ padding: 16, color: C.sub, fontSize: 14 }}>No partners yet.</div>
        : list.map(p => { const [c, bg, l] = S[p.status] || S.ended
          return <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '12px 16px', borderBottom: `1px solid ${C.line}`, alignItems: 'center', flexWrap: 'wrap' }}>
            <span><b style={{ fontSize: 14 }}>{p.other.name}</b><span style={{ display: 'block', fontSize: 12.5, color: C.sub }}>{p.side === 'my_transporter' ? 'Transporter you use' : 'Clearing agent'} · since {day(p.created_at)}</span></span>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={chip(c, bg)}>{l}</span>
              {isOwner && p.status === 'pending' && p.side === 'my_agent' && <>
                <button style={btn()} onClick={() => act(`/api/transport/partners/${p.id}/respond`, { accept: true }, `${p.other.name} accepted`)}>Accept</button>
                <button style={btn('secondary')} onClick={() => act(`/api/transport/partners/${p.id}/respond`, { accept: false }, 'Declined')}>Decline</button></>}
              {isOwner && p.status === 'active' && <button style={btn('secondary')} onClick={() => window.confirm(`End the partnership with ${p.other.name}? Trips already arranged are not affected.`) && act(`/api/transport/partners/${p.id}/end`, {}, 'Partnership ended')}>End</button>}
            </span></div> })}
    </div>
  </div>
}

function Settings({ profile, setProfile, isOwner, notify }) {
  const [busy, setBusy] = useState(false)
  const change = async t => {
    setBusy(true)
    try { const p = await api('/api/transport/profile', { method: 'PUT', body: JSON.stringify({ company_type: t }) }); setProfile(p); notify('ok', `Organisation type set to ${TYPE_LABEL[t]}. Updating the menu…`); setTimeout(() => window.location.reload(), 900) }
    catch (e) { notify('error', e.message) } finally { setBusy(false) }
  }
  return <div style={card}>
    <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>Organisation type</div>
    <div style={{ fontSize: 13.5, color: C.sub, marginBottom: 12 }}>Transporters get a Transporter code so clearing agents can send them trip requests. Clearing agents can still run their own trucks.</div>
    <div role="radiogroup" style={{ display: 'grid', gap: 8 }}>
      {Object.entries(TYPE_LABEL).map(([t, l]) => <label key={t} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 12px', border: `1px solid ${profile.company_type === t ? C.accent : C.line}`,
        borderRadius: 10, cursor: isOwner ? 'pointer' : 'default', background: profile.company_type === t ? C.accentBg : '#fff', fontSize: 14 }}>
        <input type="radio" name="ctype" checked={profile.company_type === t} disabled={!isOwner || busy} onChange={() => change(t)} /> {l}</label>)}
    </div>
    {!isOwner && <div style={{ fontSize: 12.5, color: C.sub, marginTop: 8 }}>Only the company owner can change this.</div>}
  </div>
}

export default function Fleet() {
  const { user } = useAuth()
  const isOwner = user && ['company_owner', 'super_admin'].includes(user.role)
  const [tab, setTab] = useState('vehicles')
  const [profile, setProfile] = useState(null)
  const [msg, setMsg] = useState(null)
  const notify = useCallback((type, text) => setMsg({ type, text }), [])
  useEffect(() => { api('/api/transport/profile').then(setProfile).catch(e => notify('error', e.message)) }, [notify])
  const TABS = [['vehicles', 'Vehicles'], ['drivers', 'Drivers'], ['partners', 'Partners'], ['settings', 'Settings']]
  return <div style={{ padding: 'clamp(16px, 3vw, 24px)', background: C.bg, minHeight: '100%', color: C.text, fontFamily: "'Inter', sans-serif", boxSizing: 'border-box', maxWidth: 980 }}>
    <h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 4px' }}>Fleet</h1>
    <div style={{ fontSize: 14, color: C.sub, marginBottom: 18 }}>Your trucks and drivers, and the companies you work with.
      {profile && <span> · <b style={{ color: C.text }}>{TYPE_LABEL[profile.company_type]}</b></span>}</div>
    <div role="tablist" style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
      {TABS.map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} style={{ ...btn(tab === id ? 'primary' : 'secondary'), padding: '7px 14px' }}>{l}</button>)}</div>
    <Notice msg={msg} onClose={() => setMsg(null)} />
    {(tab === 'vehicles' || tab === 'drivers') && <FleetList kind={tab} notify={notify} />}
    {tab === 'partners' && profile && <Partners profile={profile} isOwner={isOwner} notify={notify} />}
    {tab === 'settings' && profile && <Settings profile={profile} setProfile={setProfile} isOwner={isOwner} notify={notify} />}
  </div>
}
