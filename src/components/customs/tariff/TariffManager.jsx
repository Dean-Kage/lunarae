import { useState, useEffect, useCallback } from 'react'
import { Calculator, Plus, Edit2, Trash2, RefreshCw, X, CheckCircle, Search, Clock, ChevronRight, Star, ThumbsUp } from 'lucide-react'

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
const btnGreen  = { background: 'rgba(74,222,128,0.1)', border: '1px solid rgba(74,222,128,0.3)', borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: '#4ade80', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }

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
      <div style={{ ...card, maxWidth: 540, width: '100%', maxHeight: '88vh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{title}</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: C.sub, cursor: 'pointer', padding: 4 }}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

// Version Timeline Drawer (right slide-out, 400px)
function VersionDrawer({ tariffId, onClose, showToast }) {
  const [versions, setVersions] = useState([])
  const [loading,  setLoading]  = useState(false)

  useEffect(() => {
    if (!tariffId) return
    setLoading(true)
    apiFetch(`/api/customs/intelligence/tariff/${tariffId}/versions`)
      .then(res => setVersions(res.data || []))
      .catch(e => showToast(e.message, true))
      .finally(() => setLoading(false))
  }, [tariffId])

  async function handleRestore(versionId) {
    try {
      await apiFetch(`/api/customs/intelligence/tariff/${tariffId}/restore/${versionId}`, { method: 'POST' })
      showToast('Version restored')
      // Reload versions
      const res = await apiFetch(`/api/customs/intelligence/tariff/${tariffId}/versions`)
      setVersions(res.data || [])
    } catch (e) { showToast(e.message, true) }
  }

  const Flag = ({ v }) => (
    <span style={{ fontSize: 11, fontWeight: 600, color: v ? C.gold : C.muted }}>{v ? 'Yes' : 'No'}</span>
  )

  return (
    <>
      {/* Backdrop */}
      <div style={{ position: 'fixed', inset: 0, zIndex: 800, background: 'rgba(0,0,0,0.4)' }} onClick={onClose} />

      {/* Drawer */}
      <div style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 850,
        width: 400, background: '#080d18',
        borderLeft: `1px solid ${C.border}`,
        display: 'flex', flexDirection: 'column',
        animation: 'slideIn 0.2s ease',
      }}>
        <style>{`@keyframes slideIn { from { transform: translateX(100%) } to { transform: translateX(0) } }`}</style>

        {/* Drawer header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '18px 20px', borderBottom: `1px solid ${C.border}` }}>
          <Clock size={15} color={C.gold} />
          <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>Version Timeline</span>
          <div style={{ flex: 1 }} />
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: C.sub, cursor: 'pointer', padding: 4, display: 'flex' }}><X size={16} /></button>
        </div>

        {/* Drawer body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 20 }}>
          {loading ? (
            <div style={{ color: C.sub, textAlign: 'center', padding: 40 }}>Loading versions…</div>
          ) : versions.length === 0 ? (
            <div style={{ color: C.muted, fontSize: 13, textAlign: 'center', padding: 40 }}>No version history yet</div>
          ) : (
            <div style={{ position: 'relative' }}>
              {/* Timeline connector */}
              <div style={{ position: 'absolute', left: 11, top: 12, bottom: 12, width: 2, background: 'rgba(30,58,95,0.5)', borderRadius: 2 }} />

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingLeft: 34 }}>
                {versions.map((v, i) => {
                  const isCurrent = v.status === 'active' || i === 0
                  return (
                    <div
                      key={v.id}
                      style={{
                        position: 'relative',
                        background: isCurrent ? 'rgba(233,186,76,0.06)' : 'rgba(10,18,32,0.7)',
                        border: `1px solid ${isCurrent ? 'rgba(233,186,76,0.35)' : C.border}`,
                        borderRadius: 10,
                        padding: '12px 14px',
                      }}
                    >
                      {/* Dot */}
                      <div style={{
                        position: 'absolute', left: -29, top: 12,
                        width: 14, height: 14, borderRadius: '50%',
                        background: isCurrent ? C.gold : 'rgba(30,58,95,0.8)',
                        border: `2px solid ${isCurrent ? C.gold : C.border}`,
                      }} />

                      {/* Version badge + status */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: isCurrent ? C.gold : C.sub, background: isCurrent ? 'rgba(233,186,76,0.1)' : 'rgba(30,58,95,0.4)', padding: '2px 8px', borderRadius: 5 }}>
                          v{v.version_number || (versions.length - i)}
                        </span>
                        <span style={{
                          fontSize: 10, fontWeight: 600, padding: '1px 7px', borderRadius: 4,
                          background: isCurrent ? 'rgba(74,222,128,0.1)' : 'rgba(69,96,122,0.3)',
                          color: isCurrent ? C.green : C.muted,
                        }}>{isCurrent ? 'Active' : 'Historical'}</span>
                        {isCurrent && <Star size={11} color={C.gold} />}
                      </div>

                      {/* Dates */}
                      {(v.effective_from || v.effective_to) && (
                        <div style={{ fontSize: 11, color: C.muted, marginBottom: 8 }}>
                          {v.effective_from && <span>From: {new Date(v.effective_from).toLocaleDateString()}</span>}
                          {v.effective_from && v.effective_to && ' → '}
                          {v.effective_to && <span>{new Date(v.effective_to).toLocaleDateString()}</span>}
                        </div>
                      )}

                      {/* Rate values */}
                      <div style={{ display: 'flex', gap: 12, marginBottom: 8, flexWrap: 'wrap' }}>
                        {[['Duty', v.duty_rate], ['VAT', v.vat_rate], ['Surtax', v.surtax_rate]].map(([l, val]) => (
                          val != null && (
                            <div key={l} style={{ fontSize: 11 }}>
                              <span style={{ color: C.muted }}>{l}: </span>
                              <span style={{ color: C.blue, fontWeight: 600 }}>{val}%</span>
                            </div>
                          )
                        ))}
                      </div>

                      {/* CBCA / Licence flags */}
                      <div style={{ display: 'flex', gap: 16, marginBottom: 8 }}>
                        <div style={{ fontSize: 11 }}><span style={{ color: C.muted }}>CBCA: </span><Flag v={v.cbca_required} /></div>
                        <div style={{ fontSize: 11 }}><span style={{ color: C.muted }}>Licence: </span><Flag v={v.licence_required} /></div>
                      </div>

                      {/* Changed by + reason */}
                      {v.changed_by && (
                        <div style={{ fontSize: 11, color: C.muted, marginBottom: v.change_reason ? 4 : 0 }}>
                          Changed by: <span style={{ color: C.sub }}>{v.changed_by}</span>
                          {v.created_at && <span> · {new Date(v.created_at).toLocaleString()}</span>}
                        </div>
                      )}
                      {v.change_reason && (
                        <div style={{ fontSize: 11, color: C.sub, background: 'rgba(30,58,95,0.2)', borderRadius: 6, padding: '4px 8px', marginBottom: 8 }}>
                          "{v.change_reason}"
                        </div>
                      )}

                      {/* Restore button for historical */}
                      {!isCurrent && (
                        <button
                          onClick={() => handleRestore(v.id)}
                          style={{ ...btnGreen, padding: '4px 10px', fontSize: 11 }}
                        >
                          <RefreshCw size={10} />Restore
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}

const BLANK_FORM = { hs_code: '', description: '', duty_rate: '', vat_rate: '15', surtax_rate: '0', cbca_required: false, licence_required: false, change_reason: '' }

export default function TariffManager() {
  const [rows,       setRows]       = useState([])
  const [loading,    setLoading]    = useState(false)
  const [search,     setSearch]     = useState('')
  const [editId,     setEditId]     = useState(null)
  const [editRow,    setEditRow]    = useState({})
  const [showAdd,    setShowAdd]    = useState(false)
  const [form,       setForm]       = useState(BLANK_FORM)
  const [histId,     setHistId]     = useState(null)
  const [history,    setHistory]    = useState([])
  const [versionId,  setVersionId]  = useState(null)  // for new version drawer
  const [toast,      setToast]      = useState(null)

  function showToast(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 3000)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ status: 'active' })
      if (search) params.set('search', search)
      const res = await apiFetch(`/api/customs/intelligence/tariff?${params}`)
      setRows(res.data || [])
    } catch (e) { showToast(e.message, true) }
    setLoading(false)
  }, [search])

  useEffect(() => {
    const t = setTimeout(load, 300)
    return () => clearTimeout(t)
  }, [load])

  async function handleAdd(e) {
    e.preventDefault()
    try {
      await apiFetch('/api/customs/intelligence/tariff', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          duty_rate: parseFloat(form.duty_rate) || 0,
          vat_rate: parseFloat(form.vat_rate) || 15,
          surtax_rate: parseFloat(form.surtax_rate) || 0,
        }),
      })
      showToast('Tariff rule added')
      setShowAdd(false)
      setForm(BLANK_FORM)
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handleSave(id) {
    try {
      await apiFetch(`/api/customs/intelligence/tariff/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editRow,
          duty_rate: parseFloat(editRow.duty_rate) || 0,
          vat_rate: parseFloat(editRow.vat_rate) || 15,
          surtax_rate: parseFloat(editRow.surtax_rate) || 0,
        }),
      })
      showToast('Updated')
      setEditId(null)
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handleDeactivate(id) {
    try {
      await apiFetch(`/api/customs/intelligence/tariff/${id}`, { method: 'DELETE' })
      showToast('Deactivated')
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function loadHistory(id) {
    try {
      const res = await apiFetch(`/api/customs/intelligence/tariff/${id}/history`)
      setHistory(res.data || [])
      setHistId(id)
    } catch (e) { showToast(e.message, true) }
  }

  const Flag = ({ v }) => (
    <span style={{ fontSize: 11, fontWeight: 600, color: v ? C.gold : C.muted }}>{v ? 'Yes' : 'No'}</span>
  )

  return (
    <div style={{ color: C.text, fontFamily: "'DM Sans', sans-serif" }}>
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 999, background: toast.err ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.12)', border: `1px solid ${toast.err ? C.red : C.green}`, borderRadius: 10, padding: '10px 18px', fontSize: 13, color: toast.err ? C.red : C.green }}>{toast.msg}</div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <Calculator size={18} color={C.gold} />
        <span style={{ fontSize: 16, fontWeight: 700 }}>Tariff Manager</span>
        <div style={{ flex: 1 }} />
        <button onClick={load} style={btnSec}><RefreshCw size={12} />Refresh</button>
        <button onClick={() => setShowAdd(true)} style={btnGold}><Plus size={13} />Add Rule</button>
      </div>

      {/* Search */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0 12px', height: 38, maxWidth: 320, marginBottom: 14 }}>
        <Search size={13} color={C.muted} />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search HS code or description…" style={{ flex: 1, background: 'none', border: 'none', outline: 'none', fontSize: 13, color: C.text, fontFamily: 'inherit' }} />
      </div>

      {/* Table */}
      <div style={{ ...card, overflowX: 'auto' }}>
        {loading ? <div style={{ color: C.sub, padding: 20, textAlign: 'center' }}>Loading…</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                {['HS Code', 'Description', 'Duty %', 'VAT %', 'Surtax %', 'CBCA', 'Licence', 'Ver', 'Actions'].map(h => (
                  <th key={h} style={{ textAlign: 'left', padding: '8px 10px', color: C.sub, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 600, whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={9} style={{ padding: 28, textAlign: 'center', color: C.muted }}>No tariff rules found</td></tr>}
              {rows.map(r => (
                <tr key={r.id} style={{ borderBottom: `1px solid rgba(30,58,95,0.2)` }}>
                  <td style={{ padding: '8px 10px' }}>
                    {editId === r.id
                      ? <input value={editRow.hs_code ?? ''} onChange={e => setEditRow(p => ({ ...p, hs_code: e.target.value }))} style={{ ...inp, width: 100 }} />
                      : <code style={{ color: C.gold }}>{r.hs_code}</code>}
                  </td>
                  <td style={{ padding: '8px 10px', color: C.sub, maxWidth: 200 }}>
                    {editId === r.id
                      ? <input value={editRow.description ?? ''} onChange={e => setEditRow(p => ({ ...p, description: e.target.value }))} style={{ ...inp, width: '100%' }} />
                      : <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block', maxWidth: 200 }}>{r.description || '—'}</span>}
                  </td>
                  {['duty_rate', 'vat_rate', 'surtax_rate'].map(k => (
                    <td key={k} style={{ padding: '8px 10px' }}>
                      {editId === r.id
                        ? <input type="number" step="0.01" value={editRow[k] ?? ''} onChange={e => setEditRow(p => ({ ...p, [k]: e.target.value }))} style={{ ...inp, width: 70 }} />
                        : <span style={{ color: C.blue }}>{r[k]}%</span>}
                    </td>
                  ))}
                  {['cbca_required', 'licence_required'].map(k => (
                    <td key={k} style={{ padding: '8px 10px' }}>
                      {editId === r.id
                        ? <input type="checkbox" checked={!!editRow[k]} onChange={e => setEditRow(p => ({ ...p, [k]: e.target.checked }))} />
                        : <Flag v={r[k]} />}
                    </td>
                  ))}
                  {/* Version count badge */}
                  <td style={{ padding: '8px 10px' }}>
                    <span style={{ fontSize: 10, fontWeight: 700, background: 'rgba(96,165,250,0.12)', color: C.blue, border: '1px solid rgba(96,165,250,0.2)', borderRadius: 5, padding: '2px 6px' }}>
                      v{r.version_count || 1}
                    </span>
                  </td>
                  <td style={{ padding: '8px 10px' }}>
                    {editId === r.id ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {/* Reason for change input */}
                        <input
                          value={editRow.change_reason ?? ''}
                          onChange={e => setEditRow(p => ({ ...p, change_reason: e.target.value }))}
                          placeholder="Reason for change…"
                          style={{ ...inp, fontSize: 11, padding: '5px 9px' }}
                        />
                        <div style={{ display: 'flex', gap: 5 }}>
                          <button onClick={() => handleSave(r.id)} style={{ ...btnGold, padding: '5px 10px' }}><CheckCircle size={11} />Save</button>
                          <button onClick={() => setEditId(null)} style={{ ...btnSec, padding: '5px 8px' }}>Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button onClick={() => setVersionId(r.id)} style={{ ...btnSec, padding: '5px 8px' }} title="Version Timeline"><Clock size={11} /></button>
                        <button onClick={() => { setEditId(r.id); setEditRow({ hs_code: r.hs_code, description: r.description, duty_rate: r.duty_rate, vat_rate: r.vat_rate, surtax_rate: r.surtax_rate, cbca_required: !!r.cbca_required, licence_required: !!r.licence_required, change_reason: '' }) }} style={{ ...btnSec, padding: '5px 8px' }} title="Edit"><Edit2 size={11} /></button>
                        <button onClick={() => handleDeactivate(r.id)} style={{ ...btnDanger, padding: '5px 8px' }} title="Deactivate"><Trash2 size={11} /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add Modal */}
      {showAdd && (
        <Modal title="Add Tariff Rule" onClose={() => setShowAdd(false)}>
          <form onSubmit={handleAdd}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>HS Code *</div>
                <input value={form.hs_code} onChange={e => setForm(p => ({ ...p, hs_code: e.target.value }))} placeholder="18069010" style={inp} required />
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Description</div>
                <input value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} placeholder="Chocolate with filling" style={inp} />
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                {[['Duty %', 'duty_rate', '40'], ['VAT %', 'vat_rate', '15'], ['Surtax %', 'surtax_rate', '0']].map(([l, k, ph]) => (
                  <div key={k} style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>{l}</div>
                    <input type="number" step="0.01" value={form[k]} onChange={e => setForm(p => ({ ...p, [k]: e.target.value }))} placeholder={ph} style={inp} />
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 20 }}>
                {[['cbca_required', 'CBCA Required'], ['licence_required', 'Licence Required']].map(([k, l]) => (
                  <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: C.sub }}>
                    <input type="checkbox" checked={form[k]} onChange={e => setForm(p => ({ ...p, [k]: e.target.checked }))} />{l}
                  </label>
                ))}
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Reason for Change</div>
                <input value={form.change_reason} onChange={e => setForm(p => ({ ...p, change_reason: e.target.value }))} placeholder="e.g. Budget 2026 update" style={inp} />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowAdd(false)} style={btnSec}>Cancel</button>
                <button type="submit" style={btnGold}><Plus size={13} />Add Rule</button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* History Modal (legacy JSON diff view) */}
      {histId && (
        <Modal title="Change History" onClose={() => setHistId(null)}>
          {history.length === 0
            ? <div style={{ color: C.muted, fontSize: 13 }}>No history yet</div>
            : history.map(h => (
              <div key={h.id} style={{ borderBottom: `1px solid ${C.border}`, paddingBottom: 12, marginBottom: 12 }}>
                <div style={{ fontSize: 11, color: C.muted, marginBottom: 6 }}>{new Date(h.created_at).toLocaleString()} — {h.changed_by || 'system'}</div>
                <div style={{ display: 'flex', gap: 16 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, textTransform: 'uppercase' }}>Before</div>
                    <pre style={{ fontSize: 11, color: C.red, background: 'rgba(248,113,113,0.05)', borderRadius: 6, padding: 8, margin: 0, overflowX: 'auto' }}>{JSON.stringify(JSON.parse(h.old_values || '{}'), null, 2)}</pre>
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, textTransform: 'uppercase' }}>After</div>
                    <pre style={{ fontSize: 11, color: C.green, background: 'rgba(74,222,128,0.05)', borderRadius: 6, padding: 8, margin: 0, overflowX: 'auto' }}>{JSON.stringify(JSON.parse(h.new_values || '{}'), null, 2)}</pre>
                  </div>
                </div>
              </div>
            ))
          }
        </Modal>
      )}

      {/* Version Timeline Drawer */}
      {versionId && (
        <VersionDrawer
          tariffId={versionId}
          onClose={() => setVersionId(null)}
          showToast={showToast}
        />
      )}
    </div>
  )
}
