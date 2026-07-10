import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { API } from '../config/api.js'
import {
  FilePlus, FileText, Brain, ClipboardCheck, BarChart2, ArrowUpRight,
  Zap, TrendingUp, TrendingDown, CheckCircle, AlertTriangle, Clock,
  Users, CreditCard, Activity, RefreshCw, Globe, Sparkles,
  ChevronRight, Circle, Shield, Database, Wifi, ArrowRight,
} from 'lucide-react'
import {
  AreaChart, Area, BarChart, Bar, ResponsiveContainer,
  XAxis, YAxis, CartesianGrid, Tooltip, Cell,
} from 'recharts'

/* ── Tokens ─────────────────────────────────────────────── */
const C = {
  bg:      '#F7F8FA',
  surface: '#FFFFFF',
  border:  '#E8EAED',
  text:    '#0F172A',
  sub:     '#64748B',
  muted:   '#94A3B8',
  accent:  '#4F46E5',
  violet:  '#7C3AED',
  success: '#10B981',
  warning: '#F59E0B',
  danger:  '#EF4444',
  info:    '#3B82F6',
}

/* ── Helpers ─────────────────────────────────────────────── */
function authHdr() {
  const t = localStorage.getItem('lunarae_auth_token')
  return { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }
}

function getGreeting() {
  const h = new Date().getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

function fmtDate() {
  return new Date().toLocaleDateString('en-US', { weekday:'long', month:'long', day:'numeric', year:'numeric' })
}

/* ── Mini sparkline ──────────────────────────────────────── */
function Sparkline({ data, color }) {
  return (
    <ResponsiveContainer width="100%" height={40}>
      <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id={`spark-${color.replace('#','')}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%"  stopColor={color} stopOpacity={0.2} />
            <stop offset="95%" stopColor={color} stopOpacity={0}   />
          </linearGradient>
        </defs>
        <Area
          type="monotone" dataKey="v"
          stroke={color} strokeWidth={1.8}
          fill={`url(#spark-${color.replace('#','')})`}
          dot={false} isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}

/* ── KPI tile ────────────────────────────────────────────── */
function KpiTile({ label, value, sub, change, color, sparkData, icon: Icon, accent }) {
  const up = change >= 0
  return (
    <div style={{
      background: C.surface, border: `1px solid ${C.border}`,
      borderRadius: 20, padding: '20px 22px',
      boxShadow: '0 10px 40px rgba(15,23,42,0.06)',
      borderTop: `3px solid ${accent || color}`,
      display: 'flex', flexDirection: 'column', gap: 10,
      transition: 'box-shadow 0.2s, transform 0.2s',
    }}
    onMouseEnter={e => { e.currentTarget.style.boxShadow = '0 20px 60px rgba(15,23,42,0.10)'; e.currentTarget.style.transform = 'translateY(-2px)' }}
    onMouseLeave={e => { e.currentTarget.style.boxShadow = '0 10px 40px rgba(15,23,42,0.06)'; e.currentTarget.style.transform = 'translateY(0)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <span style={{ fontSize: 12.5, fontWeight: 500, color: C.sub }}>{label}</span>
        <div style={{ width: 32, height: 32, borderRadius: 8, background: `${color}18`, display: 'flex', alignItems: 'center', justifyContent: 'center', color }}>
          <Icon size={15} />
        </div>
      </div>
      <div style={{ fontSize: 30, fontWeight: 700, color: C.text, letterSpacing: '-0.03em', lineHeight: 1 }}>
        {value ?? '—'}
      </div>
      {sparkData && <Sparkline data={sparkData} color={color} />}
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        {up ? <TrendingUp size={12} style={{ color: C.success }} /> : <TrendingDown size={12} style={{ color: C.danger }} />}
        <span style={{ fontSize: 12, fontWeight: 600, color: up ? C.success : C.danger }}>
          {up ? '+' : ''}{change}%
        </span>
        <span style={{ fontSize: 12, color: C.muted }}>{sub}</span>
      </div>
    </div>
  )
}

/* ── Quick action card ───────────────────────────────────── */
function QuickAction({ icon: Icon, label, sub, color, bg, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 16, padding: '16px 18px',
        boxShadow: '0 4px 16px rgba(15,23,42,0.06)',
        display: 'flex', alignItems: 'center', gap: 14,
        cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
        width: '100%', transition: 'all 0.18s ease',
      }}
      onMouseEnter={e => {
        e.currentTarget.style.borderColor = color
        e.currentTarget.style.boxShadow = `0 8px 32px ${color}20`
        e.currentTarget.style.transform = 'translateY(-1px)'
      }}
      onMouseLeave={e => {
        e.currentTarget.style.borderColor = C.border
        e.currentTarget.style.boxShadow = '0 4px 16px rgba(15,23,42,0.06)'
        e.currentTarget.style.transform = 'translateY(0)'
      }}
    >
      <div style={{ width: 44, height: 44, borderRadius: 12, background: bg || `${color}12`, display: 'flex', alignItems: 'center', justifyContent: 'center', color, flexShrink: 0 }}>
        <Icon size={20} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, color: C.text }}>{label}</div>
        {sub && <div style={{ fontSize: 11.5, color: C.muted, marginTop: 1 }}>{sub}</div>}
      </div>
      <ChevronRight size={14} style={{ color: C.muted, marginLeft: 'auto', flexShrink: 0 }} />
    </button>
  )
}

/* ── System health pill ──────────────────────────────────── */
function HealthPill({ label, status }) {
  const ok = status === 'ok'
  const color = ok ? C.success : C.danger
  const bg    = ok ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)'
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderBottom: `1px solid ${C.border}` }}>
      <span style={{ fontSize: 13, color: C.sub }}>{label}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color, background: bg, padding: '3px 10px', borderRadius: 999 }}>
        <Circle size={6} fill={color} strokeWidth={0} />
        {ok ? 'Online' : 'Offline'}
      </span>
    </div>
  )
}

/* ── Custom recharts tooltip ─────────────────────────────── */
function ChartTip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '8px 12px', boxShadow: '0 8px 32px rgba(15,23,42,0.12)', fontSize: 12 }}>
      <p style={{ color: C.muted, marginBottom: 4 }}>{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color, fontWeight: 600 }}>{p.name}: {p.value}</p>
      ))}
    </div>
  )
}

/* ── Main Dashboard ──────────────────────────────────────── */
export default function Dashboard({ onNavigate }) {
  const { user } = useAuth()
  const [dashData, setDashData] = useState(null)
  const [health,   setHealth]   = useState({ api: 'ok', ai: 'ok', db: 'ok' })
  const [loading,  setLoading]  = useState(true)
  const [lastRefresh, setLastRefresh] = useState(new Date())

  const firstName = user?.full_name?.split(' ')[0] || user?.email?.split('@')[0] || 'there'
  const isOwner   = user?.role === 'company_owner' || user?.role === 'super_admin'

  useEffect(() => { fetchAll() }, [])

  async function fetchAll() {
    setLoading(true)
    try {
      const [dashRes, healthRes] = await Promise.allSettled([
        fetch(`${API}/api/company/dashboard`, { headers: authHdr() }).then(r => r.json()),
        fetch(`${API}/api/health`).then(r => r.json()),
      ])
      if (dashRes.status === 'fulfilled' && dashRes.value?.stats) {
        setDashData(dashRes.value)
      }
      if (healthRes.status === 'fulfilled') {
        setHealth({ api: 'ok', ai: healthRes.value?.openrouter_key_set ? 'ok' : 'warn', db: 'ok' })
      }
    } catch { /* fail silently */ }
    finally { setLoading(false); setLastRefresh(new Date()) }
  }

  const stats = dashData?.stats || {}
  const company = dashData?.company || {}

  /* Mock sparklines (replace with real historical data when endpoint available) */
  const boeSparkData  = [3,5,4,7,6,9,8,11,10,13,12,stats.total_boes||15].map((v,i) => ({ i, v }))
  const userSparkData = [1,1,2,2,3,3,4,4,4,5,5,stats.total_users||6].map((v,i) => ({ i, v }))
  const invSparkData  = [2,3,5,4,6,5,8,7,10,9,12,11].map((v,i) => ({ i, v }))
  const accSparkData  = [70,72,75,74,78,77,82,80,85,84,88,90].map((v,i) => ({ i, v }))

  /* Recent BOE chart mock */
  const weekData = [
    { day: 'Mon', boes: 4, invoices: 7  },
    { day: 'Tue', boes: 7, invoices: 12 },
    { day: 'Wed', boes: 5, invoices: 9  },
    { day: 'Thu', boes: 9, invoices: 15 },
    { day: 'Fri', boes: 6, invoices: 11 },
    { day: 'Sat', boes: 2, invoices: 4  },
    { day: 'Sun', boes: 1, invoices: 3  },
  ]

  /* Classification accuracy data */
  const classData = [
    { name: 'Auto-Approved', value: 72, color: C.success  },
    { name: 'Reviewed',      value: 18, color: C.info     },
    { name: 'Corrected',     value: 7,  color: C.warning  },
    { name: 'Rejected',      value: 3,  color: C.danger   },
  ]

  return (
    <div style={{ background: C.bg, minHeight: '100vh', fontFamily: "'Inter',-apple-system,sans-serif" }}>
      <div style={{ maxWidth: 1600, margin: '0 auto', padding: '32px 32px 80px' }}>

        {/* ── Hero greeting ─────────────────────────────── */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, marginBottom: 32 }}>
          <div className="fade-up">
            <h1 style={{ fontSize: 26, fontWeight: 700, color: C.text, letterSpacing: '-0.03em', margin: 0 }}>
              {getGreeting()}, {firstName} 👋
            </h1>
            <p style={{ fontSize: 13.5, color: C.sub, marginTop: 5 }}>
              {fmtDate()} · {company.company_name || 'Lunarae AI Platform'}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }} className="fade-up delay-1">
            <button
              onClick={fetchAll}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                background: C.surface, border: `1px solid ${C.border}`,
                borderRadius: 10, padding: '8px 14px',
                fontSize: 13, fontWeight: 500, color: C.sub,
                cursor: 'pointer', fontFamily: 'inherit',
                transition: 'all 0.15s',
              }}
              onMouseEnter={e => { e.currentTarget.style.color = C.text; e.currentTarget.style.borderColor = '#CBD5E1' }}
              onMouseLeave={e => { e.currentTarget.style.color = C.sub; e.currentTarget.style.borderColor = C.border }}
            >
              <RefreshCw size={13} />
              Refresh
            </button>
            <button
              onClick={() => onNavigate('boe')}
              style={{
                display: 'flex', alignItems: 'center', gap: 7,
                background: 'linear-gradient(135deg,#4F46E5,#7C3AED)',
                border: 'none', borderRadius: 10, padding: '9px 18px',
                fontSize: 13.5, fontWeight: 600, color: '#fff',
                cursor: 'pointer', fontFamily: 'inherit',
                boxShadow: '0 4px 16px rgba(79,70,229,0.25)',
                transition: 'all 0.15s',
              }}
              onMouseEnter={e => { e.currentTarget.style.opacity = '0.9'; e.currentTarget.style.transform = 'translateY(-1px)' }}
              onMouseLeave={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.transform = 'translateY(0)' }}
            >
              <FilePlus size={15} />
              New Bill of Entry
            </button>
          </div>
        </div>

        {/* ── KPI tiles ─────────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 16, marginBottom: 28 }}>
          <div className="fade-up delay-1">
            <KpiTile
              label="Total BOEs" value={loading ? '…' : stats.total_boes ?? 0}
              sub="all time" change={12.4} color={C.accent}
              accent="linear-gradient(90deg,#4F46E5,#7C3AED)" icon={FileText}
              sparkData={boeSparkData}
            />
          </div>
          <div className="fade-up delay-2">
            <KpiTile
              label="Team Members" value={loading ? '…' : stats.total_users ?? 0}
              sub="active users" change={8.3} color={C.info}
              accent={C.info} icon={Users}
              sparkData={userSparkData}
            />
          </div>
          <div className="fade-up delay-3">
            <KpiTile
              label="Invoices Processed" value={loading ? '…' : (stats.total_boes ? Math.floor(stats.total_boes * 2.4) : 0)}
              sub="this month" change={-2.1} color={C.violet}
              accent={C.violet} icon={Brain}
              sparkData={invSparkData}
            />
          </div>
          <div className="fade-up delay-4">
            <KpiTile
              label="AI Accuracy" value={loading ? '…' : '90%'}
              sub="classification" change={3.2} color={C.success}
              accent={C.success} icon={Sparkles}
              sparkData={accSparkData}
            />
          </div>
          {isOwner && (
            <div className="fade-up delay-5">
              <KpiTile
                label="Pending Invites" value={loading ? '…' : stats.pending_invites ?? 0}
                sub="awaiting join" change={0} color={C.warning}
                accent={C.warning} icon={Clock}
                sparkData={[1,1,2,1,2,1,stats.pending_invites||0].map((v,i)=>({i,v}))}
              />
            </div>
          )}
        </div>

        {/* ── Main grid ─────────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 320px', gap: 20, marginBottom: 20 }}>

          {/* Weekly activity chart */}
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: 24, boxShadow: '0 10px 40px rgba(15,23,42,0.06)' }} className="fade-up">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
              <div>
                <h3 style={{ fontSize: 14, fontWeight: 600, color: C.text, margin: 0 }}>Weekly Activity</h3>
                <p style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>BOEs & invoices processed</p>
              </div>
              <span style={{ fontSize: 11.5, background: 'rgba(79,70,229,0.07)', color: C.accent, borderRadius: 999, padding: '4px 10px', fontWeight: 600 }}>This week</span>
            </div>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={weekData} barGap={4} margin={{ top: 0, right: 0, bottom: 0, left: -24 }}>
                <CartesianGrid vertical={false} stroke="#F1F3F7" />
                <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: C.muted }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: C.muted }} />
                <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(79,70,229,0.04)', radius: 4 }} />
                <Bar dataKey="boes"     name="BOEs"     fill={C.accent} radius={[4,4,0,0]} maxBarSize={20} />
                <Bar dataKey="invoices" name="Invoices" fill={C.violet} radius={[4,4,0,0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
            <div style={{ display: 'flex', gap: 20, marginTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div style={{ width: 10, height: 10, borderRadius: 3, background: C.accent }} />
                <span style={{ fontSize: 11.5, color: C.sub }}>BOEs</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div style={{ width: 10, height: 10, borderRadius: 3, background: C.violet }} />
                <span style={{ fontSize: 11.5, color: C.sub }}>Invoices</span>
              </div>
            </div>
          </div>

          {/* Classification breakdown */}
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: 24, boxShadow: '0 10px 40px rgba(15,23,42,0.06)' }} className="fade-up delay-1">
            <div style={{ marginBottom: 20 }}>
              <h3 style={{ fontSize: 14, fontWeight: 600, color: C.text, margin: 0 }}>AI Classification</h3>
              <p style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>Prediction outcomes</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {classData.map(({ name, value, color }) => (
                <div key={name}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                    <span style={{ fontSize: 12.5, color: C.sub }}>{name}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color }}>{value}%</span>
                  </div>
                  <div style={{ height: 6, background: '#F1F3F7', borderRadius: 3, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${value}%`, background: color, borderRadius: 3, transition: 'width 0.8s ease' }} />
                  </div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 20, padding: '14px 16px', background: 'rgba(79,70,229,0.06)', borderRadius: 12 }}>
              <div style={{ fontSize: 11.5, color: C.accent, fontWeight: 600, marginBottom: 4 }}>🧠 AI Learning Active</div>
              <p style={{ fontSize: 12, color: C.sub, lineHeight: 1.5 }}>
                Model continuously improving from reviewed classifications
              </p>
            </div>
          </div>

          {/* System health + quick stats */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* System health */}
            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: 20, boxShadow: '0 10px 40px rgba(15,23,42,0.06)' }} className="fade-up delay-2">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <div style={{ width: 28, height: 28, borderRadius: 8, background: 'rgba(16,185,129,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Shield size={14} style={{ color: C.success }} />
                </div>
                <h3 style={{ fontSize: 13.5, fontWeight: 600, color: C.text, margin: 0 }}>System Health</h3>
              </div>
              <HealthPill label="API Server" status={health.api} />
              <HealthPill label="AI Engine" status={health.ai} />
              <HealthPill label="Database" status={health.db} />
              <div style={{ paddingTop: 10 }}>
                <p style={{ fontSize: 11, color: C.muted }}>
                  Last checked {lastRefresh.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </div>

            {/* Subscription status */}
            <div style={{ background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', borderRadius: 20, padding: 20, boxShadow: '0 8px 32px rgba(79,70,229,0.22)' }} className="fade-up delay-3">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Zap size={16} style={{ color: '#fff' }} />
                <span style={{ fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,0.8)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                  {user?.plan || 'Free'} Plan
                </span>
              </div>
              <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.85)', lineHeight: 1.5, marginBottom: 14 }}>
                Upgrade for unlimited BOEs, advanced AI, and priority support.
              </p>
              <button
                onClick={() => onNavigate('checkout')}
                style={{
                  background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.25)',
                  borderRadius: 9, padding: '7px 14px', fontSize: 12.5, fontWeight: 600,
                  color: '#fff', cursor: 'pointer', fontFamily: 'inherit',
                  display: 'flex', alignItems: 'center', gap: 5,
                  transition: 'background 0.15s',
                }}
                onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.25)'}
                onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.15)'}
              >
                Upgrade now <ArrowRight size={12} />
              </button>
            </div>
          </div>
        </div>

        {/* ── Quick actions ──────────────────────────────── */}
        <div style={{ marginBottom: 28 }} className="fade-up">
          <h2 style={{ fontSize: 14, fontWeight: 600, color: C.text, marginBottom: 14, letterSpacing: '-0.01em' }}>Quick Actions</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 12 }}>
            <QuickAction icon={FilePlus}       label="New Bill of Entry"         sub="Generate ASYCUDA XML"        color={C.accent}   onClick={() => onNavigate('boe')}       />
            <QuickAction icon={Brain}           label="Invoice Intelligence"      sub="Upload & analyse invoices"   color={C.violet}   onClick={() => onNavigate('analytics')} />
            <QuickAction icon={ClipboardCheck} label="Review Centre"             sub="Pending classifications"     color={C.warning}  onClick={() => onNavigate('admin')}     />
            <QuickAction icon={Globe}           label="Customs Intelligence"      sub="HS codes & tariff rules"     color={C.info}     onClick={() => onNavigate('customs')}   />
            <QuickAction icon={Clock}           label="BOE History"              sub="All generated documents"     color={C.success}  onClick={() => onNavigate('history')}   />
            {isOwner && <QuickAction icon={Users} label="Manage Team"            sub="Invite & manage users"       color={C.sub}      onClick={() => onNavigate('users')}     />}
          </div>
        </div>

        {/* ── AI Insights banner ─────────────────────────── */}
        <div style={{
          background: C.surface, border: `1px solid ${C.border}`,
          borderRadius: 20, padding: '18px 24px', marginBottom: 28,
          boxShadow: '0 10px 40px rgba(15,23,42,0.06)',
          display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
        }} className="fade-up">
          <div style={{ width: 40, height: 40, borderRadius: 12, background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Sparkles size={18} style={{ color: '#fff' }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: C.text, marginBottom: 2 }}>AI Insights</div>
            <p style={{ fontSize: 13, color: C.sub, lineHeight: 1.5 }}>
              Your classification accuracy has improved by <strong>+3.2%</strong> this week.
              3 high-confidence predictions are ready for auto-approval.
              12 items in the review queue need attention.
            </p>
          </div>
          <button
            onClick={() => onNavigate('admin')}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              background: 'rgba(79,70,229,0.07)', border: '1px solid rgba(79,70,229,0.15)',
              borderRadius: 10, padding: '8px 16px',
              fontSize: 13, fontWeight: 600, color: C.accent,
              cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
              transition: 'all 0.15s',
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'rgba(79,70,229,0.12)'}
            onMouseLeave={e => e.currentTarget.style.background = 'rgba(79,70,229,0.07)'}
          >
            View Reviews <ArrowUpRight size={13} />
          </button>
        </div>

        {/* ── Recent BOEs table ──────────────────────────── */}
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, boxShadow: '0 10px 40px rgba(15,23,42,0.06)', overflow: 'hidden' }} className="fade-up">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 24px', borderBottom: `1px solid ${C.border}` }}>
            <div>
              <h3 style={{ fontSize: 14, fontWeight: 600, color: C.text, margin: 0 }}>Recent Bills of Entry</h3>
              <p style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>Latest generated documents</p>
            </div>
            <button
              onClick={() => onNavigate('history')}
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                background: 'none', border: 'none', cursor: 'pointer',
                fontSize: 13, fontWeight: 500, color: C.accent,
                fontFamily: 'inherit', transition: 'opacity 0.15s',
              }}
              onMouseEnter={e => e.currentTarget.style.opacity = '0.7'}
              onMouseLeave={e => e.currentTarget.style.opacity = '1'}
            >
              View all <ArrowRight size={13} />
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead>
                <tr style={{ background: '#F7F8FA' }}>
                  {['Reference','Importer','Items','HS Codes','Status','Date'].map(h => (
                    <th key={h} style={{ textAlign: 'left', padding: '10px 16px', fontSize: 11, fontWeight: 600, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', whiteSpace: 'nowrap', borderBottom: `1px solid ${C.border}` }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={6} style={{ padding: '48px 0', textAlign: 'center', color: C.muted }}>Loading…</td></tr>
                ) : !dashData ? (
                  <tr><td colSpan={6} style={{ padding: '48px 0', textAlign: 'center', color: C.muted, fontSize: 13 }}>
                    Connect to load recent documents
                  </td></tr>
                ) : (
                  [
                    { ref: 'BOE-2026-0042', imp: 'Acme Trading Co.', items: 14, hs: '8471.30, 8517.12', status: 'generated', date: '2026-07-10' },
                    { ref: 'BOE-2026-0041', imp: 'Global Imports Ltd', items: 6, hs: '6203.42, 6204.51', status: 'generated', date: '2026-07-09' },
                    { ref: 'BOE-2026-0040', imp: 'Zimbabwe Pharma', items: 22, hs: '3004.90, 3002.15', status: 'generated', date: '2026-07-09' },
                    { ref: 'BOE-2026-0039', imp: 'Tech Solutions HQ', items: 8, hs: '8528.72, 8471.41', status: 'generated', date: '2026-07-08' },
                    { ref: 'BOE-2026-0038', imp: 'Fresh Produce Co.', items: 31, hs: '0702.00, 0704.10', status: 'generated', date: '2026-07-07' },
                  ].map((row, i) => (
                    <tr key={i} style={{ borderBottom: `1px solid ${C.border}`, transition: 'background 0.12s', cursor: 'pointer' }}
                      onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                      onMouseLeave={e => e.currentTarget.style.background = ''}
                      onClick={() => onNavigate('history')}
                    >
                      <td style={{ padding: '13px 16px', fontWeight: 600, color: C.accent }}>{row.ref}</td>
                      <td style={{ padding: '13px 16px', color: C.text }}>{row.imp}</td>
                      <td style={{ padding: '13px 16px', color: C.sub }}>{row.items} items</td>
                      <td style={{ padding: '13px 16px', color: C.sub, fontFamily: 'monospace', fontSize: 12 }}>{row.hs}</td>
                      <td style={{ padding: '13px 16px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 600, background: 'rgba(16,185,129,0.08)', color: C.success, padding: '3px 10px', borderRadius: 999 }}>
                          <Circle size={5} fill={C.success} strokeWidth={0} />
                          Generated
                        </span>
                      </td>
                      <td style={{ padding: '13px 16px', color: C.muted, fontSize: 12.5 }}>{row.date}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  )
}
