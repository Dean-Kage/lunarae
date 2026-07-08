import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { TrendingUp, Package, Tag, AlertTriangle, CheckCircle, XCircle,
         BarChart2, RefreshCw, ArrowLeft } from 'lucide-react'

// ── Design tokens (match Lunarae dark theme) ──────────────────────────────────
const C = {
  bg:     '#06090f',
  surface:'rgba(10,18,32,0.85)',
  border: 'rgba(30,58,95,0.55)',
  gold:   '#e9ba4c',
  blue:   '#60a5fa',
  green:  '#4ade80',
  red:    '#f87171',
  yellow: '#fbbf24',
  purple: '#a78bfa',
  teal:   '#2dd4bf',
  muted:  '#45607a',
  text:   '#eef2f7',
  sub:    '#8fa3bd',
}

// Categorical palette (fixed order, validated for CVD separation)
// ΔE checks: blue/gold, blue/green, gold/green — all > 12 in protanopia/deuteranopia
const CAT = [C.blue, C.gold, C.green, C.purple, C.teal, '#fb923c', '#e879f9']

// Status palette for readiness bands
const STATUS = { READY: C.green, REVIEW: C.yellow, HIGH_RISK: C.red }

// ── Primitive chart pieces ────────────────────────────────────────────────────

/** Single stat tile */
function StatTile({ label, value, sub, color, icon: Icon }) {
  return (
    <div style={{
      background: C.surface,
      border: `1px solid ${color || C.border}30`,
      borderRadius: 12,
      padding: '16px 20px',
      flex: 1,
      minWidth: 140,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        {Icon && <Icon size={14} style={{ color: color || C.gold }} />}
        <span style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: 0.8 }}>
          {label}
        </span>
      </div>
      <div style={{ fontSize: 28, fontWeight: 800, color: color || C.text, lineHeight: 1 }}>
        {value ?? '—'}
      </div>
      {sub && <div style={{ fontSize: 11, color: C.sub, marginTop: 4 }}>{sub}</div>}
    </div>
  )
}

/** Horizontal bar with tooltip on hover */
function HBar({ label, value, max, color, rank, tooltip }) {
  const [hover, setHover]   = useState(false)
  const pct = max > 0 ? Math.max(2, (value / max) * 100) : 0

  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{ marginBottom: 8, position: 'relative', cursor: 'default' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
        {rank != null && (
          <span style={{ fontSize: 10, color: C.muted, width: 16, textAlign: 'right', flexShrink: 0 }}>
            {rank}
          </span>
        )}
        <span style={{
          fontSize: 12, color: C.text,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          flex: 1,
        }}>
          {label}
        </span>
        <span style={{ fontSize: 12, fontWeight: 600, color, flexShrink: 0 }}>{value}</span>
      </div>
      <div style={{
        height: 6, background: 'rgba(255,255,255,0.06)', borderRadius: 3,
        marginLeft: rank != null ? 24 : 0,
      }}>
        <div style={{
          height: '100%', width: `${pct}%`, background: color,
          borderRadius: 3,
          transition: 'width 0.5s cubic-bezier(.4,0,.2,1)',
          boxShadow: hover ? `0 0 8px ${color}80` : 'none',
        }} />
      </div>

      {/* Tooltip */}
      {hover && tooltip && (
        <div style={{
          position: 'absolute', right: 0, top: -28, zIndex: 10,
          background: '#1a2540', border: `1px solid ${C.border}`,
          borderRadius: 6, padding: '4px 8px',
          fontSize: 11, color: C.text, whiteSpace: 'nowrap',
          pointerEvents: 'none',
        }}>
          {tooltip}
        </div>
      )}
    </div>
  )
}

/** Sparkline SVG for daily volume */
function Sparkline({ data, color, height = 40, width = 200 }) {
  if (!data?.length) return <div style={{ height, width, background: 'rgba(255,255,255,0.03)', borderRadius: 4 }} />

  const vals = data.map(d => d.uploads || 0)
  const max  = Math.max(...vals, 1)
  const pts  = vals.map((v, i) => {
    const x = (i / Math.max(vals.length - 1, 1)) * (width - 4) + 2
    const y = height - 4 - ((v / max) * (height - 8))
    return `${x},${y}`
  })

  const area = `M${pts[0]} ${pts.slice(1).map(p => `L${p}`).join(' ')} L${width - 2},${height - 4} L2,${height - 4} Z`
  const line = `M${pts[0]} ${pts.slice(1).map(p => `L${p}`).join(' ')}`

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ overflow: 'visible' }}>
      <path d={area} fill={`${color}18`} />
      <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {/* Last point marker */}
      {pts.length > 0 && (() => {
        const [lx, ly] = pts[pts.length - 1].split(',').map(Number)
        return <circle cx={lx} cy={ly} r={3} fill={color} stroke={C.bg} strokeWidth={2} />
      })()}
    </svg>
  )
}

/** Donut chart for readiness distribution */
function ReadinessDonut({ ready, review, highRisk }) {
  const total = (ready || 0) + (review || 0) + (highRisk || 0)
  if (!total) return <div style={{ fontSize: 11, color: C.muted }}>No data</div>

  const segments = [
    { label: 'Ready',     value: ready    || 0, color: C.green  },
    { label: 'Review',    value: review   || 0, color: C.yellow },
    { label: 'High Risk', value: highRisk || 0, color: C.red    },
  ].filter(s => s.value > 0)

  const size = 80, r = 30, cx = 40, cy = 40
  const circ = 2 * Math.PI * r
  let offset = 0

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)', flexShrink: 0 }}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={10} />
        {segments.map((s, i) => {
          const dashLen = (s.value / total) * circ
          const el = (
            <circle
              key={i} cx={cx} cy={cy} r={r}
              fill="none" stroke={s.color} strokeWidth={10}
              strokeDasharray={`${dashLen} ${circ - dashLen}`}
              strokeDashoffset={-offset}
            />
          )
          offset += dashLen
          return el
        })}
      </svg>
      <div>
        {segments.map(s => (
          <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
            <span style={{ fontSize: 11, color: C.sub }}>{s.label}</span>
            <span style={{ fontSize: 11, fontWeight: 600, color: s.color, marginLeft: 'auto' }}>
              {s.value}
            </span>
          </div>
        ))}
        <div style={{ fontSize: 10, color: C.muted, marginTop: 4 }}>Total: {total}</div>
      </div>
    </div>
  )
}

// ── Chart panel wrapper ───────────────────────────────────────────────────────
function ChartPanel({ title, icon: Icon, color, children, style }) {
  return (
    <div style={{
      background: C.surface,
      border: `1px solid ${C.border}`,
      borderRadius: 12,
      padding: '16px 18px',
      ...style,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14 }}>
        {Icon && <Icon size={14} style={{ color: color || C.gold }} />}
        <span style={{ fontSize: 12, fontWeight: 700, color: color || C.gold, textTransform: 'uppercase', letterSpacing: 0.8 }}>
          {title}
        </span>
      </div>
      {children}
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function InvoiceAnalytics({ onNavigate }) {
  const { token } = useAuth()
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(false)
  const [days,    setDays]    = useState(30)
  const [error,   setError]   = useState(null)

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError(null)
    try {
      const r = await fetch(`/api/invoice/analytics?days=${days}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`)
      const json = await r.json()
      setData(json)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [token, days])

  useEffect(() => { load() }, [load])

  const us     = data?.uploadStats || {}
  const topSup = data?.topSuppliers || []
  const topHS  = data?.topHsCodes   || []
  const topPrd = data?.topProducts  || []
  const vol    = data?.dailyVolume  || []
  const corr   = data?.correctionStats || {}
  const docT   = data?.documentTypes || []
  const mstCor = data?.mostCorrectedSuppliers || []

  const maxSup  = Math.max(...topSup.map(s => s.uploads), 1)
  const maxHS   = Math.max(...topHS.map(h => h.count), 1)
  const maxPrd  = Math.max(...topPrd.map(p => p.count), 1)
  const maxCorr = Math.max(...mstCor.map(s => s.corrections), 1)

  return (
    <div style={{
      minHeight: '100vh',
      background: C.bg,
      fontFamily: "'DM Sans', 'Inter', sans-serif",
      color: C.text,
      padding: '20px 24px',
    }}>
      {/* Top bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        {onNavigate && (
          <button
            onClick={() => onNavigate('admin')}
            style={{
              background: 'transparent', border: `1px solid ${C.border}`,
              borderRadius: 7, padding: '6px 10px', cursor: 'pointer',
              color: C.muted, display: 'flex', alignItems: 'center', gap: 5,
            }}
          >
            <ArrowLeft size={13} /> Back
          </button>
        )}
        <BarChart2 size={20} style={{ color: C.gold }} />
        <div>
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.text }}>
            Invoice Intelligence Analytics
          </h1>
          <div style={{ fontSize: 11, color: C.muted }}>
            Lunarae AI — Document processing metrics
          </div>
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          {/* Days filter */}
          {[7, 30, 90].map(d => (
            <button
              key={d}
              onClick={() => setDays(d)}
              style={{
                background: days === d ? `${C.gold}18` : 'transparent',
                border: `1px solid ${days === d ? C.gold : C.border}`,
                borderRadius: 6, padding: '4px 10px', cursor: 'pointer',
                fontSize: 11, color: days === d ? C.gold : C.muted,
              }}
            >
              {d}d
            </button>
          ))}

          <button
            onClick={load}
            disabled={loading}
            style={{
              background: 'rgba(233,186,76,0.1)', border: `1px solid ${C.gold}40`,
              borderRadius: 6, padding: '5px 10px', cursor: 'pointer',
              color: C.gold, display: 'flex', alignItems: 'center', gap: 5,
            }}
          >
            <RefreshCw size={12} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div style={{
          background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.3)',
          borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 12, color: C.red,
        }}>
          Failed to load analytics: {error}
        </div>
      )}

      {/* ── KPI tiles ── */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        <StatTile
          label="Total Uploads"
          value={us.totalUploads ?? '—'}
          sub={`Last ${days} days`}
          color={C.blue}
          icon={TrendingUp}
        />
        <StatTile
          label="Avg Readiness"
          value={us.avgReadiness != null ? `${us.avgReadiness}` : '—'}
          sub="out of 100"
          color={us.avgReadiness >= 80 ? C.green : us.avgReadiness >= 60 ? C.yellow : C.red}
          icon={CheckCircle}
        />
        <StatTile
          label="Completed"
          value={us.completed ?? '—'}
          sub="exported to ASYCUDA"
          color={C.green}
          icon={CheckCircle}
        />
        <StatTile
          label="Corrections"
          value={corr.totalCorrections ?? '—'}
          sub={`${corr.correctedFiles ?? 0} files`}
          color={C.yellow}
          icon={AlertTriangle}
        />
        <StatTile
          label="Known Suppliers"
          value={data?.avgParseConfidence?.suppliers ?? '—'}
          sub={`avg ${data?.avgParseConfidence?.avg ?? 0}% confidence`}
          color={C.purple}
          icon={Package}
        />
      </div>

      {/* ── Row 1: Volume sparkline + Readiness donut ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 280px', gap: 14, marginBottom: 14 }}>
        <ChartPanel title="Daily Upload Volume" icon={TrendingUp} color={C.blue}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
            <div style={{ flex: 1 }}>
              <Sparkline data={vol} color={C.blue} height={60} width={400} />
            </div>
            <div style={{ fontSize: 10, color: C.muted, textAlign: 'right' }}>
              <div style={{ fontSize: 20, fontWeight: 800, color: C.blue }}>
                {vol.length ? vol[vol.length - 1]?.uploads ?? 0 : 0}
              </div>
              today
            </div>
          </div>
          {vol.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: C.muted, marginTop: 4 }}>
              <span>{vol[0]?.day}</span>
              <span>{vol[vol.length - 1]?.day}</span>
            </div>
          )}
          {!vol.length && !loading && (
            <div style={{ fontSize: 11, color: C.muted, textAlign: 'center', padding: '16px 0' }}>
              No upload data for this period
            </div>
          )}
        </ChartPanel>

        <ChartPanel title="Readiness Distribution" icon={CheckCircle} color={C.green}>
          <ReadinessDonut
            ready={us.ready}
            review={us.review}
            highRisk={us.highRisk}
          />
        </ChartPanel>
      </div>

      {/* ── Row 2: Top Suppliers + Top HS Codes ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
        <ChartPanel title="Top Suppliers" icon={Package} color={CAT[0]}>
          {topSup.length ? topSup.map((s, i) => (
            <HBar
              key={s.supplier}
              rank={i + 1}
              label={s.supplier}
              value={s.uploads}
              max={maxSup}
              color={CAT[0]}
              tooltip={`${s.uploads} uploads · ${s.confidence}% confidence`}
            />
          )) : (
            <div style={{ fontSize: 11, color: C.muted }}>No supplier data yet</div>
          )}
        </ChartPanel>

        <ChartPanel title="Top HS Codes" icon={Tag} color={CAT[1]}>
          {topHS.length ? topHS.map((h, i) => (
            <HBar
              key={h.hs}
              rank={i + 1}
              label={h.hs}
              value={h.count}
              max={maxHS}
              color={CAT[1]}
              tooltip={`Used ${h.count}× across all suppliers`}
            />
          )) : (
            <div style={{ fontSize: 11, color: C.muted }}>No HS code data yet</div>
          )}
        </ChartPanel>
      </div>

      {/* ── Row 3: Top Products + Most Corrected Suppliers ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
        <ChartPanel title="Top Products" icon={Package} color={CAT[2]}>
          {topPrd.length ? topPrd.map((p, i) => (
            <HBar
              key={p.product}
              rank={i + 1}
              label={p.product}
              value={p.count}
              max={maxPrd}
              color={CAT[2]}
              tooltip={`Appears ${p.count}× across all invoices`}
            />
          )) : (
            <div style={{ fontSize: 11, color: C.muted }}>No product data yet</div>
          )}
        </ChartPanel>

        <ChartPanel title="Most Corrected Suppliers" icon={AlertTriangle} color={C.red}>
          {mstCor.length ? mstCor.map((s, i) => (
            <HBar
              key={s.supplier}
              rank={i + 1}
              label={s.supplier}
              value={s.corrections}
              max={maxCorr}
              color={C.red}
              tooltip={`${s.corrections} manual corrections recorded`}
            />
          )) : (
            <div style={{ fontSize: 11, color: C.muted }}>No correction data yet</div>
          )}
        </ChartPanel>
      </div>

      {/* ── Row 4: Document Types + Extraction Methods ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
        <ChartPanel title="Document Types" icon={Tag} color={CAT[3]}>
          {docT.length ? (() => {
            const total = docT.reduce((s, d) => s + d.count, 0)
            return docT.map((d, i) => (
              <HBar
                key={d.type}
                label={d.type.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
                value={d.count}
                max={total}
                color={CAT[i % CAT.length]}
                tooltip={`${d.count} documents · ${Math.round(d.count / total * 100)}%`}
              />
            ))
          })() : (
            <div style={{ fontSize: 11, color: C.muted }}>No document type data yet</div>
          )}
        </ChartPanel>

        <ChartPanel title="Extraction Methods" icon={BarChart2} color={CAT[4]}>
          {data?.extractionMethods?.length ? (() => {
            const total = data.extractionMethods.reduce((s, m) => s + m.count, 0)
            return data.extractionMethods.map((m, i) => (
              <HBar
                key={m.method}
                label={m.method}
                value={m.count}
                max={total}
                color={CAT[i % CAT.length]}
                tooltip={`${m.count} files · ${Math.round(m.count / total * 100)}%`}
              />
            ))
          })() : (
            <div style={{ fontSize: 11, color: C.muted }}>No extraction method data yet</div>
          )}
        </ChartPanel>
      </div>

      {/* Accessibility: table view toggle */}
      <details style={{ marginTop: 16 }}>
        <summary style={{ fontSize: 11, color: C.muted, cursor: 'pointer', userSelect: 'none' }}>
          View raw data table
        </summary>
        <pre style={{
          marginTop: 8, padding: '12px 14px',
          background: 'rgba(0,0,0,0.4)', borderRadius: 8,
          fontSize: 10, color: C.sub, overflow: 'auto',
          maxHeight: 300,
        }}>
          {JSON.stringify(data, null, 2)}
        </pre>
      </details>

      {/* Spin animation */}
      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}
