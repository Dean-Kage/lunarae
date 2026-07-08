import { useState, useEffect, useCallback } from 'react'
import { FileText, Plus, X, CheckCircle, RefreshCw, Trash2, AlertTriangle, TrendingUp, GitMerge } from 'lucide-react'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd',
}
const card    = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }
const inp     = { background: 'rgba(6,9,15,0.7)', border: `1px solid ${C.border}`, borderRadius: 9, padding: '9px 13px', fontSize: 13, color: C.text, outline: 'none', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' }
const btnGold = { background: 'linear-gradient(135deg,#e9ba4c,#c8921a)', border: 'none', borderRadius: 9, padding: '8px 18px', fontSize: 12, fontWeight: 700, color: '#06090f', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }
const btnSec  = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: C.sub, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }
const btnGreen = { background: 'rgba(74,222,128,0.1)', border: '1px solid rgba(74,222,128,0.3)', borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: C.green, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }
const btnDanger = { background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)', borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: C.red, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }

const ST_COLOR = { draft: C.blue, published: C.green, expired: C.red, pending_review: C.gold, superseded: C.muted, archived: C.muted }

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
      <div style={{ ...card, maxWidth: 520, width: '100%', maxHeight: '85vh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{title}</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: C.sub, cursor: 'pointer', padding: 4 }}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export default function SIUpdates() {
  const [sis,      setSis]      = useState([])
  const [selected, setSelected] = useState(null)
  const [changes,  setChanges]  = useState([])
  const [impact,   setImpact]   = useState(null)
  const [loading,  setLoading]  = useState(false)
  const [showAddSI,  setShowAddSI]  = useState(false)
  const [showAddChg, setShowAddChg] = useState(false)
  const [toast,    setToast]    = useState(null)
  const [siForm,   setSiForm]   = useState({ si_number: '', title: '', effective_date: '', expiry_date: '', publication_date: '', gazette_number: '', summary: '', supersedes_si: '' })
  const [chgForm,  setChgForm]  = useState({ hs_code: '', old_duty: '', new_duty: '', cbca_required: false, licence_required: false, notes: '' })
  const [statusFilter, setStatusFilter] = useState('')

  function showToast(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 3000)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = statusFilter ? `?status=${statusFilter}` : ''
      const res = await apiFetch(`/api/customs/intelligence/si${params}`)
      setSis(res.data || [])
    } catch (e) { showToast(e.message, true) }
    setLoading(false)
  }, [statusFilter])

  useEffect(() => { load() }, [load])

  async function loadChanges(id) {
    try {
      const res = await apiFetch(`/api/customs/intelligence/si/${id}/changes`)
      setChanges(res.data || [])
    } catch { setChanges([]) }
  }

  async function loadImpact(id) {
    try {
      const res = await apiFetch(`/api/customs/intelligence/si/${id}/impact`)
      setImpact(res.data || null)
    } catch { setImpact(null) }
  }

  async function selectSI(si) {
    setSelected(si)
    setImpact(null)
    await Promise.all([loadChanges(si.id), loadImpact(si.id)])
  }

  async function handleAddSI(e) {
    e.preventDefault()
    try {
      await apiFetch('/api/customs/intelligence/si', { method: 'POST', body: JSON.stringify(siForm) })
      showToast('Statutory Instrument created')
      setShowAddSI(false)
      setSiForm({ si_number: '', title: '', effective_date: '', expiry_date: '', publication_date: '', gazette_number: '', summary: '', supersedes_si: '' })
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handlePublish(id) {
    try {
      await apiFetch(`/api/customs/intelligence/si/${id}/publish`, { method: 'PUT' })
      showToast('Published')
      load()
      if (selected?.id === id) setSelected(s => ({ ...s, status: 'published' }))
    } catch (e) { showToast(e.message, true) }
  }

  async function handleStatusChange(id, newStatus) {
    try {
      await apiFetch(`/api/customs/intelligence/si/${id}/status`, { method: 'PUT', body: JSON.stringify({ status: newStatus }) })
      showToast(`Status changed to ${newStatus}`)
      load()
      if (selected?.id === id) setSelected(s => ({ ...s, status: newStatus }))
    } catch (e) { showToast(e.message, true) }
  }

  async function handleAddChange(e) {
    e.preventDefault()
    try {
      await apiFetch(`/api/customs/intelligence/si/${selected.id}/changes`, {
        method: 'POST',
        body: JSON.stringify({ ...chgForm, old_duty: parseFloat(chgForm.old_duty) || 0, new_duty: parseFloat(chgForm.new_duty) || 0 }),
      })
      showToast('HS Change added')
      setShowAddChg(false)
      setChgForm({ hs_code: '', old_duty: '', new_duty: '', cbca_required: false, licence_required: false, notes: '' })
      loadChanges(selected.id)
    } catch (e) { showToast(e.message, true) }
  }

  async function deleteChange(chgId) {
    try {
      await apiFetch(`/api/customs/intelligence/si/${selected.id}/changes/${chgId}`, { method: 'DELETE' })
      showToast('Removed')
      loadChanges(selected.id)
    } catch (e) { showToast(e.message, true) }
  }

  return (
    <div style={{ color: C.text, fontFamily: "'DM Sans', sans-serif" }}>
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 999, background: toast.err ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.12)', border: `1px solid ${toast.err ? C.red : C.green}`, borderRadius: 10, padding: '10px 18px', fontSize: 13, color: toast.err ? C.red : C.green }}>{toast.msg}</div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <FileText size={18} color={C.gold} />
        <span style={{ fontSize: 16, fontWeight: 700 }}>SI Updates Manager</span>
        <div style={{ flex: 1 }} />
        <button onClick={load} style={btnSec}><RefreshCw size={12} />Refresh</button>
        <button onClick={() => setShowAddSI(true)} style={btnGold}><Plus size={13} />Add SI</button>
      </div>

      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        {/* SI List */}
        <div style={{ ...card, width: 280, flexShrink: 0 }}>
          <div style={{ marginBottom: 10 }}>
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ ...inp, fontSize: 12 }}>
              <option value="">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="pending_review">Pending Review</option>
              <option value="published">Published</option>
              <option value="superseded">Superseded</option>
              <option value="expired">Expired</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          {loading && <div style={{ color: C.sub, fontSize: 13 }}>Loading…</div>}
          {sis.length === 0 && !loading && <div style={{ color: C.muted, fontSize: 13 }}>No SIs found</div>}
          {sis.map(si => (
            <div key={si.id} onClick={() => selectSI(si)} style={{
              padding: '10px 12px', borderRadius: 9, cursor: 'pointer', marginBottom: 4,
              background: selected?.id === si.id ? 'rgba(233,186,76,0.08)' : 'transparent',
              border: `1px solid ${selected?.id === si.id ? 'rgba(233,186,76,0.2)' : 'transparent'}`,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: ST_COLOR[si.status] || C.sub, background: `${ST_COLOR[si.status] || C.sub}22`, borderRadius: 5, padding: '1px 7px' }}>{si.status}</span>
              </div>
              <div style={{ fontSize: 13, fontWeight: 600, color: C.text, lineHeight: 1.3 }}>{si.si_number}</div>
              <div style={{ fontSize: 11, color: C.sub, marginTop: 2 }}>{si.title?.slice(0, 50)}{si.title?.length > 50 ? '…' : ''}</div>
              {si.supersedes_si && <div style={{ fontSize: 10, color: C.gold, marginTop: 3, display: 'flex', alignItems: 'center', gap: 3 }}><GitMerge size={9} />Supersedes SI #{si.supersedes_si}</div>}
              {si.superseded_by && <div style={{ fontSize: 10, color: C.muted, marginTop: 3 }}>Superseded by #{si.superseded_by}</div>}
            </div>
          ))}
        </div>

        {/* SI Detail */}
        {selected ? (
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ ...card, marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 12 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{selected.si_number} — {selected.title}</div>
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 4 }}>Effective: {selected.effective_date || '—'} {selected.expiry_date ? `| Expires: ${selected.expiry_date}` : ''}</div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: ST_COLOR[selected.status] || C.sub, background: `${ST_COLOR[selected.status] || C.sub}22`, borderRadius: 6, padding: '3px 10px', flexShrink: 0 }}>{selected.status}</span>
              </div>
              {selected.summary && <div style={{ fontSize: 13, color: C.sub, lineHeight: 1.6, marginBottom: 12 }}>{selected.summary}</div>}
              {(selected.publication_date || selected.gazette_number) && (
                <div style={{ display: 'flex', gap: 16, fontSize: 12, color: C.sub, marginBottom: 10 }}>
                  {selected.gazette_number && <span><span style={{ color: C.muted }}>Gazette: </span>{selected.gazette_number}</span>}
                  {selected.publication_date && <span><span style={{ color: C.muted }}>Published: </span>{selected.publication_date}</span>}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {selected.status === 'draft' && <button onClick={() => handleStatusChange(selected.id, 'pending_review')} style={btnSec}><AlertTriangle size={12} />Send for Review</button>}
                {(selected.status === 'draft' || selected.status === 'pending_review') && <button onClick={() => handlePublish(selected.id)} style={btnGreen}><CheckCircle size={12} />Publish</button>}
                {selected.status === 'published' && <button onClick={() => handleStatusChange(selected.id, 'archived')} style={btnSec}>Archive</button>}
                <button onClick={() => setShowAddChg(true)} style={btnGold}><Plus size={13} />Add HS Change</button>
              </div>
            </div>

            {/* Impact Analysis */}
            {impact && (
              <div style={{ ...card, marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 12 }}>
                  <TrendingUp size={14} color={C.gold} />
                  <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Impact Analysis</div>
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  {[
                    ['HS Codes Affected', impact.affected_hs_codes, C.blue],
                    ['Duty Increases', impact.duty_increases, C.red],
                    ['Duty Decreases', impact.duty_decreases, C.green],
                    ['CBCA Changes', impact.cbca_changes, C.gold],
                    ['Licence Changes', impact.licence_changes, '#a78bfa'],
                    ['Affected BOEs', impact.affected_boes, C.text],
                  ].map(([l, v, col]) => (
                    <div key={l} style={{ background: 'rgba(6,9,15,0.5)', border: `1px solid ${C.border}`, borderRadius: 10, padding: '10px 16px', minWidth: 110 }}>
                      <div style={{ fontSize: 10, color: C.sub, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{l}</div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: col }}>{v ?? 0}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={card}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.text, marginBottom: 12 }}>HS Code Changes ({changes.length})</div>
              {changes.length === 0 && <div style={{ color: C.muted, fontSize: 13 }}>No changes yet</div>}
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                {changes.length > 0 && (
                  <thead>
                    <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                      {['HS Code', 'Old Duty', 'New Duty', 'CBCA', 'Licence', 'Notes', ''].map(h => (
                        <th key={h} style={{ textAlign: 'left', padding: '6px 10px', color: C.sub, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {changes.map(c => (
                    <tr key={c.id} style={{ borderBottom: `1px solid rgba(30,58,95,0.2)` }}>
                      <td style={{ padding: '8px 10px' }}><code style={{ color: C.gold }}>{c.hs_code}</code></td>
                      <td style={{ padding: '8px 10px', color: C.red }}>{c.old_duty}%</td>
                      <td style={{ padding: '8px 10px', color: C.green }}>{c.new_duty}%</td>
                      <td style={{ padding: '8px 10px', color: c.cbca_required ? C.gold : C.muted }}>{c.cbca_required ? 'Yes' : 'No'}</td>
                      <td style={{ padding: '8px 10px', color: c.licence_required ? C.gold : C.muted }}>{c.licence_required ? 'Yes' : 'No'}</td>
                      <td style={{ padding: '8px 10px', color: C.sub, fontSize: 12 }}>{c.notes || '—'}</td>
                      <td style={{ padding: '8px 10px' }}>
                        <button onClick={() => deleteChange(c.id)} style={{ ...btnDanger, padding: '4px 8px' }}><Trash2 size={11} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: 14 }}>Select an SI to view details</div>
        )}
      </div>

      {/* Add SI Modal */}
      {showAddSI && (
        <Modal title="New Statutory Instrument" onClose={() => setShowAddSI(false)}>
          <form onSubmit={handleAddSI}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {[['SI Number', 'si_number', 'text', 'SI 100 of 2024'], ['Title', 'title', 'text', 'Customs Tariff Amendment'], ['Effective Date', 'effective_date', 'date', ''], ['Expiry Date (optional)', 'expiry_date', 'date', ''], ['Publication Date (optional)', 'publication_date', 'date', '']].map(([l, k, t, ph]) => (
                <div key={k}>
                  <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>{l}</div>
                  <input type={t} value={siForm[k]} onChange={e => setSiForm(p => ({ ...p, [k]: e.target.value }))} placeholder={ph} style={inp} required={!l.includes('optional')} />
                </div>
              ))}
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Gazette Number (optional)</div>
                <input value={siForm.gazette_number} onChange={e => setSiForm(p => ({ ...p, gazette_number: e.target.value }))} placeholder="Gazette No. 1234" style={inp} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Supersedes SI ID (optional)</div>
                <input type="number" value={siForm.supersedes_si} onChange={e => setSiForm(p => ({ ...p, supersedes_si: e.target.value }))} placeholder="ID of the SI being superseded" style={inp} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Summary</div>
                <textarea value={siForm.summary} onChange={e => setSiForm(p => ({ ...p, summary: e.target.value }))} rows={3} style={{ ...inp, resize: 'vertical' }} />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowAddSI(false)} style={btnSec}>Cancel</button>
                <button type="submit" style={btnGold}><Plus size={13} />Create SI</button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* Add HS Change Modal */}
      {showAddChg && selected && (
        <Modal title={`Add HS Change to ${selected.si_number}`} onClose={() => setShowAddChg(false)}>
          <form onSubmit={handleAddChange}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>HS Code</div>
                <input value={chgForm.hs_code} onChange={e => setChgForm(p => ({ ...p, hs_code: e.target.value }))} placeholder="18069010" style={inp} required />
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Old Duty %</div>
                  <input type="number" step="0.01" value={chgForm.old_duty} onChange={e => setChgForm(p => ({ ...p, old_duty: e.target.value }))} style={inp} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>New Duty %</div>
                  <input type="number" step="0.01" value={chgForm.new_duty} onChange={e => setChgForm(p => ({ ...p, new_duty: e.target.value }))} style={inp} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 20 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: C.sub }}>
                  <input type="checkbox" checked={chgForm.cbca_required} onChange={e => setChgForm(p => ({ ...p, cbca_required: e.target.checked }))} />
                  CBCA Required
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: C.sub }}>
                  <input type="checkbox" checked={chgForm.licence_required} onChange={e => setChgForm(p => ({ ...p, licence_required: e.target.checked }))} />
                  Licence Required
                </label>
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Notes</div>
                <textarea value={chgForm.notes} onChange={e => setChgForm(p => ({ ...p, notes: e.target.value }))} rows={2} style={{ ...inp, resize: 'vertical' }} />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowAddChg(false)} style={btnSec}>Cancel</button>
                <button type="submit" style={btnGold}><Plus size={13} />Add Change</button>
              </div>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
