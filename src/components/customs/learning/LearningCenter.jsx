import { useState, useEffect, useCallback } from 'react'
import { Brain, Plus, Edit2, Trash2, Star, RefreshCw, X, CheckCircle, ThumbsUp, ThumbsDown, BarChart2 } from 'lucide-react'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd',
}
const card = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }
const inp  = { background: 'rgba(6,9,15,0.7)', border: `1px solid ${C.border}`, borderRadius: 9, padding: '9px 13px', fontSize: 13, color: C.text, outline: 'none', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' }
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

const STATUS_COLOR = { active: C.green, promoted: C.gold, inactive: C.muted, deleted: C.red }

// Confidence thresholds: approvals → minimum confidence %
const CONF_THRESHOLDS = [
  { approvals: 1,  conf: 55 },
  { approvals: 2,  conf: 65 },
  { approvals: 3,  conf: 72 },
  { approvals: 5,  conf: 80 },
  { approvals: 10, conf: 90 },
  { approvals: 20, conf: 99 },
]

// Confidence tiers for the growth chart
const CONF_TIERS = [
  { label: '55%', min: 55, max: 64, color: '#f87171' },
  { label: '65%', min: 65, max: 71, color: '#fb923c' },
  { label: '72%', min: 72, max: 79, color: '#e9ba4c' },
  { label: '80%', min: 80, max: 89, color: '#60a5fa' },
  { label: '90%', min: 90, max: 98, color: '#a78bfa' },
  { label: '99%', min: 99, max: 100, color: '#4ade80' },
]

function ConfidenceBar({ value }) {
  const c = value ?? 0
  const confColor = c >= 90 ? '#4ade80' : c >= 75 ? '#e9ba4c' : c >= 55 ? '#60a5fa' : '#f87171'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 90 }}>
      <div style={{ flex: 1, height: 4, background: 'rgba(30,45,71,0.8)', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${c}%`, background: confColor, borderRadius: 2 }} />
      </div>
      <span style={{ fontSize: 11, color: confColor, minWidth: 32 }}>{c}%</span>
    </div>
  )
}

function LearningGrowthChart({ rows }) {
  // Count how many rules fall in each tier
  const tierCounts = CONF_TIERS.map(t => ({
    ...t,
    count: rows.filter(r => (r.confidence ?? 0) >= t.min && (r.confidence ?? 0) <= t.max).length,
  }))
  const maxCount = Math.max(...tierCounts.map(t => t.count), 1)

  return (
    <div style={{ ...card }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <BarChart2 size={14} color={C.gold} />
        <span style={{ fontSize: 12, fontWeight: 700, color: C.text }}>Learning Growth</span>
        <span style={{ fontSize: 11, color: C.muted, marginLeft: 4 }}>Confidence distribution</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 70 }}>
        {tierCounts.map(t => (
          <div key={t.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <div style={{ fontSize: 10, color: t.color, fontWeight: 700 }}>{t.count || ''}</div>
            <div style={{ width: '100%', borderRadius: '3px 3px 0 0', background: `${t.color}28`, border: `1px solid ${t.color}55`, minHeight: 4, height: Math.max(4, (t.count / maxCount) * 44) }} />
            <div style={{ fontSize: 10, color: C.muted }}>{t.label}</div>
          </div>
        ))}
      </div>
    </div>
  )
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

export default function LearningCenter() {
  const [rows,         setRows]         = useState([])
  const [stats,        setStats]        = useState({})
  const [loading,      setLoading]      = useState(false)
  const [filterStatus, setFilterStatus] = useState('')
  const [search,       setSearch]       = useState('')
  const [showAdd,      setShowAdd]      = useState(false)
  const [editId,       setEditId]       = useState(null)
  const [editRow,      setEditRow]      = useState({})
  const [toast,        setToast]        = useState(null)
  const [form,         setForm]         = useState({ description_pattern: '', hs_code: '', confidence: '', notes: '' })

  function showToast(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 3000)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterStatus) params.set('status', filterStatus)
      const [res, st] = await Promise.all([
        apiFetch(`/api/customs/intelligence/learning?${params}`),
        apiFetch('/api/customs/intelligence/learning/stats'),
      ])
      setRows(res.data || [])
      setStats(st.data || {})
    } catch (e) { showToast(e.message, true) }
    setLoading(false)
  }, [filterStatus])

  useEffect(() => { load() }, [load])

  const visible = rows.filter(r => !search || r.description_pattern?.toLowerCase().includes(search.toLowerCase()) || r.hs_code?.includes(search))

  async function handleAdd(e) {
    e.preventDefault()
    try {
      await apiFetch('/api/customs/intelligence/learning', { method: 'POST', body: JSON.stringify({ ...form, confidence: parseFloat(form.confidence) || null }) })
      showToast('Rule added')
      setShowAdd(false)
      setForm({ description_pattern: '', hs_code: '', confidence: '', notes: '' })
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handleSaveEdit(id) {
    try {
      await apiFetch(`/api/customs/intelligence/learning/${id}`, { method: 'PUT', body: JSON.stringify(editRow) })
      showToast('Updated')
      setEditId(null)
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handlePromote(id) {
    try {
      await apiFetch(`/api/customs/intelligence/learning/${id}/promote`, { method: 'POST' })
      showToast('Promoted to Knowledge Base')
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handleApprove(id) {
    try {
      await apiFetch(`/api/customs/intelligence/learning/${id}/approve`, { method: 'POST' })
      showToast('Approved — confidence recalculated')
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handleReject(id) {
    try {
      await apiFetch(`/api/customs/intelligence/learning/${id}/reject`, { method: 'POST' })
      showToast('Rejected')
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handleDeactivate(id) {
    try {
      await apiFetch(`/api/customs/intelligence/learning/${id}`, { method: 'PUT', body: JSON.stringify({ status: 'inactive' }) })
      showToast('Deactivated')
      load()
    } catch (e) { showToast(e.message, true) }
  }

  return (
    <div style={{ color: C.text, fontFamily: "'DM Sans', sans-serif" }}>
      {/* Toast */}
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 999, background: toast.err ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.12)', border: `1px solid ${toast.err ? C.red : C.green}`, borderRadius: 10, padding: '10px 18px', fontSize: 13, color: toast.err ? C.red : C.green }}>
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <Brain size={18} color={C.gold} />
        <span style={{ fontSize: 16, fontWeight: 700 }}>Learning Center</span>
        <div style={{ flex: 1 }} />
        <button onClick={() => load()} style={btnSec}><RefreshCw size={12} />Refresh</button>
        <button onClick={() => setShowAdd(true)} style={btnGold}><Plus size={13} />Add Rule</button>
      </div>

      {/* Stats bar */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
        {[['Total', stats.total, C.text], ['Active', stats.active, C.green], ['Promoted', stats.promoted, C.gold], ['Avg Confidence', stats.avg_confidence ? `${stats.avg_confidence}%` : '—', C.blue]].map(([l, v, col]) => (
          <div key={l} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: '10px 16px', fontSize: 12 }}>
            <div style={{ color: C.sub }}>{l}</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: col }}>{v ?? '—'}</div>
          </div>
        ))}
      </div>

      {/* Adaptive confidence thresholds card + growth chart */}
      <div style={{ display: 'flex', gap: 14, marginBottom: 18, flexWrap: 'wrap' }}>
        {/* Threshold table */}
        <div style={{ ...card, flex: '1 1 300px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 12 }}>Adaptive Confidence Thresholds</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {CONF_THRESHOLDS.map(t => (
              <div key={t.approvals} style={{ background: 'rgba(6,9,15,0.6)', border: `1px solid ${C.border}`, borderRadius: 8, padding: '6px 10px', textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 11, color: C.muted, marginBottom: 2 }}>{t.approvals === 20 ? '20+' : t.approvals} appr.</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: t.conf >= 90 ? C.green : t.conf >= 80 ? C.blue : t.conf >= 72 ? C.gold : C.sub }}>{t.conf}%</div>
              </div>
            ))}
          </div>
        </div>

        {/* Growth chart */}
        <div style={{ flex: '1 1 300px' }}>
          <LearningGrowthChart rows={rows} />
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search pattern or HS code…" style={{ ...inp, maxWidth: 260 }} />
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={{ ...inp, maxWidth: 140 }}>
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="promoted">Promoted</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {/* Table */}
      <div style={{ ...card, overflowX: 'auto' }}>
        {loading ? <div style={{ color: C.sub, padding: 20, textAlign: 'center' }}>Loading…</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                {['Pattern', 'HS Code', 'Confidence', 'Approvals', 'Times Applied', 'Last Used', 'Status', 'Actions'].map(h => (
                  <th key={h} style={{ textAlign: 'left', padding: '8px 12px', color: C.sub, fontWeight: 600, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr><td colSpan={8} style={{ padding: '28px', textAlign: 'center', color: C.muted }}>No rules found</td></tr>
              )}
              {visible.map(r => (
                <tr key={r.id} style={{ borderBottom: `1px solid rgba(30,58,95,0.25)` }}>
                  <td style={{ padding: '9px 12px' }}>
                    {editId === r.id
                      ? <input value={editRow.description_pattern ?? ''} onChange={e => setEditRow(p => ({ ...p, description_pattern: e.target.value }))} style={{ ...inp, width: 200 }} />
                      : <span style={{ color: C.text }}>{r.description_pattern || <em style={{ color: C.muted }}>—</em>}</span>
                    }
                  </td>
                  <td style={{ padding: '9px 12px' }}>
                    {editId === r.id
                      ? <input value={editRow.hs_code ?? ''} onChange={e => setEditRow(p => ({ ...p, hs_code: e.target.value }))} style={{ ...inp, width: 100 }} />
                      : <code style={{ color: C.gold, fontSize: 12 }}>{r.hs_code || '—'}</code>
                    }
                  </td>
                  <td style={{ padding: '9px 12px', minWidth: 130 }}>
                    {editId === r.id
                      ? <input type="number" value={editRow.confidence ?? ''} onChange={e => setEditRow(p => ({ ...p, confidence: e.target.value }))} style={{ ...inp, width: 80 }} />
                      : <ConfidenceBar value={r.confidence} />
                    }
                  </td>
                  <td style={{ padding: '9px 12px', color: C.sub }}>{r.approval_count ?? 0}</td>
                  <td style={{ padding: '9px 12px', color: C.muted, fontSize: 12 }}>{r.times_applied ?? 0}</td>
                  <td style={{ padding: '9px 12px', color: C.muted, fontSize: 11 }}>
                    {r.last_used_at ? new Date(r.last_used_at).toLocaleDateString() : '—'}
                  </td>
                  <td style={{ padding: '9px 12px' }}>
                    <span style={{ background: `${STATUS_COLOR[r.status] || C.muted}22`, color: STATUS_COLOR[r.status] || C.muted, borderRadius: 6, padding: '2px 8px', fontSize: 11, fontWeight: 600 }}>{r.status}</span>
                  </td>
                  <td style={{ padding: '9px 12px' }}>
                    {editId === r.id ? (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button onClick={() => handleSaveEdit(r.id)} style={{ ...btnGold, padding: '5px 12px' }}><CheckCircle size={11} />Save</button>
                        <button onClick={() => setEditId(null)} style={{ ...btnSec, padding: '5px 10px' }}>Cancel</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {/* Approve */}
                        {r.status === 'active' && (
                          <button onClick={() => handleApprove(r.id)} style={{ ...btnGreen, padding: '5px 8px' }} title="Approve — increments approval count">
                            <ThumbsUp size={11} />
                          </button>
                        )}
                        {/* Reject */}
                        {r.status === 'active' && (
                          <button onClick={() => handleReject(r.id)} style={{ ...btnDanger, padding: '5px 8px' }} title="Reject">
                            <ThumbsDown size={11} />
                          </button>
                        )}
                        {/* Promote */}
                        {r.status !== 'promoted' && (
                          <button onClick={() => handlePromote(r.id)} style={{ ...btnSec, padding: '5px 10px', color: C.gold, borderColor: 'rgba(233,186,76,0.3)' }} title="Promote to Knowledge Base">
                            <Star size={11} />
                          </button>
                        )}
                        {/* Edit */}
                        <button onClick={() => { setEditId(r.id); setEditRow({ description_pattern: r.description_pattern, hs_code: r.hs_code, confidence: r.confidence, notes: r.notes }) }} style={{ ...btnSec, padding: '5px 10px' }} title="Edit">
                          <Edit2 size={11} />
                        </button>
                        {/* Deactivate */}
                        {r.status === 'active' && (
                          <button onClick={() => handleDeactivate(r.id)} style={{ ...btnDanger, padding: '5px 10px' }} title="Deactivate">
                            <Trash2 size={11} />
                          </button>
                        )}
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
        <Modal title="Add Learned Rule" onClose={() => setShowAdd(false)}>
          <form onSubmit={handleAdd}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Description Pattern</div>
                <input value={form.description_pattern} onChange={e => setForm(p => ({ ...p, description_pattern: e.target.value }))} placeholder="e.g. chocolate* OR exact phrase" style={inp} required />
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>HS Code</div>
                <input value={form.hs_code} onChange={e => setForm(p => ({ ...p, hs_code: e.target.value }))} placeholder="18069010" style={inp} required />
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Confidence (%)</div>
                <input type="number" min="0" max="100" value={form.confidence} onChange={e => setForm(p => ({ ...p, confidence: e.target.value }))} placeholder="95" style={inp} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Notes</div>
                <textarea value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="Source, rationale…" rows={3} style={{ ...inp, resize: 'vertical' }} />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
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
