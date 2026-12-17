import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { API } from '../config/api.js'
import WelcomeGiftBanner from '../components/welcome/WelcomeGiftBanner.jsx'
import FeatureShowcase from '../components/showcase/FeatureShowcase.jsx'
import DutyDueCard from '../components/duty/DutyDueCard.jsx'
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
  return { 'Content-Type': 'application/json' }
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
        {/* A trend is shown only when a real comparison figure is supplied */}
        {change != null && (up ? <TrendingUp size={12} style={{ color: C.success }} /> : <TrendingDown size={12} style={{ color: C.danger }} />)}
        {change != null && (
          <span style={{ fontSize: 12, fontWeight: 600, color: up ? C.success : C.danger }}>
            {up ? '+' : ''}{change}%
          </span>
        )}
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
  const isAdmin   = user?.role === 'super_admin'

  useEffect(() => { fetchAll() }, [])

  async function fetchAll() {
    setLoading(true)
    try {
      const [dashRes, healthRes] = await Promise.allSettled([
        fetch(`${API}/api/company/dashboard`, { credentials: 'include', headers: authHdr() }).then(r => r.json()),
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

  /* Everything below comes from GET /api/company/dashboard: no sample or invented figures. */
  const sub        = dashData?.subscription || {}
  const recentBoes = dashData?.recent_boes || []
  const weekData   = dashData?.week_activity || []
  const weekTotal  = weekData.reduce((s, d) => s + (d.boes || 0), 0)
  const boeSparkData = weekData.length ? weekData.map((d, i) => ({ i, v: d.boes })) : null
  const planLabel  = sub.plan_label || 'Free'
  const usageText  = sub.unlimited ? 'Unlimited BOEs' : `${sub.used ?? 0} of ${sub.limit ?? 0} BOEs used`
  const fmtUsd     = v => (v == null || v === '' ? '—' : `USD ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
  const fmtDay     = v => (v ? new Date(v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')

  return (
    <div style={{ background: C.bg, minHeight: '100vh', fontFamily: "'Inter',-apple-system,sans-serif" }}>
      <div style={{ maxWidth: 1600, margin: '0 auto', padding: '32px 32px 80px' }}>

        {/* ── Welcome gift (only while it is running) ───── */}
        <WelcomeGiftBanner onDemo={() => onNavigate('boe')} />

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

        {/* ── What's new: short looping demo of a feature (components/showcase/features.js) ── */}
        <DutyDueCard onNavigate={onNavigate} />
        <FeatureShowcase onNavigate={onNavigate} />

        {/* ── KPI tiles ─────────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 16, marginBottom: 28 }}>
          <div className="fade-up delay-1">
            <KpiTile
              label="Total BOEs" value={loading ? '…' : stats.total_boes ?? 0}
              sub={weekData.length ? `${weekTotal} in the last 7 days` : 'all time'} color={C.accent}
              accent="linear-gradient(90deg,#4F46E5,#7C3AED)" icon={FileText}
              sparkData={weekTotal ? boeSparkData : null}
            />
          </div>
          <div className="fade-up delay-2">
            <KpiTile
              label="BOEs This Month" value={loading ? '…' : stats.month_boes ?? 0}
              sub={loading ? '' : `${usageText} · ${planLabel} plan`} color={C.violet}
              accent={C.violet} icon={Brain}
            />
          </div>
          <div className="fade-up delay-3">
            <KpiTile
              label="Team Members" value={loading ? '…' : stats.total_users ?? 0}
              sub={loading ? '' : (sub.max_users ? `of ${sub.max_users} on your plan` : `${stats.active_users ?? 0} active`)} color={C.info}
              accent={C.info} icon={Users}
            />
          </div>
          {isOwner && (
            <div className="fade-up delay-4">
              <KpiTile
                label="Pending Invites" value={loading ? '…' : stats.pending_invites ?? 0}
                sub="awaiting acceptance" color={C.warning}
                accent={C.warning} icon={Clock}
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
                <p style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>Bills of Entry saved per day</p>
              </div>
              <span style={{ fontSize: 11.5, background: 'rgba(79,70,229,0.07)', color: C.accent, borderRadius: 999, padding: '4px 10px', fontWeight: 600 }}>Last 7 days</span>
            </div>
            {loading ? (
              <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: 13 }}>Loading…</div>
            ) : weekTotal === 0 ? (
              <div style={{ height: 180, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, textAlign: 'center' }}>
                <BarChart2 size={22} style={{ color: C.muted }} />
                <p style={{ fontSize: 13, color: C.sub, margin: 0 }}>No Bills of Entry in the last 7 days.</p>
                <p style={{ fontSize: 12, color: C.muted, margin: 0 }}>Your daily activity will appear here.</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={weekData} margin={{ top: 0, right: 0, bottom: 0, left: -24 }}>
                  <CartesianGrid vertical={false} stroke="#F1F3F7" />
                  <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: C.muted }} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: C.muted }} />
                  <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(79,70,229,0.04)', radius: 4 }} />
                  <Bar dataKey="boes" name="BOEs" fill={C.accent} radius={[4,4,0,0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Classification breakdown */}
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: 24, boxShadow: '0 10px 40px rgba(15,23,42,0.06)' }} className="fade-up delay-1">
            <div style={{ marginBottom: 20 }}>
              <h3 style={{ fontSize: 14, fontWeight: 600, color: C.text, margin: 0 }}>Plan Usage</h3>
              <p style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>{planLabel} plan · this month</p>
            </div>
            {[
              { name: 'Bills of Entry', used: sub.used ?? stats.month_boes ?? 0, limit: sub.unlimited ? null : sub.limit, color: C.accent },
              { name: 'Team members',   used: stats.total_users ?? 0,            limit: sub.max_users ?? null,              color: C.info },
            ].map(({ name, used, limit, color }) => {
              const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0
              return (
                <div key={name} style={{ marginBottom: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                    <span style={{ fontSize: 12.5, color: C.sub }}>{name}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: pct >= 100 ? C.danger : color }}>
                      {loading ? '…' : limit ? `${used} / ${limit}` : `${used} · unlimited`}
                    </span>
                  </div>
                  <div style={{ height: 6, background: '#F1F3F7', borderRadius: 3, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${limit ? pct : 100}%`, background: limit ? (pct >= 100 ? C.danger : color) : `${color}40`, borderRadius: 3, transition: 'width 0.8s ease' }} />
                  </div>
                </div>
              )
            })}
            <div style={{ marginTop: 8, padding: '14px 16px', background: sub.blocked ? 'rgba(239,68,68,0.07)' : 'rgba(79,70,229,0.06)', borderRadius: 12 }}>
              <div style={{ fontSize: 11.5, color: sub.blocked ? C.danger : C.accent, fontWeight: 600, marginBottom: 4 }}>
                {sub.blocked ? 'Monthly limit reached' : 'How it works'}
              </div>
              <p style={{ fontSize: 12, color: C.sub, lineHeight: 1.5, margin: 0 }}>
                {sub.blocked
                  ? 'Upgrade your plan to keep saving Bills of Entry this month.'
                  : 'Upload a supplier invoice: Lunarae suggests an HS code for every line, and your team reviews each one before anything is exported.'}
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
                  {planLabel} Plan
                </span>
              </div>
              <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.85)', lineHeight: 1.5, marginBottom: 14 }}>
                {loading ? '…' : `${usageText} this month.`} Upgrade for more Bills of Entry and team members.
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
        <div style={{ marginBottom: 28 }} className="fade-up" data-tour="quick-actions">
          <h2 style={{ fontSize: 14, fontWeight: 600, color: C.text, marginBottom: 14, letterSpacing: '-0.01em' }}>Quick Actions</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 12 }}>
            <QuickAction icon={FilePlus}       label="New Bill of Entry"         sub="Generate ASYCUDA XML"        color={C.accent}   onClick={() => onNavigate('boe')}       />
            <QuickAction icon={Brain}           label="Invoice Intelligence"      sub="Upload & analyse invoices"   color={C.violet}   onClick={() => onNavigate('analytics')} />
            {isAdmin && <QuickAction icon={ClipboardCheck} label="Review Centre" sub="Pending classifications"     color={C.warning}  onClick={() => onNavigate('admin')}     />}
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
            <div style={{ fontSize: 13.5, fontWeight: 600, color: C.text, marginBottom: 2 }}>
              {(stats.total_boes ?? 0) === 0 ? 'Get started' : 'Your activity'}
            </div>
            <p style={{ fontSize: 13, color: C.sub, lineHeight: 1.5 }}>
              {loading ? '…' : (stats.total_boes ?? 0) === 0
                ? 'Upload your first supplier invoice. Lunarae extracts the line items, suggests HS codes and checks CBCA and licence requirements, ready for your review.'
                : <>Your team has saved <strong>{stats.total_boes}</strong> Bill{stats.total_boes === 1 ? '' : 's'} of Entry, <strong>{stats.month_boes ?? 0}</strong> this month.</>}
            </p>
          </div>
          <button
            onClick={() => onNavigate(isAdmin ? 'admin' : 'analytics')}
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
            {isAdmin ? 'View Reviews' : 'Upload an invoice'} <ArrowUpRight size={13} />
          </button>
        </div>

        {/* ── Recent BOEs table ──────────────────────────── */}
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, boxShadow: '0 10px 40px rgba(15,23,42,0.06)', overflow: 'hidden' }} className="fade-up">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 24px', borderBottom: `1px solid ${C.border}` }}>
            <div>
              <h3 style={{ fontSize: 14, fontWeight: 600, color: C.text, margin: 0 }}>Recent Bills of Entry</h3>
              <p style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>The latest 5 saved by your company</p>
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
                  {['Reference','Importer','Exporter','Total payable','Saved by','Date'].map(h => (
                    <th key={h} style={{ textAlign: 'left', padding: '10px 16px', fontSize: 11, fontWeight: 600, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', whiteSpace: 'nowrap', borderBottom: `1px solid ${C.border}` }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={6} style={{ padding: '48px 0', textAlign: 'center', color: C.muted }}>Loading…</td></tr>
                ) : !dashData ? (
                  <tr><td colSpan={6} style={{ padding: '48px 0', textAlign: 'center', color: C.muted, fontSize: 13 }}>
                    Couldn't load your documents. Use Refresh to try again.
                  </td></tr>
                ) : recentBoes.length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: '44px 16px', textAlign: 'center' }}>
                    <FileText size={22} style={{ color: C.muted, marginBottom: 8 }} />
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: C.text }}>No Bills of Entry yet</div>
                    <div style={{ fontSize: 12.5, color: C.muted, margin: '4px 0 14px' }}>Bills of Entry your team saves will appear here.</div>
                    <button onClick={() => onNavigate('boe')}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', border: 'none', borderRadius: 9, padding: '8px 16px', fontSize: 13, fontWeight: 600, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }}>
                      <FilePlus size={14} /> Create your first Bill of Entry
                    </button>
                  </td></tr>
                ) : (
                  recentBoes.map(row => (
                    <tr key={row.id} style={{ borderBottom: `1px solid ${C.border}`, transition: 'background 0.12s', cursor: 'pointer' }}
                      onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                      onMouseLeave={e => e.currentTarget.style.background = ''}
                      onClick={() => onNavigate('history')}
                    >
                      <td style={{ padding: '13px 16px', fontWeight: 600, color: C.accent, whiteSpace: 'nowrap' }}>BOE-{String(row.id).padStart(4, '0')}</td>
                      <td style={{ padding: '13px 16px', color: C.text }}>{row.importer || '—'}</td>
                      <td style={{ padding: '13px 16px', color: C.sub }}>{row.exporter || '—'}</td>
                      <td style={{ padding: '13px 16px', color: C.text, fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtUsd(row.total_payable)}</td>
                      <td style={{ padding: '13px 16px', color: C.sub }}>{row.created_by || '—'}</td>
                      <td style={{ padding: '13px 16px', color: C.muted, fontSize: 12.5, whiteSpace: 'nowrap' }}>{fmtDay(row.created_at)}</td>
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
