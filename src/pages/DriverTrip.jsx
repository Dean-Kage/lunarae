import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import { API } from '../config/api.js'

/* Public page for a driver's secret trip link (/drive/:token). Big buttons, works on any phone, no login. */
export default function DriverTrip() {
  const { token } = useParams()
  const [trip, setTrip] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [loc, setLoc] = useState('')
  const [note, setNote] = useState('')
  const [done, setDone] = useState(null)
  const url = `${API}/api/drive/${encodeURIComponent(token || '')}`
  useEffect(() => {
    fetch(url).then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'This link is not valid'); setTrip(d) })
      .catch(e => setErr(e.message))
  }, [url])
  const send = useCallback(async status => {
    setBusy(true); setErr(null)
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, location: loc, note }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Could not save. Try again.')
      setTrip(d); setDone(d.status_label); setLoc(''); setNote('')
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }, [url, loc, note])

  const page = { minHeight: '100vh', background: '#F7F8FA', fontFamily: "'Inter', -apple-system, sans-serif", color: '#0F172A', padding: 16, boxSizing: 'border-box' }
  const box = { maxWidth: 480, margin: '0 auto', background: '#fff', border: '1px solid #E5E7EB', borderRadius: 16, padding: 20 }
  const inp = { width: '100%', padding: '12px 14px', border: '1px solid #E5E7EB', borderRadius: 10, fontSize: 16, boxSizing: 'border-box', fontFamily: 'inherit', marginBottom: 10 }
  return <div style={page}>
    <div style={box}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <img src="/media/lunaraeai_logo.png" alt="" style={{ height: 28 }} /><b>Driver trip update</b></div>
      {!trip && !err && <div style={{ color: '#64748B' }}>Loading…</div>}
      {err && <div role="alert" style={{ background: '#FEF2F2', color: '#DC2626', borderRadius: 10, padding: 12, marginBottom: 12, fontSize: 15 }}>{err}</div>}
      {trip && <>
        <div style={{ fontSize: 13, color: '#64748B' }}>Trip</div>
        <div style={{ fontSize: 22, fontWeight: 800 }}>{trip.reference}</div>
        <div style={{ fontSize: 15, margin: '6px 0 4px' }}>{trip.origin || '—'} → {trip.destination || '—'}{trip.border_post ? ` · via ${trip.border_post}` : ''}</div>
        {trip.vehicle && <div style={{ fontSize: 14, color: '#64748B' }}>Truck {trip.vehicle}{trip.driver ? ` · ${trip.driver}` : ''}</div>}
        {trip.cargo_description && <div style={{ fontSize: 14, color: '#64748B' }}>Cargo: {trip.cargo_description}</div>}
        <div style={{ display: 'inline-block', background: '#EEF2FF', color: '#4F46E5', fontWeight: 700, fontSize: 14, padding: '6px 12px', borderRadius: 20, margin: '12px 0' }}>Now: {trip.status_label}</div>
        {done && <div role="status" style={{ background: '#F0FDF4', color: '#16A34A', borderRadius: 10, padding: 12, marginBottom: 12, fontSize: 15 }}>✓ Saved: {done}</div>}
        {trip.done ? <div style={{ fontSize: 15 }}>Trip complete. Thank you — you can close this page.</div> : <>
          <input style={inp} placeholder="Where are you? (e.g. Beitbridge)" value={loc} onChange={e => setLoc(e.target.value)} aria-label="Location" />
          <input style={inp} placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} aria-label="Note" />
          <div style={{ display: 'grid', gap: 10 }}>
            {trip.next.filter(n => n.status !== trip.status).map((n, i) => <button key={n.status} disabled={busy} onClick={() => send(n.status)}
              style={{ padding: '16px 14px', borderRadius: 12, border: i === 0 ? 'none' : '1px solid #E5E7EB', background: i === 0 ? '#4F46E5' : '#fff',
                       color: i === 0 ? '#fff' : '#0F172A', fontSize: 17, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: busy ? 0.6 : 1 }}>{n.label}</button>)}
          </div>
        </>}
      </>}
      <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 20 }}>Lunarae AI · ai.lumora.co.zw</div>
    </div>
  </div>
}
