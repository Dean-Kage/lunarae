import { useState, useEffect, useCallback } from 'react'
import { FileCheck, Plus, Edit2, Trash2, RefreshCw, X, CheckCircle } from 'lucide-react'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd',
}
const card    = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }
const inp     = { background: 'rgba(6,9,15,0.7)', border: `1px solid ${C.border}`, borderRadius: 9, padding: '9px 13px', fontSize: 13, color: C.text, outline: 'none', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' }
const btnGold   = { background: 'linear-gradient(135deg,#e9ba4c,#c8921a)', border: 'none', borderRadius: 9, padding: '8px 18px', fontSize: 12, fontWeight: 700, color: '#06090f', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }
const btnSec    = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: C.sub, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }
const btnDanger = { background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)', borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: C.red, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }

const AUTHORITIES = ['MCAZ', 'Plant Quarantine', 'Veterinary', 'POTRAZ', 'Standards Association', 'Ministry of Agriculture', 'EMA', 'Other']

function authHeaders() {
  const t = localStorage.getItem('lunarae_auth_token')
  return { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }
}
async function apiFetch(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { ...authHeaders(), ...(opts.headers || {}) } })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Request failed')
  return data
}

function Modal({ title, onClose, children }) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 900, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div style={{ ...card, maxWidth: 480, width: '100%', maxHeight: '85vh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{title}</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: C.sub, cursor: 'pointer', padding: 4 }}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

const BLANK = { hs_code: '', licence_name: '', issuing_authority: 'MCAZ', required: true, notes: '' }

export default function LicenceRules() {
  const [rows,    setRows]    = useState([])
  const [loading, setLoading] = useState(false)
  const [hsSearch, setHsSearch] = useState('')
  const [statusF, setStatusF] = useState('active')
  const [editId,  setEditId]  = useState(null)
  const [editRow, setEditRow] = useState({})
  const [showAdd, setShowAdd] = useState(false)
  const [form,    setForm]    = useState(BLANK)
  const [toast,   setToast]   = useState(null)

  function showToast(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 3000)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (hsSearch) params.set('hs_code', hsSearch)
      if (statusF)  params.set('status', statusF)
      const res = await apiFetch(`/api/customs/intelligence/licences?${params}`)
      setRows(res.data || [])
    } catch (e) { showToast(e.message, true) }
    setLoading(false)
  }, [hsSearch, statusF])

  useEffect(() => {
    const t = setTimeout(load, 300)
    return () => clearTimeout(t)
  }, [load])

  async function handleAdd(e) {
    e.preventDefault()
    try {
      await apiFetch('/api/customs/intelligence/licences', { method: 'POST', body: JSON.stringify(form) })
      showToast('Licence rule added')
      setShowAdd(false)
      setForm(BLANK)
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handleSave(id) {
    try {
      await apiFetch(`/api/customs/intelligence/licences/${id}`, { method: 'PUT', body: JSON.stringify(editRow) })
      showToast('Updated')
      setEditId(null)
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handleDeactivate(id) {
    try {
      await apiFetch(`/api/customs/intelligence/licences/${id}`, { method: 'DELETE' })
      showToast('Deactivated')
      load()
    } catch (e) { showToast(e.message, true) }
  }

  return (
    <div style={{ color: C.text, fontFamily: "'DM Sans', sans-serif" }}>
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 999, background: toast.err ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.12)', border: `1px solid ${toast.err ? C.red : C.green}`, borderRadius: 10, padding: '10px 18px', fontSize: 13, color: toast.err ? C.red : C.green }}>{toast.msg}</div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <FileCheck size={18} color={C.gold} />
        <span style={{ fontSize: 16, fontWeight: 700 }}>Licence Rules</span>
        <div style={{ flex: 1 }} />
        <button onClick={load} style={btnSec}><RefreshCw size={12} />Refresh</button>
        <button onClick={() => setShowAdd(true)} style={btnGold}><Plus size={13} />Add Rule</button>
      </div>

      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <input value={hsSearch} onChange={e => setHsSearch(e.target.value)} placeholder="Filter by HS code…" style={{ ...inp, maxWidth: 200 }} />
        <select value={statusF} onChange={e => setStatusF(e.target.value)} style={{ ...inp, maxWidth: 140 }}>
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      <div style={{ ...card, overflowX: 'auto' }}>
        {loading ? <div style={{ color: C.sub, padding: 20, textAlign: 'center' }}>Loading…</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                {['HS Code', 'Licence Name', 'Issuing Authority', 'Required', 'Status', 'Actions'].map(h => (
                  <th key={h} style={{ textAlign: 'left', padding: '8px 10px', color: C.sub, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 600 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={6} style={{ padding: 28, textAlign: 'center', color: C.muted }}>No licence rules found</td></tr>}
              {rows.map(r => (
                <tr key={r.id} style={{ borderBottom: `1px solid rgba(30,58,95,0.2)` }}>
                  <td style={{ padding: '9px 10px' }}>
                    {editId === r.id
                      ? <input value={editRow.hs_code ?? ''} onChange={e => setEditRow(p => ({ ...p, hs_code: e.target.value }))} style={{ ...inp, width: 110 }} />
                      : <code style={{ color: C.gold }}>{r.hs_code || '—'}</code>}
                  </td>
                  <td style={{ padding: '9px 10px' }}>
                    {editId === r.id
                      ? <input value={editRow.licence_name ?? ''} onChange={e => setEditRow(p => ({ ...p, licence_name: e.target.value }))} style={{ ...inp, width: 160 }} />
                      : <span style={{ color: C.text }}>{r.licence_name}</span>}
                  </td>
                  <td style={{ padding: '9px 10px' }}>
                    {editId === r.id
                      ? <select value={editRow.issuing_authority ?? ''} onChange={e => setEditRow(p => ({ ...p, issuing_authority: e.target.value }))} style={{ ...inp, width: 160 }}>
                          {AUTHORITIES.map(a => <option key={a} value={a}>{a}</option>)}
                        </select>
                      : <span style={{ color: C.sub }}>{r.issuing_authority}</span>}
                  </td>
                  <td style={{ padding: '9px 10px' }}>
                    {editId === r.id
                      ? <input type="checkbox" checked={!!editRow.required} onChange={e => setEditRow(p => ({ ...p, required: e.target.checked }))} />
                      : <span style={{ color: r.required ? C.gold : C.muted, fontSize: 11, fontWeight: 600 }}>{r.required ? 'Yes' : 'No'}</span>}
                  </td>
                  <td style={{ padding: '9px 10px' }}>
                    <span style={{ background: r.status === 'active' ? 'rgba(74,222,128,0.12)' : 'rgba(69,96,122,0.2)', color: r.status === 'active' ? C.green : C.muted, borderRadius: 6, padding: '2px 8px', fontSize: 11, fontWeight: 600 }}>{r.status}</span>
                  </td>
                  <td style={{ padding: '9px 10px' }}>
                    {editId === r.id ? (
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button onClick={() => handleSave(r.id)} style={{ ...btnGold, padding: '5px 10px' }}><CheckCircle size={11} />Save</button>
                        <button onClick={() => setEditId(null)} style={{ ...btnSec, padding: '5px 8px' }}>Cancel</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button onClick={() => { setEditId(r.id); setEditRow({ hs_code: r.hs_code, licence_name: r.licence_name, issuing_authority: r.issuing_authority, required: !!r.required }) }} style={{ ...btnSec, padding: '5px 8px' }}><Edit2 size={11} /></button>
                        {r.status === 'active' && <button onClick={() => handleDeactivate(r.id)} style={{ ...btnDanger, padding: '5px 8px' }}><Trash2 size={11} /></button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showAdd && (
        <Modal title="Add Licence Rule" onClose={() => setShowAdd(false)}>
          <form onSubmit={handleAdd}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>HS Code *</div>
                <input value={form.hs_code} onChange={e => setForm(p => ({ ...p, hs_code: e.target.value }))} placeholder="21069090" style={inp} required />
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Licence Name *</div>
                <input value={form.licence_name} onChange={e => setForm(p => ({ ...p, licence_name: e.target.value }))} placeholder="MCAZ Drug Registration" style={inp} required />
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Issuing Authority *</div>
                <select value={form.issuing_authority} onChange={e => setForm(p => ({ ...p, issuing_authority: e.target.value }))} style={inp}>
                  {AUTHORITIES.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: C.sub }}>
                <input type="checkbox" checked={form.required} onChange={e => setForm(p => ({ ...p, required: e.target.checked }))} />
                Licence Required
              </label>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Notes</div>
                <textarea value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} rows={2} style={{ ...inp, resize: 'vertical' }} />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowAdd(false)} style={btnSec}>Cancel</button>
                <button type="submit" style={btnGold}><Plus size={13} />Add Rule</button>
              </div>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
