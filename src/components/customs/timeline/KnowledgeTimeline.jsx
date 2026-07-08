import { useState, useEffect, useCallback, useRef } from 'react'
import { Activity, Plus, Edit2, CheckCircle, XCircle, Star, ThumbsUp, ThumbsDown, Upload, RefreshCw, Search, X, ChevronDown } from 'lucide-react'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd',
}
const card    = { background: 'rgba(10,18,32,0.85)', border: '1px solid rgba(30,58,95,0.55)', borderRadius: 14, padding: 20 }
const inp     = { background: 'rgba(6,9,15,0.7)', border: '1px solid rgba(30,58,95,0.55)', borderRadius: 9, padding: '9px 13px', fontSize: 13, color: '#eef2f7', outline: 'none', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' }
const btnGold = { background: 'linear-gradient(135deg,#e9ba4c,#c8921a)', border: 'none', borderRadius: 9, padding: '8px 18px', fontSize: 12, fontWeight: 700, color: '#06090f', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }
const btnSec  = { background: 'rgba(10,18,32,0.85)', border: '1px solid rgba(30,58,95,0.55)', borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: '#8fa3bd', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }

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

function timeAgo(dateStr) {
  const secs = Math.floor((Date.now() - new Date(dateStr)) / 1000)
  if (secs < 60) return 'just now'
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`
  if (secs < 604800) return `${Math.floor(secs / 86400)}d ago`
  return new Date(dateStr).toLocaleDateString()
}

const CATEGORY_COLOR = {
  tariff:    '#e9ba4c',
  si:        '#60a5fa',
  learning:  '#4ade80',
  knowledge: '#a78bfa',
  cbca:      '#fb923c',
  licence:   '#f472b6',
}

const EVENT_ICON = {
  created:     Plus,
  updated:     Edit2,
  published:   CheckCircle,
  deactivated: XCircle,
  promoted:    Star,
  approved:    ThumbsUp,
  rejected:    ThumbsDown,
  uploaded:    Upload,
  restored:    RefreshCw,
}

const PERIODS = ['Today', 'Week', 'Month', 'Year']
const CATEGORIES = ['All', 'tariff', 'si', 'learning', 'knowledge', 'cbca', 'licence']

export default function KnowledgeTimeline() {
  const [events,   setEvents]   = useState([])
  const [loading,  setLoading]  = useState(false)
  const [period,   setPeriod]   = useState('Week')
  const [category, setCategory] = useState('All')
  const [actor,    setActor]    = useState('')
  const [toast,    setToast]    = useState(null)
  const timerRef = useRef(null)

  function showToast(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 3000)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      params.set('period', period.toLowerCase())
      if (category !== 'All') params.set('category', category)
      if (actor.trim()) params.set('actor', actor.trim())
      const res = await apiFetch(`/api/customs/intelligence/timeline?${params}`)
      setEvents(res.data || [])
    } catch (e) { showToast(e.message, true) }
    setLoading(false)
  }, [period, category, actor])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    timerRef.current = setInterval(load, 60000)
    return () => clearInterval(timerRef.current)
  }, [load])

  function exportCSV() {
    if (!events.length) return
    const headers = ['id', 'event_type', 'category', 'entity_id', 'title', 'detail', 'actor', 'created_at']
    const rows = events.map(e => headers.map(h => JSON.stringify(e[h] ?? '')).join(','))
    const csv = [headers.join(','), ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `lunarae-timeline-${Date.now()}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div style={{ color: C.text, fontFamily: "'DM Sans', -apple-system, sans-serif" }}>
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 999, background: toast.err ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.12)', border: `1px solid ${toast.err ? C.red : C.green}`, borderRadius: 10, padding: '10px 18px', fontSize: 13, color: toast.err ? C.red : C.green }}>
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
        <Activity size={18} color={C.gold} />
        <span style={{ fontSize: 16, fontWeight: 700 }}>Knowledge Timeline</span>
        <div style={{ flex: 1 }} />
        <button onClick={exportCSV} style={btnSec}><Upload size={12} />Export CSV</button>
        <button onClick={load} style={btnSec}><RefreshCw size={12} />Refresh</button>
      </div>

      {/* Filter bar */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        {/* Period buttons */}
        <div style={{ display: 'flex', background: 'rgba(6,9,15,0.7)', border: '1px solid rgba(30,58,95,0.55)', borderRadius: 9, overflow: 'hidden' }}>
          {PERIODS.map((p, i) => (
            <button key={p} onClick={() => setPeriod(p)} style={{
              background: period === p ? 'rgba(233,186,76,0.15)' : 'transparent',
              border: 'none',
              borderRight: i < PERIODS.length - 1 ? '1px solid rgba(30,58,95,0.4)' : 'none',
              padding: '7px 14px',
              fontSize: 12,
              fontWeight: period === p ? 700 : 500,
              color: period === p ? C.gold : C.sub,
              cursor: 'pointer',
              fontFamily: 'inherit',
              transition: 'all 0.12s',
            }}>{p}</button>
          ))}
        </div>

        {/* Category dropdown */}
        <div style={{ position: 'relative' }}>
          <select value={category} onChange={e => setCategory(e.target.value)} style={{ ...inp, width: 150, paddingRight: 28, appearance: 'none', cursor: 'pointer' }}>
            {CATEGORIES.map(c => <option key={c} value={c}>{c === 'All' ? 'All Categories' : c.charAt(0).toUpperCase() + c.slice(1)}</option>)}
          </select>
          <ChevronDown size={12} color={C.muted} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
        </div>

        {/* Actor search */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(6,9,15,0.7)', border: '1px solid rgba(30,58,95,0.55)', borderRadius: 9, padding: '0 12px', height: 38, minWidth: 200 }}>
          <Search size={12} color={C.muted} />
          <input
            value={actor}
            onChange={e => setActor(e.target.value)}
            placeholder="Search actor…"
            style={{ flex: 1, background: 'none', border: 'none', outline: 'none', fontSize: 13, color: C.text, fontFamily: 'inherit' }}
          />
          {actor && (
            <button onClick={() => setActor('')} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: C.muted, display: 'flex' }}>
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Timeline */}
      {loading ? (
        <div style={{ ...card, textAlign: 'center', color: C.sub, padding: 40 }}>Loading timeline…</div>
      ) : events.length === 0 ? (
        <div style={{ ...card, textAlign: 'center', padding: 56 }}>
          <Activity size={36} color={C.muted} style={{ marginBottom: 16, opacity: 0.5 }} />
          <div style={{ fontSize: 14, color: C.sub, maxWidth: 380, margin: '0 auto' }}>
            No events yet — start managing customs intelligence to see activity here.
          </div>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          {/* Vertical connector line */}
          <div style={{ position: 'absolute', left: 19, top: 14, bottom: 14, width: 2, background: 'rgba(30,58,95,0.4)', borderRadius: 2 }} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingLeft: 52 }}>
            {events.map((ev, i) => {
              const catColor = CATEGORY_COLOR[ev.category] || C.muted
              const IconComp = EVENT_ICON[ev.event_type] || Activity
              return (
                <div
                  key={ev.id || i}
                  style={{
                    position: 'relative',
                    background: 'rgba(10,18,32,0.85)',
                    border: `1px solid rgba(30,58,95,0.55)`,
                    borderLeft: `3px solid ${catColor}`,
                    borderRadius: 12,
                    padding: '14px 18px',
                    transition: 'transform 0.15s, box-shadow 0.15s',
                    cursor: 'default',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.transform = 'translateY(-1px)'
                    e.currentTarget.style.boxShadow = '0 4px 20px rgba(0,0,0,0.3)'
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.transform = 'translateY(0)'
                    e.currentTarget.style.boxShadow = 'none'
                  }}
                >
                  {/* Dot on the timeline line */}
                  <div style={{
                    position: 'absolute', left: -43, top: '50%', transform: 'translateY(-50%)',
                    width: 28, height: 28, borderRadius: '50%',
                    background: `${catColor}18`,
                    border: `2px solid ${catColor}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <IconComp size={13} color={catColor} />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{ev.title || ev.event_type}</span>
                        <span style={{
                          fontSize: 10, fontWeight: 600, padding: '1px 7px', borderRadius: 4,
                          background: `${catColor}18`, color: catColor, textTransform: 'uppercase', letterSpacing: '0.06em',
                        }}>{ev.category}</span>
                        <span style={{
                          fontSize: 10, fontWeight: 500, padding: '1px 7px', borderRadius: 4,
                          background: 'rgba(30,58,95,0.4)', color: C.sub,
                        }}>{ev.event_type}</span>
                      </div>
                      {ev.detail && (
                        <div style={{ fontSize: 12, color: C.sub }}>{ev.detail}</div>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                      <span style={{ fontSize: 11, color: C.muted }}>{timeAgo(ev.created_at)}</span>
                      {ev.actor && (
                        <span style={{
                          fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 20,
                          background: 'rgba(96,165,250,0.1)', color: C.blue, border: '1px solid rgba(96,165,250,0.2)',
                        }}>{ev.actor}</span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
