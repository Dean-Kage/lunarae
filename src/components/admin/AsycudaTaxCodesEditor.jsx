/**
 * SuperAdmin → ASYCUDA Tax Codes
 * The Duty_tax_code written on each ASYCUDA XML taxation line. 101 duty, 102 VAT and 103 surtax are
 * pre-set; a tax left blank is not written to the XML and the BOE page flags it for manual capture.
 * Saved through PUT /api/admin/asycuda-tax-codes (validated on the server).
 */
import { useState, useEffect } from 'react'

const URL = '/api/admin/asycuda-tax-codes'
const ORDER = ['duty', 'vat', 'surtax', 'excise', 'vehicle_surcharge', 'presumptive_tax']
const S = {
  card:  { background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: 20, marginBottom: 16, maxWidth: 640 },
  label: { display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 4 },
  input: { width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: 14, fontFamily: 'monospace', textTransform: 'uppercase' },
  pri:   { padding: '8px 16px', borderRadius: 8, border: 'none', background: '#4F46E5', color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 },
  hint:  { fontSize: 12, color: '#64748B', margin: '4px 0 12px', lineHeight: 1.5 },
  row:   { display: 'grid', gridTemplateColumns: '1fr 140px', gap: 10, alignItems: 'center', marginBottom: 10 },
}

export default function AsycudaTaxCodesEditor() {
  const [data, setData]   = useState(null)
  const [codes, setCodes] = useState({})
  const [msg, setMsg]     = useState(null)
  const [busy, setBusy]   = useState(false)

  useEffect(() => {
    fetch(URL, { credentials: 'include' })
      .then(r => r.ok ? r.json() : Promise.reject(new Error(`Could not load (${r.status})`)))
      .then(d => { setData(d); setCodes(d.codes) })
      .catch(e => setMsg({ err: true, text: e.message }))
  }, [])

  async function save() {
    setBusy(true); setMsg(null)
    try {
      const r = await fetch(URL, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(codes) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || `Save failed (${r.status})`)
      setData(d); setCodes(d.codes); setMsg({ text: 'Saved. New BOEs and XML exports use these codes.' })
    } catch (e) { setMsg({ err: true, text: e.message }) }
    setBusy(false)
  }

  return (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>ASYCUDA tax codes</h2>
      <p style={S.hint}>
        The code written on each taxation line of the ASYCUDA XML. A tax left blank is <b>not</b> written to the XML —
        the BOE shows a warning so it is added when the entry is captured in ASYCUDA. Enter a code only when you have
        confirmed it on a ZIMRA declaration.
      </p>
      <div style={S.card}>
        {!data && !msg && <div style={S.hint}>Loading…</div>}
        {data && ORDER.map(k => (
          <div key={k} style={S.row}>
            <label style={S.label} htmlFor={`tc-${k}`}>
              {data.labels[k]}{data.defaults[k] ? <span style={{ fontWeight: 400, color: '#94A3B8' }}> · default {data.defaults[k]}</span> : <span style={{ fontWeight: 400, color: '#B45309' }}> · not set</span>}
            </label>
            <input id={`tc-${k}`} style={S.input} value={codes[k] || ''} maxLength={8}
              onChange={e => setCodes(c => ({ ...c, [k]: e.target.value }))} placeholder="blank = not in XML" />
          </div>
        ))}
        {data && (
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 8 }}>
            <button style={S.pri} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save codes'}</button>
            {data.meta && data.meta.updated_at && <span style={S.hint}>Last changed {new Date(data.meta.updated_at).toLocaleString()}</span>}
          </div>
        )}
        {msg && <div style={{ marginTop: 10, fontSize: 13, color: msg.err ? '#B91C1C' : '#15803D' }}>{msg.text}</div>}
      </div>
    </div>
  )
}
