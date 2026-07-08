import { useState, useEffect, useCallback } from 'react'
import { BarChart2, RefreshCw, Users, TrendingUp } from 'lucide-react'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd',
}
const card = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }
const btnSec = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: C.sub, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }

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

function KpiCard({ label, value, color, sub }) {
  return (
    <div style={{ ...card, flex: '1 1 140px', minWidth: 130 }}>
      <div style={{ fontSize: 11, color: C.sub, marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 800, color: color || C.gold }}>{value ?? '—'}</div>
      {sub && <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>{sub}</div>}
    </div>
  )
}

function MiniBar({ label, count, max, color }) {
  const pct = max > 0 ? Math.round((count / max) * 100) : 0
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: C.sub, marginBottom: 4 }}>
        <span><code style={{ color: C.gold, fontSize: 11 }}>{label}</code></span>
        <span style={{ color: C.text, fontWeight: 600 }}>{count}</span>
      </div>
      <div style={{ height: 5, background: 'rgba(30,45,71,0.9)', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${pct}%`, background: color || 'linear-gradient(90deg,#e9ba4c,#c8921a)', borderRadius: 3, transition: 'width 0.5s ease' }} />
      </div>
    </div>
  )
}

function GrowthChart({ data, period }) {
  if (!data || data.length === 0) return <div style={{ color: C.muted, fontSize: 13, padding: 20, textAlign: 'center' }}>No data for this period</div>
  const max = Math.max(...data.map(d => d.count || 0), 1)
  const barW = Math.max(8, Math.floor(540 / data.length) - 3)

  return (
    <div style={{ overflowX: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, minHeight: 100, padding: '10px 0 0' }}>
        {data.map((d, i) => {
          const h = Math.round(((d.count || 0) / max) * 80)
          return (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }} title={`${d.label}: ${d.count}`}>
              <div style={{ width: barW, height: h || 2, background: 'linear-gradient(180deg,#e9ba4c,#c8921a)', borderRadius: '3px 3px 0 0', minHeight: 2 }} />
              {data.length <= 30 && <div style={{ fontSize: 9, color: C.muted, transform: 'rotate(-45deg)', transformOrigin: 'top left', whiteSpace: 'nowrap', marginTop: 2 }}>{d.label}</div>}
            </div>
          )
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: C.muted, marginTop: 28 }}>
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  )
}

function ConfidenceDistribution({ data }) {
  if (!data) return null
  const tiers = [
    { label: '< 55%', key: 'tier_none', color: C.red },
    { label: '55%', key: 'tier_55', color: '#fb923c' },
    { label: '65%', key: 'tier_65', color: C.gold },
    { label: '72%', key: 'tier_72', color: '#facc15' },
    { label: '80%', key: 'tier_80', color: '#a3e635' },
    { label: '90%', key: 'tier_90', color: C.green },
    { label: '99%', key: 'tier_99', color: '#34d399' },
  ]
  const maxVal = Math.max(...tiers.map(t => Number(data[t.key] || 0)), 1)
  return (
    <div>
      {tiers.map(t => {
        const v = Number(data[t.key] || 0)
        return (
          <div key={t.key} style={{ marginBottom: 9 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
              <span style={{ color: C.sub }}>{t.label}</span>
              <span style={{ color: C.text, fontWeight: 600 }}>{v}</span>
            </div>
            <div style={{ height: 6, background: 'rgba(30,45,71,0.9)', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${Math.round((v / maxVal) * 100)}%`, background: t.color, borderRadius: 3, transition: 'width 0.5s ease' }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function MonthlyChart({ data }) {
  if (!data || data.length === 0) return <div style={{ color: C.muted, fontSize: 13, padding: 16, textAlign: 'center' }}>No data yet</div>
  const max = Math.max(...data.map(d => d.corrections || 0), 1)
  const barW = Math.max(10, Math.floor(480 / data.length) - 4)
  return (
    <div style={{ overflowX: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, minHeight: 90, padding: '8px 0 0' }}>
        {data.map((d, i) => {
          const h = Math.round(((d.corrections || 0) / max) * 72)
          return (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }} title={`${d.month}: ${d.corrections}`}>
              <div style={{ fontSize: 9, color: C.text, fontWeight: 600 }}>{d.corrections || 0}</div>
              <div style={{ width: barW, height: h || 2, background: 'linear-gradient(180deg,#60a5fa,#3b82f6)', borderRadius: '3px 3px 0 0', minHeight: 2 }} />
              <div style={{ fontSize: 9, color: C.muted, transform: 'rotate(-35deg)', transformOrigin: 'top left', whiteSpace: 'nowrap', marginTop: 2 }}>{d.month?.slice(5)}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function TrainingAudit() {
  const [summary,      setSummary]      = useState(null)
  const [growth,       setGrowth]       = useState([])
  const [corrections,  setCorrections]  = useState([])
  const [period,       setPeriod]       = useState('30d')
  const [loading,      setLoading]      = useState(false)
  const [toast,        setToast]        = useState(null)
  const [confDist,     setConfDist]     = useState(null)
  const [byMonth,      setByMonth]      = useState([])
  const [reviewers,    setReviewers]    = useState([])

  function showToast(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 3000)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [s, g, c, cd, bm, rv] = await Promise.allSettled([
        apiFetch('/api/customs/intelligence/audit/summary'),
        apiFetch(`/api/customs/intelligence/audit/growth?period=${period}`),
        apiFetch('/api/customs/intelligence/audit/top-corrections'),
        apiFetch('/api/customs/intelligence/audit/confidence-distribution'),
        apiFetch('/api/customs/intelligence/audit/corrections-by-month'),
        apiFetch('/api/customs/intelligence/audit/active-reviewers'),
      ])
      if (s.status === 'fulfilled') setSummary(s.value.data || {})
      if (g.status === 'fulfilled') setGrowth(g.value.data || [])
      if (c.status === 'fulfilled') setCorrections(c.value.data || [])
      if (cd.status === 'fulfilled') setConfDist(cd.value.data || null)
      if (bm.status === 'fulfilled') setByMonth(bm.value.data || [])
      if (rv.status === 'fulfilled') setReviewers(rv.value.data || [])
    } catch (e) { showToast(e.message, true) }
    setLoading(false)
  }, [period])

  useEffect(() => { load() }, [load])

  const accColor = pct => pct >= 90 ? C.green : pct >= 70 ? C.gold : C.red

  return (
    <div style={{ color: C.text, fontFamily: "'DM Sans', sans-serif" }}>
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 999, background: toast.err ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.12)', border: `1px solid ${toast.err ? C.red : C.green}`, borderRadius: 10, padding: '10px 18px', fontSize: 13, color: toast.err ? C.red : C.green }}>{toast.msg}</div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
        <BarChart2 size={18} color={C.gold} />
        <span style={{ fontSize: 16, fontWeight: 700 }}>AI Training Audit</span>
        <div style={{ flex: 1 }} />
        <button onClick={load} style={btnSec}><RefreshCw size={12} />{loading ? 'Loading…' : 'Refresh'}</button>
      </div>

      {/* KPI row */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 24 }}>
        <KpiCard label="Total Reviews"    value={summary?.total_reviews}  color={C.blue} />
        <KpiCard label="Approved"         value={summary?.approved}       color={C.green} />
        <KpiCard label="Rejected"         value={summary?.rejected}       color={C.red} />
        <KpiCard label="Accuracy"         value={summary?.accuracy_pct != null ? `${summary.accuracy_pct}%` : '—'} color={summary ? accColor(summary.accuracy_pct) : C.muted} sub="approved / total" />
        <KpiCard label="Pending Reviews"  value={summary?.pending_reviews} color={C.gold} />
      </div>

      {/* Growth chart */}
      <div style={{ ...card, marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>Review Volume</div>
          <div style={{ display: 'flex', gap: 6 }}>
            {[['30d', '30 Days'], ['90d', '90 Days'], ['12m', '12 Months']].map(([k, l]) => (
              <button key={k} onClick={() => setPeriod(k)} style={{
                background: period === k ? 'rgba(233,186,76,0.12)' : 'transparent',
                border: `1px solid ${period === k ? 'rgba(233,186,76,0.3)' : C.border}`,
                borderRadius: 7, padding: '5px 12px', fontSize: 11, fontWeight: period === k ? 700 : 400,
                color: period === k ? C.gold : C.sub, cursor: 'pointer', fontFamily: 'inherit',
              }}>{l}</button>
            ))}
          </div>
        </div>
        <GrowthChart data={growth} period={period} />
      </div>

      {/* Bottom row: Top corrections + Confidence Distribution */}
      <div style={{ display: 'flex', gap: 16, marginBottom: 20, flexWrap: 'wrap' }}>
        <div style={{ ...card, flex: '1 1 260px' }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 14 }}>Top Corrected HS Codes</div>
          {corrections.length === 0 && <div style={{ color: C.muted, fontSize: 13 }}>No corrections data yet</div>}
          {corrections.length > 0 && (() => {
            const maxC = Math.max(...corrections.map(c => c.correction_count || 0), 1)
            return corrections.map((c, i) => (
              <MiniBar key={i} label={c.hs_code || '—'} count={c.correction_count || 0} max={maxC} color={i < 3 ? 'linear-gradient(90deg,#f87171,#ef4444)' : 'linear-gradient(90deg,#e9ba4c,#c8921a)'} />
            ))
          })()}
        </div>

        <div style={{ ...card, flex: '1 1 260px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 14 }}>
            <TrendingUp size={14} color={C.gold} />
            <div style={{ fontSize: 13, fontWeight: 700 }}>Confidence Distribution</div>
          </div>
          <ConfidenceDistribution data={confDist} />
          {!confDist && <div style={{ color: C.muted, fontSize: 13 }}>No confidence data yet</div>}
        </div>
      </div>

      {/* Corrections by month */}
      <div style={{ ...card, marginBottom: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 14 }}>Corrections by Month (12 months)</div>
        <MonthlyChart data={byMonth} />
      </div>

      {/* Active reviewers */}
      <div style={{ ...card }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 14 }}>
          <Users size={14} color={C.blue} />
          <div style={{ fontSize: 13, fontWeight: 700 }}>Active Reviewers (last 30 days)</div>
        </div>
        {reviewers.length === 0 && <div style={{ color: C.muted, fontSize: 13 }}>No reviewer data yet</div>}
        {reviewers.length > 0 && (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                {['Reviewer', 'Reviews', 'Approved', 'Approval Rate', 'Avg Time'].map(h => (
                  <th key={h} style={{ textAlign: 'left', padding: '6px 10px', color: C.sub, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reviewers.map((r, i) => {
                const rate = r.review_count > 0 ? Math.round((r.approved / r.review_count) * 100) : 0
                return (
                  <tr key={i} style={{ borderBottom: `1px solid rgba(30,58,95,0.2)` }}>
                    <td style={{ padding: '8px 10px', color: C.text, fontWeight: 500 }}>{r.reviewer}</td>
                    <td style={{ padding: '8px 10px', color: C.blue }}>{r.review_count}</td>
                    <td style={{ padding: '8px 10px', color: C.green }}>{r.approved}</td>
                    <td style={{ padding: '8px 10px', color: rate >= 80 ? C.green : rate >= 60 ? C.gold : C.red }}>{rate}%</td>
                    <td style={{ padding: '8px 10px', color: C.sub }}>{r.avg_minutes ? `${r.avg_minutes}m` : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
