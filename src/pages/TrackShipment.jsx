import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { API } from '../config/api.js'

/* Public, read-only shipment tracking page for a customer's secure link (/track/:token). */
export default function TrackShipment() {
  const { token } = useParams()
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    fetch(`${API}/api/track/${encodeURIComponent(token || '')}`)
      .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Tracking link not found or expired'); setData(d) })
      .catch(e => setErr(e.message))
  }, [token])
  const box = { maxWidth: 560, margin: '40px auto', background: '#fff', border: '1px solid #E5E7EB', borderRadius: 16, padding: 28 }
  return <div style={{ minHeight: '100vh', background: '#F7F8FA', fontFamily: "'Inter', sans-serif", color: '#0F172A', padding: 16 }}>
    <div style={box}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
        <img src="/media/lunaraeai_logo.png" alt="Lunarae AI" style={{ height: 32 }} /><b>Shipment tracking</b></div>
      {err && <div style={{ color: '#DC2626' }}>{err}</div>}
      {!err && !data && <div style={{ color: '#64748B' }}>Loading…</div>}
      {data && <>
        <div style={{ fontSize: 13, color: '#64748B' }}>Reference</div>
        <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>{data.reference}</div>
        <div style={{ display: 'inline-block', background: '#EEF2FF', color: '#4F46E5', fontWeight: 700, fontSize: 13, padding: '5px 12px', borderRadius: 20, marginBottom: 14 }}>{data.status}</div>
        <div style={{ fontSize: 14, color: '#64748B', marginBottom: 12 }}>{data.origin || '—'} → {data.destination || '—'} · {data.transport_mode}{data.border_post ? ` · ${data.border_post}` : ''}</div>
        {(data.transport_document || data.vessel_or_flight || data.container_numbers || data.expected_arrival) &&
          <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(100px, max-content) 1fr', gap: '4px 12px', fontSize: 13.5, margin: '0 0 18px' }}>
            {[[data.transport_document && data.transport_document.label, data.transport_document && data.transport_document.number],
              [data.transport_mode === 'air' ? 'Flight' : 'Vessel / voyage', data.vessel_or_flight], ['Containers', data.container_numbers],
              ['Expected arrival', data.expected_arrival && new Date(data.expected_arrival).toLocaleDateString()]]
              .filter(([k, v]) => k && v).map(([k, v]) => <div key={k} style={{ display: 'contents' }}>
                <dt style={{ color: '#64748B' }}>{k}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{v}</dd></div>)}
          </dl>}
        {[...data.events].reverse().map((e, i) => <div key={i} style={{ display: 'flex', gap: 12, padding: '8px 0', borderTop: '1px solid #F1F5F9' }}>
          <span style={{ width: 10, height: 10, borderRadius: 5, background: i === 0 ? '#4F46E5' : '#CBD5E1', marginTop: 5, flex: 'none' }} />
          <span><b style={{ fontSize: 14 }}>{e.status}</b>{e.location ? ` — ${e.location}` : ''}<br />
            <span style={{ fontSize: 12, color: '#64748B' }}>{new Date(e.at).toLocaleString()}</span></span></div>)}
      </>}
      <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 22 }}>Provided by your clearing agent via Lunarae AI · ai.lumora.co.zw</div>
    </div>
  </div>
}
