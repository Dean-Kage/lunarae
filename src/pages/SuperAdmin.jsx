import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import {
  LayoutDashboard, BarChart2, Users, Building2, CreditCard,
  Wallet, FileText, Shield, Settings, HelpCircle, Bell,
  Search, Menu, X, ChevronLeft, TrendingUp, TrendingDown,
  Activity, AlertTriangle, CheckCircle, XCircle,
  LogOut, Database, Zap, Globe, Home, ExternalLink,
  RefreshCw, Copy, ArrowRight, Brain, DollarSign, AlertCircle, Clock, Gift, Mail,
} from 'lucide-react'
import RecentActivityWidget, { AuditKpiWidgets, MostActiveUsersWidget } from '../components/activity/RecentActivityWidget.jsx'
import ActivityCenter from './ActivityCenter.jsx'
import ExecutiveDashboard from '../components/executive/ExecutiveDashboard.jsx'
import ReviewCenter    from '../components/review/ReviewCenter.jsx'
import ShadowDashboard from '../components/shadow/ShadowDashboard.jsx'
import CustomsIntelligenceAdmin from '../components/customs/intelligence/CustomsIntelligenceAdmin.jsx'
import InvoiceAnalytics from './InvoiceAnalytics.jsx'
import SiteContentEditor from '../components/admin/SiteContentEditor.jsx'
import AsycudaTaxCodesEditor from '../components/admin/AsycudaTaxCodesEditor.jsx'
import LearningEngineAdmin from '../components/admin/LearningEngineAdmin.jsx'
import WelcomeOutreachAdmin from '../components/admin/WelcomeOutreachAdmin.jsx'
import EmailCampaignsAdmin from '../components/admin/EmailCampaignsAdmin.jsx'
import SystemSettingsAdmin from '../components/admin/SystemSettingsAdmin.jsx'

/* ── Responsive hook ──────────────────────────────────────── */
function useIsMobile(bp = 768) {
  const [m, setM] = useState(() => window.innerWidth < bp)
  useEffect(() => {
    const h = () => setM(window.innerWidth < bp)
    window.addEventListener('resize', h, { passive: true })
    return () => window.removeEventListener('resize', h)
  }, [bp])
  return m
}

/* ── Constants ────────────────────────────────────────────── */
const API        = '/api/admin'
const PLAN_PRICE = { free: 0, starter: 49.99, professional: 149, enterprise: 499 }  // must match server/config/plans.js (checked by tests)
const PLAN_COLOR = { free: '#94A3B8', starter: '#3B82F6', professional: '#8B5CF6', enterprise: '#4F46E5' }
const PLAN_BOES  = { free: '5/mo', starter: '50/mo', professional: 'Unlimited', enterprise: 'Unlimited' }
const PLIMIT     = 20

const ROLE_COLOR      = { super_admin: '#F97316', company_owner: '#4F46E5', clearing_agent: '#3B82F6', clerk: '#8B5CF6' }
const STATUS_COLOR    = { active: '#10B981', suspended: '#EF4444', inactive: '#94A3B8' }
const LOG_LEVEL_COLOR = { info: '#3B82F6', warn: '#F97316', error: '#EF4444' }
const PAY_STATUS_COLOR  = { completed: '#10B981', failed: '#EF4444', processing: '#3B82F6', pending: '#F59E0B', cancelled: '#94A3B8' }
const PAY_METHOD_COLOR  = { ecocash: '#10B981', zipit: '#3B82F6', visa: '#8B5CF6', mastercard: '#F97316' }
const PAY_METHOD_LABEL  = { ecocash: 'EcoCash', zipit: 'ZIPIT', visa: 'Visa', mastercard: 'Mastercard' }

function roleColor(r)   { return ROLE_COLOR[r]   || '#94A3B8' }
function statusColor(s) { return STATUS_COLOR[s]  || '#94A3B8' }

/* ── Auth + API ───────────────────────────────────────────── */
function authHeaders() {
  return { 'Content-Type': 'application/json' }
}
async function apiFetch(path, opts = {}) {
  const res  = await fetch(path, { ...opts, credentials: 'include', headers: { ...authHeaders(), ...(opts.headers || {}) } })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Request failed')
  return data
}

/* ── Formatters ───────────────────────────────────────────── */
function fmt(n)         { return Number(n || 0).toLocaleString() }
function fmtMoney(n)    { return `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 0 })}` }
function fmtDate(d)     { return d ? new Date(d).toLocaleDateString() : '—' }
function fmtDateTime(d) { return d ? new Date(d).toLocaleString()     : '—' }
function timeAgo(d) {
  if (!d) return '—'
  const mins = Math.floor((Date.now() - new Date(d)) / 60000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24)  return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

/* ══════════════════════════════════════════════════════════
   DESIGN SYSTEM
   ══════════════════════════════════════════════════════════ */

function StatusBadge({ label, color }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      padding: '3px 9px', borderRadius: 20, fontSize: 11, fontWeight: 700,
      background: color + '1e', color, border: `1px solid ${color}40`,
      letterSpacing: '0.03em', whiteSpace: 'nowrap',
    }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: color, flexShrink: 0 }} />
      {label}
    </span>
  )
}

function KpiCard({ Icon, label, value, trend, accent = '#4F46E5', sub }) {
  const up = trend > 0
  return (
    <div style={{
      background: '#FFFFFF', border: '1px solid #E8EAED',
      borderRadius: 16, padding: '20px 22px', minWidth: 0, position: 'relative', overflow: 'hidden',
      transition: 'border-color 0.2s, transform 0.15s',
    }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(79,70,229,0.22)'; e.currentTarget.style.transform = 'translateY(-1px)' }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = '#E8EAED';              e.currentTarget.style.transform = 'translateY(0)' }}
    >
      <div style={{ position: 'absolute', top: -24, right: -24, width: 80, height: 80, borderRadius: '50%', background: accent + '0a', filter: 'blur(20px)', pointerEvents: 'none' }} />
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 14 }}>
        <div style={{ width: 38, height: 38, borderRadius: 10, background: accent + '12', border: `1px solid ${accent}22`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {Icon && <Icon size={17} color={accent} strokeWidth={1.8} />}
        </div>
        {trend !== undefined && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 11, fontWeight: 700, color: up ? '#10B981' : '#EF4444' }}>
            {up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
            {up ? '+' : ''}{trend}%
          </div>
        )}
      </div>
      <div style={{ fontSize: 30, fontWeight: 800, color: accent, letterSpacing: '-0.03em', lineHeight: 1, marginBottom: 5 }}>{value}</div>
      <div style={{ fontSize: 11, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 3 }}>{sub}</div>}
    </div>
  )
}

function Spinner() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: 52 }}>
      <div style={{ width: 28, height: 28, border: '2px solid #E8EAED', borderTopColor: '#4F46E5', borderRadius: '50%', animation: 'sa-spin 0.7s linear infinite' }} />
    </div>
  )
}

function ErrBox({ msg }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', color: '#EF4444', background: 'rgba(239,68,68,0.06)', borderRadius: 12, border: '1px solid rgba(239,68,68,0.2)', fontSize: 13 }}>
      <AlertTriangle size={15} color="#EF4444" strokeWidth={2} style={{ flexShrink: 0 }} />
      {msg}
    </div>
  )
}

function Toast({ msg, err }) {
  return (
    <div style={{
      position: 'fixed', bottom: 24, right: 24, zIndex: 9999,
      background: err ? 'rgba(239,68,68,0.07)' : 'rgba(16,185,129,0.08)',
      border: `1px solid ${err ? 'rgba(239,68,68,0.25)' : 'rgba(16,185,129,0.25)'}`,
      borderRadius: 12, padding: '12px 18px', fontSize: 13,
      color: err ? '#EF4444' : '#10B981', fontWeight: 600,
      boxShadow: '0 8px 32px rgba(15,23,42,0.12)',
      display: 'flex', alignItems: 'center', gap: 8,
    }}>
      {err ? <XCircle size={14} /> : <CheckCircle size={14} />}
      {msg}
    </div>
  )
}

function Modal({ children, onClose }) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'rgba(15,23,42,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div style={{ background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 18, padding: '28px', width: '100%', maxWidth: 480, boxShadow: '0 24px 64px rgba(15,23,42,0.12)' }} onClick={e => e.stopPropagation()}>
        {children}
      </div>
    </div>
  )
}

function ActionBtn({ label, color, onClick, Icon }) {
  return (
    <button onClick={onClick} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: color + '14', border: `1px solid ${color}35`, borderRadius: 7, padding: '5px 11px', fontSize: 11, fontWeight: 700, color, cursor: 'pointer', transition: 'all 0.15s', minHeight: 30 }}
      onMouseEnter={e => { e.currentTarget.style.background = color + '28'; e.currentTarget.style.borderColor = color + '60' }}
      onMouseLeave={e => { e.currentTarget.style.background = color + '14'; e.currentTarget.style.borderColor = color + '35' }}
    >
      {Icon && <Icon size={11} strokeWidth={2} />}{label}
    </button>
  )
}

function Pagination({ page, total, onChange }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 20 }}>
      <button onClick={() => onChange(p => Math.max(1, p - 1))} disabled={page === 1} style={btnSecondary}>← Prev</button>
      <span style={{ color: '#94A3B8', fontSize: 12, minWidth: 100, textAlign: 'center' }}>Page {page} of {total}</span>
      <button onClick={() => onChange(p => Math.min(total, p + 1))} disabled={page === total} style={btnSecondary}>Next →</button>
    </div>
  )
}

function EmptyState({ Icon: Ic, title, desc }) {
  return (
    <div style={{ textAlign: 'center', padding: '48px 24px' }}>
      {Ic && <Ic size={36} color="#CBD5E1" style={{ margin: '0 auto 14px', display: 'block' }} />}
      <div style={{ fontSize: 14, fontWeight: 600, color: '#64748B', marginBottom: 5 }}>{title}</div>
      {desc && <div style={{ fontSize: 12, color: '#94A3B8' }}>{desc}</div>}
    </div>
  )
}

/* ── Charts ───────────────────────────────────────────────── */
function BarChart({ data, xKey = 'date', yKey = 'count', color = '#4F46E5', height = 120 }) {
  if (!data?.length) return <EmptyState Icon={BarChart2} title="No chart data" />
  const max = Math.max(...data.map(d => d[yKey]), 1)
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height, padding: '0 4px' }}>
      {data.map((d, i) => (
        <div key={i} title={`${d[xKey]}: ${d[yKey]}`} style={{ flex: '1 1 0', minWidth: 4, maxWidth: 22, background: `linear-gradient(to top, ${color}cc, ${color}77)`, height: `${Math.max(4, (d[yKey] / max) * height)}px`, borderRadius: '2px 2px 0 0', opacity: 0.82, cursor: 'default', transition: 'opacity 0.15s' }}
          onMouseEnter={e => { e.currentTarget.style.opacity = '1' }}
          onMouseLeave={e => { e.currentTarget.style.opacity = '0.82' }}
        />
      ))}
    </div>
  )
}

function HBar({ data, color = '#4F46E5' }) {
  if (!data?.length) return <EmptyState Icon={BarChart2} title="No data" />
  const max = Math.max(...data.map(d => d.count), 1)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
      {data.map((d, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 120, fontSize: 11, color: '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0 }}>{d.company_name}</div>
          <div style={{ flex: 1, background: '#E8EAED', borderRadius: 4, height: 8, overflow: 'hidden' }}>
            <div style={{ width: `${(d.count / max) * 100}%`, height: '100%', background: color, borderRadius: 4, transition: 'width 0.5s ease' }} />
          </div>
          <div style={{ width: 28, fontSize: 11, color: '#0F172A', fontWeight: 700, textAlign: 'right', flexShrink: 0 }}>{d.count}</div>
        </div>
      ))}
    </div>
  )
}

function AlertItem({ level = 'info', msg }) {
  const cfg = {
    warn:  { color: '#F97316', Ic: AlertTriangle },
    error: { color: '#EF4444', Ic: XCircle       },
    info:  { color: '#10B981', Ic: CheckCircle   },
  }
  const { color, Ic } = cfg[level] || cfg.info
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 14px', background: color + '0d', border: `1px solid ${color}25`, borderRadius: 10 }}>
      <Ic size={14} color={color} strokeWidth={2} style={{ marginTop: 1, flexShrink: 0 }} />
      <span style={{ fontSize: 12, color: level === 'info' ? '#64748B' : color, lineHeight: 1.55 }}>{msg}</span>
    </div>
  )
}

function HealthRow({ Icon: Ic, label, ok = true }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid #F1F3F7' }}>
      <Ic size={14} color="#94A3B8" strokeWidth={1.8} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1, fontSize: 13, color: '#64748B' }}>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <div style={{ width: 6, height: 6, borderRadius: '50%', background: ok ? '#10B981' : '#EF4444' }} />
        <span style={{ fontSize: 11, fontWeight: 600, color: ok ? '#10B981' : '#EF4444' }}>{ok ? 'Operational' : 'Down'}</span>
      </div>
    </div>
  )
}

/* ── Card shell ───────────────────────────────────────────── */
const cardStyle = { background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 16, overflow: 'hidden' }

function SectionCard({ title, Icon: Ic, children, action }) {
  return (
    <div style={cardStyle}>
      <div style={{ padding: '16px 22px 12px', borderBottom: '1px solid #E8EAED', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          {Ic && <Ic size={15} color="#64748B" strokeWidth={1.8} />}
          <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>{title}</span>
        </div>
        {action}
      </div>
      {children}
    </div>
  )
}

/* ── Style primitives ─────────────────────────────────────── */
const tbl        = { width: '100%', borderCollapse: 'collapse', fontSize: 13 }
const th         = { textAlign: 'left', padding: '10px 14px', color: '#94A3B8', fontWeight: 700, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.09em', borderBottom: '1px solid #E8EAED', background: '#F7F8FA' }
const td         = { padding: '12px 14px', color: '#64748B', verticalAlign: 'middle', borderBottom: '1px solid #F1F3F7' }
const inputSm    = { background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 10, padding: '9px 13px', fontSize: 13, color: '#0F172A', outline: 'none', minWidth: 150, fontFamily: 'inherit' }
const inp        = { display: 'block', marginTop: 6, width: '100%', background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 10, padding: '10px 13px', fontSize: 13, color: '#0F172A', outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit' }
const lbl        = { display: 'block', fontSize: 11, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 700, marginBottom: 2 }
const btnPrimary   = { background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', border: 'none', borderRadius: 10, padding: '10px 20px', fontSize: 13, fontWeight: 700, color: '#fff', cursor: 'pointer', minHeight: 40, display: 'inline-flex', alignItems: 'center', gap: 6 }
const btnSecondary = { background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 10, padding: '9px 16px', fontSize: 13, fontWeight: 600, color: '#64748B', cursor: 'pointer', minHeight: 40, display: 'inline-flex', alignItems: 'center', gap: 6 }
const sH2        = { color: '#0F172A', fontSize: 22, fontWeight: 800, margin: '0 0 5px', letterSpacing: '-0.02em' }
const filterRow  = { display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap', alignItems: 'center' }

/* ══════════════════════════════════════════════════════════
   DASHBOARD
   ══════════════════════════════════════════════════════════ */
function SectionDashboard({ goSection }) {
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(true)
  const [err,     setErr]     = useState(null)
  const isMobile = useIsMobile()

  useEffect(() => {
    apiFetch(`${API}/dashboard`)
      .then(setData)
      .catch(e => setErr(e.message))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <Spinner />
  if (err)     return <ErrBox msg={err} />

  const { stats, recent_users = [], recent_boes = [], revenue_breakdown = [] } = data

  const feed = [
    ...recent_users.map(u => ({ Icon: Users,    color: '#3B82F6', label: 'New signup',   name: u.full_name, sub: u.email,                            ts: u.created_at })),
    ...recent_boes .map(b => ({ Icon: FileText, color: '#4F46E5', label: 'BOE created',  name: b.importer || 'Unknown', sub: `$${Number(b.total_payable || 0).toFixed(0)} payable`, ts: b.created_at })),
  ].sort((a, b) => new Date(b.ts) - new Date(a.ts)).slice(0, 12)

  return (
    <div>
      <div style={{ marginBottom: 28 }}>
        <h1 style={sH2}>Dashboard</h1>
        <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>Platform overview and key metrics</p>
      </div>

      {/* ── 6 KPI cards ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 16, marginBottom: 28 }}>
        <KpiCard Icon={Users}        label="Total Users"      value={fmt(stats.total_users)}          accent="#4F46E5" />
        <KpiCard Icon={Activity}     label="Active Users"     value={fmt(stats.active_users)}         accent="#10B981" />
        <KpiCard Icon={Building2}    label="Companies"        value={fmt(stats.companies)}            accent="#3B82F6" />
        <KpiCard Icon={FileText}     label="BOEs Generated"   value={fmt(stats.boes_generated)}       accent="#4F46E5" />
        <KpiCard Icon={Globe}        label="XML Exports"      value={fmt(stats.xml_downloads)}        accent="#8B5CF6" />
        <KpiCard Icon={Wallet}       label="Monthly Revenue"  value={fmtMoney(stats.monthly_revenue)} accent="#4F46E5" />
        <AuditKpiWidgets onNavigate={goSection} />
      </div>

      {/* ── Activity + Revenue ── */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, marginBottom: 20 }}>
        {/* Activity feed */}
        <SectionCard title="Recent Activity" Icon={Activity} style={{ flex: '2 1 400px' }}>
          <div>
            {feed.length === 0 ? (
              <EmptyState Icon={Activity} title="No recent activity" />
            ) : feed.map((item, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '11px 22px', borderBottom: i < feed.length - 1 ? '1px solid #F1F3F7' : 'none', transition: 'background 0.1s' }}
                onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                onMouseLeave={e => e.currentTarget.style.background = ''}
              >
                <div style={{ width: 34, height: 34, borderRadius: 9, background: item.color + '14', border: `1px solid ${item.color}28`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <item.Icon size={15} color={item.color} strokeWidth={1.8} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 11, color: '#94A3B8', marginBottom: 1 }}>{item.label}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</div>
                  <div style={{ fontSize: 11, color: '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.sub}</div>
                </div>
                <div style={{ fontSize: 11, color: '#94A3B8', flexShrink: 0 }}>{timeAgo(item.ts)}</div>
              </div>
            ))}
          </div>
        </SectionCard>

        {/* Revenue by plan */}
        <div style={{ ...cardStyle, flex: '1 1 260px' }}>
          <div style={{ padding: '16px 22px 12px', borderBottom: '1px solid #E8EAED', display: 'flex', alignItems: 'center', gap: 9 }}>
            <Wallet size={15} color="#64748B" strokeWidth={1.8} />
            <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>Revenue by Plan</span>
          </div>
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {revenue_breakdown.length === 0
              ? <EmptyState Icon={Wallet} title="No revenue data" />
              : revenue_breakdown.map(r => (
                <div key={r.plan} style={{ padding: '12px 14px', borderRadius: 12, background: (PLAN_COLOR[r.plan] || '#94A3B8') + '10', border: `1px solid ${(PLAN_COLOR[r.plan] || '#94A3B8')}22` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span style={{ fontSize: 10, fontWeight: 700, color: PLAN_COLOR[r.plan] || '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{r.plan}</span>
                    <span style={{ fontSize: 11, color: '#64748B' }}>{r.count} co.</span>
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
                    {fmtMoney(r.revenue)}<span style={{ fontSize: 11, fontWeight: 400, color: '#64748B' }}>/mo</span>
                  </div>
                </div>
              ))
            }
          </div>
        </div>
      </div>

      {/* ── Recent Users table ── */}
      <SectionCard title="Recent Signups" Icon={Users} style={{ marginBottom: 20 }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={tbl}>
            <thead><tr>
              <th style={th}>User</th><th style={th}>Role</th><th style={th}>Status</th><th style={th}>Joined</th>
            </tr></thead>
            <tbody>
              {recent_users.map(u => (
                <tr key={u.id}
                  onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                  onMouseLeave={e => e.currentTarget.style.background = ''}
                >
                  <td style={td}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(79,70,229,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: '#4F46E5', flexShrink: 0 }}>
                        {(u.full_name || 'U')[0].toUpperCase()}
                      </div>
                      <div>
                        <div style={{ fontWeight: 600, color: '#0F172A', fontSize: 13 }}>{u.full_name}</div>
                        <div style={{ fontSize: 11, color: '#94A3B8' }}>{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td style={td}><StatusBadge label={u.role}   color={roleColor(u.role)} /></td>
                  <td style={td}><StatusBadge label={u.status} color={statusColor(u.status)} /></td>
                  <td style={{ ...td, fontSize: 12 }}>{fmtDate(u.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* ── Recent BOEs table ── */}
      <SectionCard title="Recent BOEs" Icon={FileText} style={{ marginBottom: 28 }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={tbl}>
            <thead><tr>
              <th style={th}>Importer</th><th style={th}>Exporter</th><th style={th}>Company</th><th style={th}>Total Payable</th><th style={th}>Date</th>
            </tr></thead>
            <tbody>
              {recent_boes.map(b => (
                <tr key={b.id}
                  onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                  onMouseLeave={e => e.currentTarget.style.background = ''}
                >
                  <td style={{ ...td, fontWeight: 600, color: '#0F172A' }}>{b.importer || '—'}</td>
                  <td style={td}>{b.exporter || '—'}</td>
                  <td style={{ ...td, fontSize: 12 }}>{b.company_name || '—'}</td>
                  <td style={{ ...td, fontWeight: 700, color: '#4F46E5' }}>${Number(b.total_payable || 0).toFixed(2)}</td>
                  <td style={{ ...td, fontSize: 12 }}>{fmtDate(b.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* ── Alerts + System Health ── */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, marginBottom: 20 }}>
        <SectionCard title="Compliance Alerts" Icon={AlertTriangle} style={{ flex: '2 1 340px' }}>
          <div style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {revenue_breakdown.filter(r => r.plan === 'free' && r.count > 0).map(r => (
              <AlertItem key="free" level="warn" msg={`${r.count} compan${r.count === 1 ? 'y' : 'ies'} on Free plan — consider upgrade outreach`} />
            ))}
            <AlertItem level="info" msg="No critical compliance alerts — platform running normally" />
          </div>
        </SectionCard>

        <div style={{ ...cardStyle, flex: '1 1 260px' }}>
          <div style={{ padding: '16px 22px 12px', borderBottom: '1px solid #E8EAED', display: 'flex', alignItems: 'center', gap: 9 }}>
            <Activity size={15} color="#64748B" strokeWidth={1.8} />
            <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>System Health</span>
          </div>
          <div style={{ padding: '6px 22px 14px' }}>
            <HealthRow Icon={Globe}    label="API Gateway"     ok />
            <HealthRow Icon={Database} label="Database"        ok />
            <HealthRow Icon={Zap}      label="AI Service"      ok />
            <HealthRow Icon={Shield}   label="Auth Service"    ok />
            <HealthRow Icon={Activity} label="Background Jobs" ok />
          </div>
        </div>
      </div>

      {/* ── Audit Activity Widgets ── */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
        <div style={{ flex: '2 1 380px' }}>
          <RecentActivityWidget limit={12} onNavigate={goSection} />
        </div>
        <div style={{ flex: '1 1 280px' }}>
          <MostActiveUsersWidget onNavigate={goSection} />
        </div>
      </div>
    </div>
  )
}

/* ══════════════════════════════════════════════════════════
   ANALYTICS
   ══════════════════════════════════════════════════════════ */
function SectionAnalytics() {
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    apiFetch(`${API}/analytics`).then(setData).finally(() => setLoading(false))
  }, [])

  if (loading) return <Spinner />
  if (!data)   return <ErrBox msg="Could not load analytics" />

  return (
    <div>
      <div style={{ marginBottom: 28 }}>
        <h1 style={sH2}>Analytics</h1>
        <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>Deep insights across users, BOEs, and subscriptions</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 20 }}>
        <SectionCard title="BOEs Generated — Last 30 Days" Icon={FileText}>
          <div style={{ padding: '16px 20px' }}>
            <BarChart data={data.boes_per_day} color="#4F46E5" />
          </div>
        </SectionCard>

        <SectionCard title="User Registrations — Last 30 Days" Icon={Users}>
          <div style={{ padding: '16px 20px' }}>
            <BarChart data={data.users_per_day} color="#3B82F6" />
          </div>
        </SectionCard>

        <SectionCard title="BOEs by Company (Top 10)" Icon={Building2}>
          <div style={{ padding: '16px 20px' }}>
            <HBar data={data.boes_by_company} color="#4F46E5" />
          </div>
        </SectionCard>

        <SectionCard title="Users by Company (Top 10)" Icon={Building2}>
          <div style={{ padding: '16px 20px' }}>
            <HBar data={data.users_by_company} color="#3B82F6" />
          </div>
        </SectionCard>

        <SectionCard title="User Role Distribution" Icon={Users}>
          <div style={{ padding: '16px 20px' }}>
            <HBar data={data.role_dist.map(r => ({ company_name: r.role, count: r.count }))} color="#8B5CF6" />
          </div>
        </SectionCard>

        <SectionCard title="Subscription Plan Distribution" Icon={CreditCard}>
          <div style={{ padding: '16px 20px' }}>
            <HBar data={data.plan_dist.map(r => ({ company_name: r.subscription_plan, count: r.count }))} color="#10B981" />
          </div>
        </SectionCard>
      </div>
    </div>
  )
}

/* ══════════════════════════════════════════════════════════
   USERS
   ══════════════════════════════════════════════════════════ */
function SectionUsers() {
  const [users,        setUsers]   = useState([])
  const [total,        setTotal]   = useState(0)
  const [page,         setPage]    = useState(1)
  const [search,       setSearch]  = useState('')
  const [roleFilter,   setRole]    = useState('')
  const [statusFilter, setStatus]  = useState('')
  const [loading,      setLoading] = useState(true)
  const [toast,        setToast]   = useState(null)
  const [resetModal,   setReset]   = useState(null)
  const isMobile = useIsMobile()
  const LIMIT = 50

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ page, limit: LIMIT })
      if (search)      p.set('search', search)
      if (roleFilter)  p.set('role', roleFilter)
      if (statusFilter) p.set('status', statusFilter)
      const d = await apiFetch(`${API}/users?${p}`)
      setUsers(d.users); setTotal(d.total)
    } catch (e) { setToast({ msg: e.message, err: true }) }
    finally { setLoading(false) }
  }, [page, search, roleFilter, statusFilter])

  useEffect(() => { load() }, [load])

  function notify(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 3000)
  }

  async function changeStatus(id, status) {
    try {
      await apiFetch(`${API}/users/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) })
      notify(`User ${status}`)
      load()
    } catch (e) { notify(e.message, true) }
  }

  async function deleteUser(id, name) {
    if (!confirm(`Delete user "${name}"? This cannot be undone.`)) return
    try {
      await apiFetch(`${API}/users/${id}`, { method: 'DELETE' })
      notify('User deleted')
      load()
    } catch (e) { notify(e.message, true) }
  }

  async function resetPwd(id) {
    try { setReset(await apiFetch(`${API}/users/${id}/reset-password`, { method: 'POST' })) }
    catch (e) { notify(e.message, true) }
  }

  const totalPages = Math.ceil(total / LIMIT)

  return (
    <div>
      <div style={{ marginBottom: 22 }}>
        <h1 style={sH2}>Users <span style={{ fontSize: 16, color: '#64748B', fontWeight: 500 }}>({fmt(total)})</span></h1>
        <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>Manage user accounts, roles, and access</p>
      </div>

      {toast && <Toast msg={toast.msg} err={toast.err} />}

      <div style={filterRow}>
        <input placeholder="Search name or email…" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} style={{ ...inputSm, flex: '1 1 200px' }} />
        <select value={roleFilter}   onChange={e => { setRole(e.target.value);   setPage(1) }} style={inputSm}>
          <option value="">All roles</option>
          <option value="super_admin">Super Admin</option>
          <option value="company_owner">Company Owner</option>
          <option value="clearing_agent">Clearing Agent</option>
          <option value="clerk">Clerk</option>
        </select>
        <select value={statusFilter} onChange={e => { setStatus(e.target.value); setPage(1) }} style={inputSm}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {loading ? <Spinner /> : (
        <>
          {isMobile ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {users.map(u => (
                <div key={u.id} style={{ ...cardStyle, padding: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                    <div style={{ width: 42, height: 42, borderRadius: 11, background: 'rgba(79,70,229,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17, fontWeight: 700, color: '#4F46E5', flexShrink: 0 }}>
                      {(u.full_name || 'U')[0].toUpperCase()}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, color: '#0F172A', fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.full_name}</div>
                      <div style={{ fontSize: 12, color: '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.email}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                    <StatusBadge label={u.role}   color={roleColor(u.role)} />
                    <StatusBadge label={u.status} color={statusColor(u.status)} />
                    {u.company_name && <StatusBadge label={u.company_name} color="#94A3B8" />}
                  </div>
                  <div style={{ fontSize: 11, color: '#94A3B8', marginBottom: 12 }}>Last login: {fmtDateTime(u.last_login)}</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {u.status === 'active'
                      ? <ActionBtn label="Suspend"   color="#f97316" onClick={() => changeStatus(u.id, 'suspended')} />
                      : <ActionBtn label="Activate"  color="#10B981" onClick={() => changeStatus(u.id, 'active')} />}
                    <ActionBtn label="Reset PWD" color="#60a5fa" onClick={() => resetPwd(u.id)} />
                    <ActionBtn label="Delete"    color="#EF4444" onClick={() => deleteUser(u.id, u.full_name)} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ ...cardStyle, overflowX: 'auto' }}>
              <table style={tbl}>
                <thead><tr>
                  <th style={th}>User</th><th style={th}>Company</th><th style={th}>Role</th>
                  <th style={th}>Status</th><th style={th}>Last Login</th><th style={th}>Actions</th>
                </tr></thead>
                <tbody>
                  {users.map(u => (
                    <tr key={u.id}
                      onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                      onMouseLeave={e => e.currentTarget.style.background = ''}
                    >
                      <td style={td}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(79,70,229,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700, color: '#4F46E5', flexShrink: 0 }}>
                            {(u.full_name || 'U')[0].toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: '#0F172A' }}>{u.full_name}</div>
                            <div style={{ fontSize: 11, color: '#94A3B8' }}>{u.email}</div>
                            {u.phone && <div style={{ fontSize: 11, color: '#94A3B8' }}>{u.phone}</div>}
                          </div>
                        </div>
                      </td>
                      <td style={{ ...td, fontSize: 13 }}>{u.company_name || '—'}</td>
                      <td style={td}><StatusBadge label={u.role}   color={roleColor(u.role)} /></td>
                      <td style={td}><StatusBadge label={u.status} color={statusColor(u.status)} /></td>
                      <td style={{ ...td, fontSize: 12 }}>{fmtDateTime(u.last_login)}</td>
                      <td style={td}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {u.status === 'active'
                            ? <ActionBtn label="Suspend"   color="#f97316" onClick={() => changeStatus(u.id, 'suspended')} />
                            : <ActionBtn label="Activate"  color="#10B981" onClick={() => changeStatus(u.id, 'active')} />}
                          <ActionBtn label="Reset PWD" color="#60a5fa" onClick={() => resetPwd(u.id)} />
                          <ActionBtn label="Delete"    color="#EF4444" onClick={() => deleteUser(u.id, u.full_name)} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totalPages > 1 && <Pagination page={page} total={totalPages} onChange={setPage} />}
        </>
      )}

      {resetModal && (
        <Modal onClose={() => setReset(null)}>
          <h3 style={{ color: '#0F172A', marginBottom: 12, fontSize: 16, fontWeight: 700 }}>Password Reset Code</h3>
          <p style={{ color: '#64748B', fontSize: 13, marginBottom: 16, lineHeight: 1.6 }}>
            Share this code with <strong style={{ color: '#4F46E5' }}>{resetModal.email}</strong>.<br />
            Valid for 24 hours.
          </p>
          <div style={{ background: '#F7F8FA', border: '1px solid rgba(79,70,229,0.2)', borderRadius: 12, padding: '18px 24px', textAlign: 'center', fontSize: 30, fontWeight: 800, letterSpacing: '0.18em', color: '#4F46E5', fontFamily: 'monospace', marginBottom: 16 }}>
            {resetModal.reset_code}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button onClick={() => setReset(null)} style={btnSecondary}>Close</button>
            <button onClick={() => { navigator.clipboard.writeText(resetModal.reset_code); notify('Copied!') }} style={btnPrimary}>
              <Copy size={13} /> Copy Code
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

/* ══════════════════════════════════════════════════════════
   COMPANIES
   ══════════════════════════════════════════════════════════ */
function SectionCompanies() {
  const [companies, setCompanies] = useState([])
  const [total,     setTotal]     = useState(0)
  const [page,      setPage]      = useState(1)
  const [search,    setSearch]    = useState('')
  const [planFilter,setPlan]      = useState('')
  const [loading,   setLoading]   = useState(true)
  const [toast,     setToast]     = useState(null)
  const [editing,   setEditing]   = useState(null)
  const [editForm,  setEditForm]  = useState({})
  const isMobile = useIsMobile()
  const LIMIT = 50

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ page, limit: LIMIT })
      if (search)     p.set('search', search)
      if (planFilter) p.set('plan', planFilter)
      const d = await apiFetch(`${API}/companies?${p}`)
      setCompanies(d.companies); setTotal(d.total)
    } catch (e) { setToast({ msg: e.message, err: true }) }
    finally { setLoading(false) }
  }, [page, search, planFilter])

  useEffect(() => { load() }, [load])

  function notify(msg, err = false) { setToast({ msg, err }); setTimeout(() => setToast(null), 3000) }

  async function saveEdit() {
    try {
      await apiFetch(`${API}/companies/${editing.id}`, { method: 'PUT', body: JSON.stringify(editForm) })
      notify('Company updated'); setEditing(null); load()
    } catch (e) { notify(e.message, true) }
  }

  const totalPages = Math.ceil(total / LIMIT)

  return (
    <div>
      <div style={{ marginBottom: 22 }}>
        <h1 style={sH2}>Companies <span style={{ fontSize: 16, color: '#64748B', fontWeight: 500 }}>({fmt(total)})</span></h1>
        <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>Manage company accounts and subscription plans</p>
      </div>

      {toast && <Toast msg={toast.msg} err={toast.err} />}

      <div style={filterRow}>
        <input placeholder="Search company…" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} style={{ ...inputSm, flex: '1 1 200px' }} />
        <select value={planFilter} onChange={e => { setPlan(e.target.value); setPage(1) }} style={inputSm}>
          <option value="">All plans</option>
          <option value="trial">Trial</option><option value="basic">Basic</option>
          <option value="pro">Pro</option><option value="enterprise">Enterprise</option>
        </select>
      </div>

      {loading ? <Spinner /> : (
        <>
          {isMobile ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {companies.map(c => (
                <div key={c.id} style={{ ...cardStyle, padding: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, color: '#0F172A', fontSize: 14, marginBottom: 3 }}>{c.company_name}</div>
                      {c.contact_email && <div style={{ fontSize: 12, color: '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.contact_email}</div>}
                    </div>
                    <StatusBadge label={c.subscription_plan} color={PLAN_COLOR[c.subscription_plan] || '#94A3B8'} />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
                    <div style={{ background: '#F7F8FA', borderRadius: 9, padding: '8px 12px' }}>
                      <div style={{ fontSize: 10, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 2 }}>Users</div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: '#0F172A' }}>{c.user_count} / {c.max_users}</div>
                    </div>
                    <div style={{ background: '#F7F8FA', borderRadius: 9, padding: '8px 12px' }}>
                      <div style={{ fontSize: 10, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 2 }}>BOEs</div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: '#0F172A' }}>{fmt(c.boe_count)}</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: '#94A3B8', marginBottom: 12 }}>Last active: {fmtDate(c.last_activity)} · Created: {fmtDate(c.created_at)}</div>
                  <ActionBtn label="Edit" color="#60a5fa" onClick={() => { setEditing(c); setEditForm({ company_name: c.company_name, contact_email: c.contact_email || '', subscription_plan: c.subscription_plan, max_users: c.max_users }) }} />
                </div>
              ))}
            </div>
          ) : (
            <div style={{ ...cardStyle, overflowX: 'auto' }}>
              <table style={tbl}>
                <thead><tr>
                  <th style={th}>Company</th><th style={th}>Plan</th><th style={th}>Users</th>
                  <th style={th}>BOEs</th><th style={th}>Last Activity</th><th style={th}>Created</th><th style={th}>Actions</th>
                </tr></thead>
                <tbody>
                  {companies.map(c => (
                    <tr key={c.id}
                      onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                      onMouseLeave={e => e.currentTarget.style.background = ''}
                    >
                      <td style={td}>
                        <div style={{ fontWeight: 600, color: '#0F172A' }}>{c.company_name}</div>
                        {c.contact_email && <div style={{ fontSize: 11, color: '#94A3B8' }}>{c.contact_email}</div>}
                      </td>
                      <td style={td}><StatusBadge label={c.subscription_plan} color={PLAN_COLOR[c.subscription_plan] || '#94A3B8'} /></td>
                      <td style={td}>{c.user_count} / {c.max_users}</td>
                      <td style={td}>{fmt(c.boe_count)}</td>
                      <td style={{ ...td, fontSize: 12 }}>{fmtDate(c.last_activity)}</td>
                      <td style={{ ...td, fontSize: 12 }}>{fmtDate(c.created_at)}</td>
                      <td style={td}>
                        <ActionBtn label="Edit" color="#60a5fa" onClick={() => { setEditing(c); setEditForm({ company_name: c.company_name, contact_email: c.contact_email || '', subscription_plan: c.subscription_plan, max_users: c.max_users }) }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totalPages > 1 && <Pagination page={page} total={totalPages} onChange={setPage} />}
        </>
      )}

      {editing && (
        <Modal onClose={() => setEditing(null)}>
          <h3 style={{ color: '#0F172A', marginBottom: 18, fontSize: 16, fontWeight: 700 }}>Edit {editing.company_name}</h3>
          <div style={{ display: 'grid', gap: 14 }}>
            <label style={lbl}>Company Name<input value={editForm.company_name} onChange={e => setEditForm(f => ({ ...f, company_name: e.target.value }))} style={inp} /></label>
            <label style={lbl}>Contact Email<input value={editForm.contact_email} onChange={e => setEditForm(f => ({ ...f, contact_email: e.target.value }))} style={inp} placeholder="Optional" /></label>
            <label style={lbl}>Subscription Plan
              <select value={editForm.subscription_plan} onChange={e => setEditForm(f => ({ ...f, subscription_plan: e.target.value }))} style={inp}>
                {Object.entries(PLAN_PRICE).map(([p, price]) => (
                  <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)} — {fmtMoney(price)}/mo</option>
                ))}
              </select>
            </label>
            <label style={lbl}>Max Users<input type="number" min="1" value={editForm.max_users} onChange={e => setEditForm(f => ({ ...f, max_users: e.target.value }))} style={inp} /></label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
            <button onClick={() => setEditing(null)} style={btnSecondary}>Cancel</button>
            <button onClick={saveEdit} style={btnPrimary}>Save Changes</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

/* ══════════════════════════════════════════════════════════
   SUBSCRIPTIONS
   ══════════════════════════════════════════════════════════ */
function SectionSubscriptions() {
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(true)
  const [toast,   setToast]   = useState(null)
  const [editing, setEditing] = useState(null)
  const [newPlan, setNewPlan] = useState('')

  useEffect(() => {
    apiFetch(`${API}/subscriptions`).then(setData).catch(e => setToast({ msg: e.message, err: true })).finally(() => setLoading(false))
  }, [])

  function notify(msg, err = false) { setToast({ msg, err }); setTimeout(() => setToast(null), 3000) }

  async function changePlan(company_id) {
    try {
      await apiFetch('/api/subscription/plan', { method: 'PUT', body: JSON.stringify({ company_id, plan: newPlan }) })
      notify('Subscription updated'); setEditing(null)
      const d = await apiFetch(`${API}/subscriptions`); setData(d)
    } catch (e) { notify(e.message, true) }
  }

  const totalRevenue = data?.subscriptions?.reduce((s, r) => s + (r.monthly_cost || 0), 0) || 0

  return (
    <div>
      <div style={{ marginBottom: 22 }}>
        <h1 style={sH2}>Subscriptions</h1>
        <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>Manage company subscription plans and billing</p>
      </div>
      {toast && <Toast msg={toast.msg} err={toast.err} />}

      {!loading && data && (
        <div style={{ display: 'flex', gap: 12, marginBottom: 24, flexWrap: 'wrap' }}>
          {Object.entries(PLAN_PRICE).map(([plan, price]) => {
            const count = data.subscriptions.filter(s => s.subscription_plan === plan).length
            return (
              <div key={plan} style={{ padding: '14px 20px', borderRadius: 12, minWidth: 140, background: (PLAN_COLOR[plan] || '#94A3B8') + '12', border: `1px solid ${(PLAN_COLOR[plan] || '#94A3B8')}28` }}>
                <div style={{ fontSize: 10, color: PLAN_COLOR[plan], textTransform: 'uppercase', letterSpacing: '0.09em', fontWeight: 700, marginBottom: 4 }}>{plan}</div>
                <div style={{ fontSize: 26, fontWeight: 800, color: '#0F172A', marginBottom: 2 }}>{count}</div>
                <div style={{ fontSize: 11, color: '#64748B' }}>{fmtMoney(price * count)}/mo · {PLAN_BOES[plan]}</div>
              </div>
            )
          })}
          <div style={{ padding: '14px 20px', borderRadius: 12, minWidth: 140, background: 'rgba(79,70,229,0.07)', border: '1px solid rgba(79,70,229,0.15)' }}>
            <div style={{ fontSize: 10, color: '#4F46E5', textTransform: 'uppercase', letterSpacing: '0.09em', fontWeight: 700, marginBottom: 4 }}>Total MRR</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: '#4F46E5', marginBottom: 2 }}>{fmtMoney(totalRevenue)}</div>
            <div style={{ fontSize: 11, color: '#64748B' }}>Monthly Recurring</div>
          </div>
        </div>
      )}

      {loading ? <Spinner /> : (
        <div style={{ ...cardStyle, overflowX: 'auto' }}>
          <table style={tbl}>
            <thead><tr>
              <th style={th}>Company</th><th style={th}>Plan</th><th style={th}>MRR</th>
              <th style={th}>Users</th><th style={th}>BOEs</th><th style={th}>Since</th><th style={th}>Action</th>
            </tr></thead>
            <tbody>
              {data?.subscriptions?.map(s => (
                <tr key={s.id}
                  onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                  onMouseLeave={e => e.currentTarget.style.background = ''}
                >
                  <td style={td}>
                    <div style={{ fontWeight: 600, color: '#0F172A' }}>{s.company_name}</div>
                    {s.contact_email && <div style={{ fontSize: 11, color: '#94A3B8' }}>{s.contact_email}</div>}
                  </td>
                  <td style={td}><StatusBadge label={s.subscription_plan} color={PLAN_COLOR[s.subscription_plan] || '#94A3B8'} /></td>
                  <td style={{ ...td, fontWeight: 700, color: '#4F46E5' }}>{fmtMoney(s.monthly_cost)}/mo</td>
                  <td style={td}>{s.user_count} / {s.max_users}</td>
                  <td style={td}>{fmt(s.boe_count)}</td>
                  <td style={{ ...td, fontSize: 12 }}>{fmtDate(s.created_at)}</td>
                  <td style={td}><ActionBtn label="Change Plan" color="#60a5fa" onClick={() => { setEditing(s); setNewPlan(s.subscription_plan) }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal onClose={() => setEditing(null)}>
          <h3 style={{ color: '#0F172A', marginBottom: 14, fontSize: 16, fontWeight: 700 }}>Change Plan — {editing.company_name}</h3>
          <label style={lbl}>New Plan
            <select value={newPlan} onChange={e => setNewPlan(e.target.value)} style={inp}>
              {Object.entries(PLAN_PRICE).map(([p, price]) => (
                <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)} — {fmtMoney(price)}/mo · {PLAN_BOES[p]}</option>
              ))}
            </select>
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
            <button onClick={() => setEditing(null)} style={btnSecondary}>Cancel</button>
            <button onClick={() => changePlan(editing.id)} style={btnPrimary}>Update Plan</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

/* ══════════════════════════════════════════════════════════
   PAYMENTS
   ══════════════════════════════════════════════════════════ */
function SectionPayments() {
  const [tab, setTab] = useState('billing')
  if (tab === 'paynow') return <SectionPaynowTransactions onBack={() => setTab('billing')} />

  /* ── Billing / subscription payments ──────────────────── */
  const [stats,    setStats]    = useState(null)
  const [pays,     setPays]     = useState([])
  const [total,    setTotal]    = useState(0)
  const [page,     setPage]     = useState(1)
  const [status,   setStatus]   = useState('')
  const [method,   setMethod]   = useState('')
  const [search,   setSearch]   = useState('')
  const [loading,  setLoading]  = useState(true)
  const [sLoading, setSLoading] = useState(true)
  const [err,      setErr]      = useState(null)

  const loadStats = useCallback(async () => {
    setSLoading(true)
    try { setStats(await apiFetch(`${API}/payments/stats`)) } catch {}
    finally { setSLoading(false) }
  }, [])

  const loadPays = useCallback(async () => {
    setLoading(true); setErr(null)
    try {
      const p = new URLSearchParams({ page, limit: PLIMIT })
      if (status) p.set('status', status)
      if (method) p.set('method', method)
      if (search) p.set('search', search)
      const d = await apiFetch(`${API}/payments?${p}`)
      setPays(d.payments); setTotal(d.total)
    } catch (e) { setErr(e.message) }
    finally { setLoading(false) }
  }, [page, status, method, search])

  useEffect(() => { loadStats() }, [loadStats])
  useEffect(() => { loadPays() },  [loadPays])

  const totalPages = Math.ceil(total / PLIMIT)

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 22, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={sH2}>Payments</h1>
          <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>Transaction history and payment analytics</p>
        </div>
        <div style={{ display: 'flex', gap: 6, background: '#F1F5F9', borderRadius: 10, padding: 4 }}>
          {[{ id: 'billing', label: 'Subscription Billing' }, { id: 'paynow', label: 'Paynow Transactions' }].map(t => (
            <button key={t.id} onClick={() => setTab(t.id)} style={{ padding: '7px 14px', borderRadius: 7, border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', background: tab === t.id ? '#FFFFFF' : 'transparent', color: tab === t.id ? '#4F46E5' : '#64748B', boxShadow: tab === t.id ? '0 1px 4px rgba(15,23,42,0.08)' : 'none', transition: 'all 0.15s' }}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {sLoading ? <Spinner /> : stats && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 14, marginBottom: 24 }}>
            <KpiCard Icon={Wallet}     label="Total Revenue"  value={fmtMoney(stats.totals?.total_revenue)}  accent="#4F46E5" />
            <KpiCard Icon={TrendingUp} label="Month Revenue"  value={fmtMoney(stats.totals?.month_revenue)}  accent="#10B981" />
            <KpiCard Icon={CheckCircle} label="Completed"     value={fmt(stats.totals?.completed)}           accent="#10B981" />
            <KpiCard Icon={XCircle}    label="Failed"         value={fmt(stats.totals?.failed)}              accent="#EF4444" />
            <KpiCard Icon={Activity}   label="Processing"     value={fmt(stats.totals?.processing)}          accent="#3B82F6" />
            <KpiCard Icon={CreditCard} label="Total"          value={fmt(stats.totals?.total)}               accent="#64748B" />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 20, marginBottom: 24 }}>
            <SectionCard title="Daily Revenue (30 days)" Icon={BarChart2}>
              <div style={{ padding: '16px 20px' }}>
                <BarChart data={stats.daily} xKey="date" yKey="revenue" color="#4F46E5" height={110} />
              </div>
            </SectionCard>
            <SectionCard title="Revenue by Method" Icon={Wallet}>
              <div style={{ padding: '16px 20px' }}>
                {stats.by_method?.length ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {stats.by_method.map(m => (
                      <div key={m.method} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <StatusBadge label={PAY_METHOD_LABEL[m.method] || m.method} color={PAY_METHOD_COLOR[m.method] || '#94A3B8'} />
                        <span style={{ color: '#4F46E5', fontWeight: 700, fontSize: 14 }}>{fmtMoney(m.revenue)}</span>
                        <span style={{ color: '#64748B', fontSize: 12 }}>({fmt(m.count)} txn)</span>
                      </div>
                    ))}
                  </div>
                ) : <EmptyState Icon={Wallet} title="No data" />}
              </div>
            </SectionCard>
          </div>

          {stats.failed_companies?.length > 0 && (
            <div style={{ ...cardStyle, marginBottom: 24, borderColor: 'rgba(248,113,113,0.25)' }}>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid rgba(248,113,113,0.15)' }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: '#EF4444' }}>Companies with Failed Payments</span>
              </div>
              <div style={{ padding: '12px 20px', display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {stats.failed_companies.map(c => (
                  <div key={c.company_id} style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.2)', borderRadius: 9, padding: '8px 14px', fontSize: 12 }}>
                    <span style={{ color: '#0F172A', fontWeight: 600 }}>{c.company_name}</span>
                    <span style={{ color: '#EF4444', marginLeft: 8 }}>{fmt(c.failed_count)} failed</span>
                    <span style={{ color: '#64748B', marginLeft: 8 }}>{fmtMoney(c.failed_amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <div style={filterRow}>
        <select value={status} onChange={e => { setStatus(e.target.value); setPage(1) }} style={inputSm}>
          <option value="">All statuses</option>
          <option value="completed">Completed</option><option value="processing">Processing</option>
          <option value="failed">Failed</option><option value="pending">Pending</option>
        </select>
        <select value={method} onChange={e => { setMethod(e.target.value); setPage(1) }} style={inputSm}>
          <option value="">All methods</option>
          <option value="ecocash">EcoCash</option><option value="zipit">ZIPIT</option>
          <option value="visa">Visa</option><option value="mastercard">Mastercard</option>
        </select>
        <input placeholder="Search company…" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} style={{ ...inputSm, flex: '1 1 160px' }} />
        <button onClick={() => { loadPays(); loadStats() }} style={btnSecondary}><RefreshCw size={13} />Refresh</button>
      </div>

      {err && <ErrBox msg={err} />}
      {loading ? <Spinner /> : (
        <>
          <div style={{ ...cardStyle, overflowX: 'auto' }}>
            <table style={tbl}>
              <thead><tr>
                <th style={th}>Invoice</th><th style={th}>Company</th><th style={th}>Method</th>
                <th style={th}>Plan</th><th style={th}>Amount</th><th style={th}>Status</th>
                <th style={th}>Ref</th><th style={th}>Date</th>
              </tr></thead>
              <tbody>
                {pays.length === 0 ? (
                  <tr><td colSpan={8} style={{ ...td, textAlign: 'center', padding: 32, color: '#94A3B8' }}>No payments found</td></tr>
                ) : pays.map(p => (
                  <tr key={p.id}
                    onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                    onMouseLeave={e => e.currentTarget.style.background = ''}
                  >
                    <td style={{ ...td, fontFamily: 'monospace', fontSize: 12, color: '#0F172A' }}>{p.invoice_number || `#${p.invoice_id}`}</td>
                    <td style={{ ...td, fontWeight: 600, color: '#0F172A' }}>{p.company_name}</td>
                    <td style={td}><StatusBadge label={PAY_METHOD_LABEL[p.payment_method] || p.payment_method} color={PAY_METHOD_COLOR[p.payment_method] || '#94A3B8'} /></td>
                    <td style={td}>{p.plan ? <StatusBadge label={p.plan} color={PLAN_COLOR[p.plan] || '#94A3B8'} /> : '—'}</td>
                    <td style={{ ...td, fontWeight: 700, color: '#4F46E5' }}>{fmtMoney(p.amount)}</td>
                    <td style={td}><StatusBadge label={p.status} color={PAY_STATUS_COLOR[p.status] || '#94A3B8'} /></td>
                    <td style={{ ...td, fontSize: 11, fontFamily: 'monospace', color: '#64748B' }}>{p.gateway_reference || '—'}</td>
                    <td style={{ ...td, fontSize: 11, whiteSpace: 'nowrap' }}>{fmtDate(p.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && <Pagination page={page} total={totalPages} onChange={setPage} />}
        </>
      )}
    </div>
  )
}

/* ══════════════════════════════════════════════════════════
   PAYNOW TRANSACTIONS (general-purpose payment module)
   ══════════════════════════════════════════════════════════ */
const PNS_COLOR = { completed: '#10B981', processing: '#3B82F6', pending: '#F59E0B', failed: '#EF4444', cancelled: '#94A3B8' }

function SectionPaynowTransactions({ onBack }) {
  const [stats,   setStats]   = useState(null)
  const [txns,    setTxns]    = useState([])
  const [total,   setTotal]   = useState(0)
  const [page,    setPage]    = useState(1)
  const [status,  setStatus]  = useState('')
  const [email,   setEmail]   = useState('')
  const [loading, setLoading] = useState(true)
  const [sLoad,   setSLoad]   = useState(true)
  const [err,     setErr]     = useState(null)
  const LIMIT = 20

  const loadStats = useCallback(async () => {
    setSLoad(true)
    try { setStats(await apiFetch('/api/payments/paynow/admin/stats')) } catch {}
    finally { setSLoad(false) }
  }, [])

  const loadTxns = useCallback(async () => {
    setLoading(true); setErr(null)
    try {
      const p = new URLSearchParams({ page, limit: LIMIT })
      if (status) p.set('status', status)
      if (email)  p.set('email',  email)
      const d = await apiFetch(`/api/payments/paynow/admin/all?${p}`)
      setTxns(d.transactions || []); setTotal(d.total || 0)
    } catch (e) { setErr(e.message) }
    finally { setLoading(false) }
  }, [page, status, email])

  useEffect(() => { loadStats() }, [loadStats])
  useEffect(() => { loadTxns()  }, [loadTxns])

  const totalPages = Math.ceil(total / LIMIT) || 1

  const exportCsv = () => {
    if (!txns.length) return
    const cols = ['reference','amount','currency','customer_name','customer_email','status','payment_method','gateway_reference','created_at']
    const rows = [cols.join(','), ...txns.map(r => cols.map(c => JSON.stringify(r[c] ?? '')).join(','))]
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a'); a.href = url; a.download = 'paynow-transactions.csv'; a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 22, flexWrap: 'wrap' }}>
        <button onClick={onBack} style={{ ...btnSecondary, padding: '6px 12px', fontSize: 12 }}>← Back</button>
        <div>
          <h2 style={{ ...sH2, margin: 0 }}>Paynow Transactions</h2>
          <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>General-purpose payment records — all channels</p>
        </div>
      </div>

      {/* KPI cards */}
      {sLoad ? <Spinner /> : stats && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(140px,1fr))', gap: 12, marginBottom: 24 }}>
          <KpiCard Icon={Wallet}      label="Total Revenue"   value={fmtMoney(stats.totals?.total_revenue)} accent="#4F46E5" />
          <KpiCard Icon={TrendingUp}  label="Today Revenue"   value={fmtMoney(stats.totals?.today_revenue)} accent="#10B981" />
          <KpiCard Icon={CheckCircle} label="Successful"      value={fmt(stats.totals?.successful)}         accent="#10B981" />
          <KpiCard Icon={Clock}       label="Pending"         value={fmt(stats.totals?.pending)}            accent="#F59E0B" />
          <KpiCard Icon={XCircle}     label="Failed"          value={fmt(stats.totals?.failed)}             accent="#EF4444" />
          <KpiCard Icon={CreditCard}  label="Total"           value={fmt(stats.totals?.total)}              accent="#64748B" />
        </div>
      )}

      {/* Recent top-10 quick list */}
      {stats?.recent?.length > 0 && (
        <div style={{ ...cardStyle, marginBottom: 20 }}>
          <div style={{ padding: '12px 18px', borderBottom: '1px solid #E8EAED', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>Recent Transactions</span>
            <span style={{ fontSize: 11, color: '#94A3B8' }}>Last 10</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={tbl}>
              <thead><tr>
                <th style={th}>Reference</th><th style={th}>Customer</th><th style={th}>Amount</th>
                <th style={th}>Status</th><th style={th}>Date</th>
              </tr></thead>
              <tbody>
                {stats.recent.map(r => (
                  <tr key={r.id} onMouseEnter={e => e.currentTarget.style.background='#F7F8FA'} onMouseLeave={e => e.currentTarget.style.background=''}>
                    <td style={{ ...td, fontFamily: 'monospace', fontSize: 11, color: '#4F46E5' }}>{r.reference}</td>
                    <td style={{ ...td, fontSize: 12 }}><div style={{ fontWeight: 600, color: '#0F172A' }}>{r.customer_name}</div><div style={{ color: '#94A3B8', fontSize: 11 }}>{r.customer_email}</div></td>
                    <td style={{ ...td, fontWeight: 700, color: '#0F172A' }}>{fmtMoney(r.amount)}</td>
                    <td style={td}><StatusBadge label={r.status} color={PNS_COLOR[r.status] || '#94A3B8'} /></td>
                    <td style={{ ...td, fontSize: 11, whiteSpace: 'nowrap' }}>{fmtDateTime(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full paginated list */}
      <div style={filterRow}>
        <select value={status} onChange={e => { setStatus(e.target.value); setPage(1) }} style={inputSm}>
          <option value="">All statuses</option>
          <option value="completed">Completed</option>
          <option value="processing">Processing</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <input placeholder="Filter by email…" value={email} onChange={e => { setEmail(e.target.value); setPage(1) }} style={{ ...inputSm, flex: '1 1 160px' }} />
        <button onClick={() => { loadTxns(); loadStats() }} style={btnSecondary}><RefreshCw size={13} />Refresh</button>
        <button onClick={exportCsv} style={btnSecondary}>Export CSV</button>
      </div>

      {err && <ErrBox msg={err} />}
      {loading ? <Spinner /> : (
        <>
          <div style={{ ...cardStyle, overflowX: 'auto' }}>
            <table style={tbl}>
              <thead><tr>
                <th style={th}>Reference</th><th style={th}>Customer</th><th style={th}>Amount</th>
                <th style={th}>Status</th><th style={th}>Method</th><th style={th}>Gateway Ref</th><th style={th}>Date</th>
              </tr></thead>
              <tbody>
                {txns.length === 0 ? (
                  <tr><td colSpan={7} style={{ ...td, textAlign: 'center', padding: 36, color: '#94A3B8' }}>No transactions found</td></tr>
                ) : txns.map(r => (
                  <tr key={r.id} onMouseEnter={e => e.currentTarget.style.background='#F7F8FA'} onMouseLeave={e => e.currentTarget.style.background=''}>
                    <td style={{ ...td, fontFamily: 'monospace', fontSize: 11, color: '#4F46E5' }}>{r.reference}</td>
                    <td style={{ ...td, fontSize: 12 }}>
                      <div style={{ fontWeight: 600, color: '#0F172A' }}>{r.customer_name}</div>
                      <div style={{ color: '#94A3B8', fontSize: 11 }}>{r.customer_email}</div>
                    </td>
                    <td style={{ ...td, fontWeight: 700, color: '#4F46E5' }}>{fmtMoney(r.amount)}</td>
                    <td style={td}><StatusBadge label={r.status} color={PNS_COLOR[r.status] || '#94A3B8'} /></td>
                    <td style={{ ...td, fontSize: 12 }}>{r.payment_method || 'paynow'}</td>
                    <td style={{ ...td, fontSize: 11, fontFamily: 'monospace', color: '#64748B', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.gateway_reference || '—'}</td>
                    <td style={{ ...td, fontSize: 11, whiteSpace: 'nowrap' }}>{fmtDateTime(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && <Pagination page={page} total={totalPages} onChange={setPage} />}
        </>
      )}
    </div>
  )
}

/* ══════════════════════════════════════════════════════════
   AUDIT LOGS
   ══════════════════════════════════════════════════════════ */
function SectionLogs() {
  const [logs,    setLogs]    = useState([])
  const [total,   setTotal]   = useState(0)
  const [page,    setPage]    = useState(1)
  const [level,   setLevel]   = useState('')
  const [search,  setSearch]  = useState('')
  const [loading, setLoading] = useState(true)
  const LIMIT = 100

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ page, limit: LIMIT })
      if (level)  p.set('level', level)
      if (search) p.set('search', search)
      const d = await apiFetch(`${API}/logs?${p}`)
      setLogs(d.logs); setTotal(d.total)
    } catch {}
    finally { setLoading(false) }
  }, [page, level, search])

  useEffect(() => { load() }, [load])

  const totalPages = Math.ceil(total / LIMIT)

  return (
    <div>
      <div style={{ marginBottom: 22 }}>
        <h1 style={sH2}>Audit Logs <span style={{ fontSize: 16, color: '#64748B', fontWeight: 500 }}>({fmt(total)})</span></h1>
        <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>System activity and security audit trail</p>
      </div>

      <div style={filterRow}>
        <select value={level} onChange={e => { setLevel(e.target.value); setPage(1) }} style={inputSm}>
          <option value="">All levels</option>
          <option value="info">Info</option><option value="warn">Warn</option><option value="error">Error</option>
        </select>
        <input placeholder="Search actor or details…" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} style={{ ...inputSm, flex: '1 1 200px' }} />
        <button onClick={() => load()} style={btnSecondary}><RefreshCw size={13} />Refresh</button>
      </div>

      {loading ? <Spinner /> : (
        <>
          <div style={{ ...cardStyle, overflowX: 'auto' }}>
            <table style={tbl}>
              <thead><tr>
                <th style={th}>Time</th><th style={th}>Level</th><th style={th}>Action</th>
                <th style={th}>Entity</th><th style={th}>Actor</th><th style={th}>Details</th>
              </tr></thead>
              <tbody>
                {logs.map(l => (
                  <tr key={l.id}
                    onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                    onMouseLeave={e => e.currentTarget.style.background = ''}
                  >
                    <td style={{ ...td, fontSize: 11, whiteSpace: 'nowrap' }}>{fmtDateTime(l.created_at)}</td>
                    <td style={td}><StatusBadge label={l.level} color={LOG_LEVEL_COLOR[l.level] || '#94A3B8'} /></td>
                    <td style={{ ...td, fontFamily: 'monospace', fontSize: 12, color: '#0F172A' }}>{l.action}</td>
                    <td style={{ ...td, fontSize: 12 }}>{l.entity ? `${l.entity}#${l.entity_id}` : '—'}</td>
                    <td style={{ ...td, fontSize: 12 }}>{l.actor_name || '—'}</td>
                    <td style={{ ...td, fontSize: 12, color: '#64748B', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={l.details}>{l.details || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && <Pagination page={page} total={totalPages} onChange={setPage} />}
        </>
      )}
    </div>
  )
}

/* ══════════════════════════════════════════════════════════
   STUB SECTIONS
   ══════════════════════════════════════════════════════════ */
function StubSection({ title, subtitle, Icon: Ic, desc }) {
  return (
    <div>
      <div style={{ marginBottom: 28 }}>
        <h1 style={sH2}>{title}</h1>
        {subtitle && <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>{subtitle}</p>}
      </div>
      <div style={{ ...cardStyle, textAlign: 'center', padding: '72px 24px' }}>
        {Ic && <Ic size={48} color="#CBD5E1" strokeWidth={1.2} style={{ margin: '0 auto 20px', display: 'block' }} />}
        <div style={{ fontSize: 17, fontWeight: 700, color: '#94A3B8', marginBottom: 10 }}>{title}</div>
        <div style={{ fontSize: 14, color: '#CBD5E1', maxWidth: 400, margin: '0 auto', lineHeight: 1.65 }}>{desc}</div>
      </div>
    </div>
  )
}
function SectionBoeActivity() {
  return <StubSection title="BOE Activity" subtitle="Live feed of all submissions" Icon={FileText} desc="Real-time feed of BOE submissions across all companies. Filter by company, date range, and status. Coming soon." />
}
function SectionSupport() {
  return <StubSection title="Support" subtitle="User tickets and admin notes" Icon={HelpCircle} desc="User support requests, admin notes, and escalation management. Coming soon." />
}

/* ══════════════════════════════════════════════════════════
   SECTIONS CONFIG
   ══════════════════════════════════════════════════════════ */
/* ══════════════════════════════════════════════════════════
   ACTIVITY CENTER (embedded)
   ══════════════════════════════════════════════════════════ */
function SectionActivityCenter() {
  return <ActivityCenter />
}

function SectionExecutive() {
  return <ExecutiveDashboard />
}

function SectionReviews() {
  return <ReviewCenter />
}

/* Shown on every SuperAdmin screen when the usage-limit check has been failing open. */
function UsageFailOpenBanner() {
  const [s, setS] = useState(null)
  useEffect(() => {
    let alive = true
    const load = () => apiFetch('/api/admin/usage-fail-open').then(d => { if (alive) setS(d) }).catch(() => {})
    load(); const t = setInterval(load, 60000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  if (!s || (!s.alert_active && !s.last_hour)) return null
  const alert = s.alert_active
  return (
    <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, fontSize: 13.5, lineHeight: 1.5,
      background: alert ? '#FEF2F2' : '#FFFBEB', border: `1px solid ${alert ? '#FCA5A5' : '#FCD34D'}`, color: alert ? '#991B1B' : '#92400E' }}>
      <b>{alert ? 'Alert: usage limits are not being verified.' : 'Usage check unavailable recently.'}</b>{' '}
      {s.last_hour} save{s.last_hour === 1 ? '' : 's'} in the last hour went through without a monthly-limit check because the database was unavailable
      {s.totals.blocked ? `; ${s.totals.blocked} blocked after reaching the per-company cap of ${s.config.max_per_company_hour}/hour` : ''}.
      {' '}Check the database. Details are in the server log (<code>[USAGE_FAIL_OPEN]</code>) and the audit log (<code>USAGE_FAIL_OPEN</code>).
    </div>
  )
}

function SectionShadow() {
  return <ShadowDashboard />
}

function SectionInvoiceAnalytics() {
  return <InvoiceAnalytics />
}

/* ══════════════════════════════════════════════════════════
   FINANCIAL INTELLIGENCE — RBZ Exchange Rate Engine
   ══════════════════════════════════════════════════════════ */

const FI_API = '/api/intelligence/rbz'

const CURRENCY_META = {
  USD: { label: 'US Dollar',        flag: '🇺🇸', accent: '#10B981' },
  ZAR: { label: 'SA Rand',          flag: '🇿🇦', accent: '#3B82F6' },
  GBP: { label: 'British Pound',    flag: '🇬🇧', accent: '#8B5CF6' },
  EUR: { label: 'Euro',             flag: '🇪🇺', accent: '#F59E0B' },
  BWP: { label: 'Botswana Pula',    flag: '🇧🇼', accent: '#EF4444' },
  JPY: { label: 'Japanese Yen',     flag: '🇯🇵', accent: '#64748B' },
  CNY: { label: 'Chinese Yuan',     flag: '🇨🇳', accent: '#EF4444' },
  AUD: { label: 'Australian Dollar',flag: '🇦🇺', accent: '#F97316' },
}

const PRIMARY_CURRENCIES = ['USD', 'ZAR', 'GBP', 'EUR', 'BWP']

function RateCard({ rate, loading }) {
  const meta   = CURRENCY_META[rate?.currency] || { label: rate?.currency, flag: '💱', accent: '#64748B' }
  const accent = meta.accent
  const mid    = rate ? Number(rate.mid_rate).toFixed(4)  : '—'
  const buy    = rate ? Number(rate.buy_rate).toFixed(4)  : '—'
  const sell   = rate ? Number(rate.sell_rate).toFixed(4) : '—'
  const date   = rate?.effective_date ? new Date(rate.effective_date).toLocaleDateString() : '—'

  return (
    <div style={{
      background: '#FFFFFF',
      border: `1px solid #E8EAED`,
      borderRadius: 20,
      padding: '22px 24px',
      position: 'relative',
      overflow: 'hidden',
      transition: 'border-color 0.2s, transform 0.15s, box-shadow 0.15s',
      cursor: 'default',
    }}
      onMouseEnter={e => {
        e.currentTarget.style.borderColor = accent + '55'
        e.currentTarget.style.transform   = 'translateY(-2px)'
        e.currentTarget.style.boxShadow   = `0 8px 32px ${accent}18`
      }}
      onMouseLeave={e => {
        e.currentTarget.style.borderColor = '#E8EAED'
        e.currentTarget.style.transform   = 'translateY(0)'
        e.currentTarget.style.boxShadow   = 'none'
      }}
    >
      {/* Glow orb */}
      <div style={{ position: 'absolute', top: -32, right: -32, width: 96, height: 96, borderRadius: '50%', background: accent + '14', filter: 'blur(24px)', pointerEvents: 'none' }} />

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 24, lineHeight: 1 }}>{meta.flag}</span>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              {rate?.currency || '—'}
            </div>
            <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 1 }}>{meta.label}</div>
          </div>
        </div>
        <div style={{
          background: accent + '12', border: `1px solid ${accent}28`,
          borderRadius: 8, padding: '3px 9px',
          fontSize: 10, fontWeight: 700, color: accent, letterSpacing: '0.04em',
        }}>
          ZWG
        </div>
      </div>

      {/* Mid-rate hero */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 11, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4 }}>
          Mid Rate
        </div>
        {loading ? (
          <div style={{ height: 36, background: '#F1F5F9', borderRadius: 8, animation: 'sa-pulse 1.4s ease-in-out infinite' }} />
        ) : (
          <div style={{ fontSize: 30, fontWeight: 800, color: accent, letterSpacing: '-0.03em', lineHeight: 1 }}>
            {mid}
          </div>
        )}
      </div>

      {/* Buy / Sell row */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
        {[['Buy', buy, '#10B981'], ['Sell', sell, '#EF4444']].map(([label, val, col]) => (
          <div key={label} style={{ background: col + '08', borderRadius: 10, padding: '8px 10px', border: `1px solid ${col}18` }}>
            <div style={{ fontSize: 10, color: col, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>{label}</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>{val}</div>
          </div>
        ))}
      </div>

      {/* Date */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#94A3B8' }}>
        <Clock size={11} />
        Effective {date}
      </div>
    </div>
  )
}

function SyncStatusBadge({ status }) {
  const map = {
    success: { color: '#10B981', bg: 'rgba(16,185,129,0.08)', border: 'rgba(16,185,129,0.2)', label: 'Synced' },
    skipped: { color: '#3B82F6', bg: 'rgba(59,130,246,0.08)', border: 'rgba(59,130,246,0.2)', label: 'Up to date' },
    warning: { color: '#F59E0B', bg: 'rgba(245,158,11,0.08)',  border: 'rgba(245,158,11,0.2)',  label: 'Warning' },
    error:   { color: '#EF4444', bg: 'rgba(239,68,68,0.08)',   border: 'rgba(239,68,68,0.2)',   label: 'Error' },
    running: { color: '#8B5CF6', bg: 'rgba(139,92,246,0.08)',  border: 'rgba(139,92,246,0.2)',  label: 'Syncing…' },
    pending: { color: '#94A3B8', bg: 'rgba(148,163,184,0.08)', border: 'rgba(148,163,184,0.2)', label: 'Pending' },
    partial: { color: '#F59E0B', bg: 'rgba(245,158,11,0.08)',  border: 'rgba(245,158,11,0.2)',  label: 'Partial' },
  }
  const s = map[status] || map.pending
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      background: s.bg, border: `1px solid ${s.border}`,
      borderRadius: 20, padding: '4px 10px',
      fontSize: 11, fontWeight: 700, color: s.color,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: s.color }} />
      {s.label}
    </span>
  )
}

function SectionFinancialIntelligence() {
  const [rates,     setRates]     = useState([])
  const [status,    setStatus]    = useState(null)
  const [loading,   setLoading]   = useState(true)
  const [syncing,   setSyncing]   = useState(false)
  const [syncMsg,   setSyncMsg]   = useState(null)
  const [error,     setError]     = useState(null)
  const [viewAll,   setViewAll]   = useState(false)
  const [histCcy,   setHistCcy]   = useState('USD')
  const [history,   setHistory]   = useState([])
  const [histLoading, setHistLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [rData, sData] = await Promise.all([
        apiFetch(`${FI_API}/latest`),
        apiFetch(`${FI_API}/status`),
      ])
      setRates(rData.rates  || [])
      setStatus(sData)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const loadHistory = useCallback(async (ccy) => {
    setHistLoading(true)
    try {
      const d = await apiFetch(`${FI_API}/history?currency=${ccy}&limit=30`)
      setHistory(d.rates || [])
    } catch (_) { setHistory([]) }
    finally { setHistLoading(false) }
  }, [])

  useEffect(() => {
    if (viewAll) loadHistory(histCcy)
  }, [viewAll, histCcy, loadHistory])

  async function handleSync() {
    setSyncing(true)
    setSyncMsg(null)
    try {
      const r = await apiFetch(`${FI_API}/sync`, { method: 'POST' })
      setSyncMsg({ ok: true, text: r.message })
      await load()
    } catch (err) {
      setSyncMsg({ ok: false, text: err.message })
    } finally {
      setSyncing(false)
    }
  }

  const primaryRates = PRIMARY_CURRENCIES.map(c => rates.find(r => r.currency === c) || null)
  const otherRates   = rates.filter(r => !PRIMARY_CURRENCIES.includes(r.currency))

  return (
    <div style={{ padding: '28px 32px', maxWidth: 1200, fontFamily: "'Inter', -apple-system, sans-serif" }}>

      {/* ── Page header ─────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 28, gap: 16, flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: 'rgba(79,70,229,0.08)', border: '1px solid rgba(79,70,229,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <DollarSign size={20} color="#4F46E5" strokeWidth={1.8} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
                Financial Intelligence
              </h1>
              <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
                Reserve Bank of Zimbabwe · Live Exchange Rates
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {status && <SyncStatusBadge status={status.sync_status} />}
          <button
            onClick={handleSync}
            disabled={syncing}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: syncing ? '#F1F5F9' : 'linear-gradient(135deg,#4F46E5,#7C3AED)',
              border: 'none', borderRadius: 10, padding: '9px 18px',
              fontSize: 13, fontWeight: 700,
              color: syncing ? '#94A3B8' : '#FFFFFF',
              cursor: syncing ? 'not-allowed' : 'pointer',
              transition: 'all 0.18s',
            }}
            onMouseEnter={e => { if (!syncing) e.currentTarget.style.filter = 'brightness(1.08)' }}
            onMouseLeave={e => { e.currentTarget.style.filter = 'brightness(1)' }}
          >
            <RefreshCw size={13} style={{ animation: syncing ? 'sa-spin 0.8s linear infinite' : 'none' }} />
            {syncing ? 'Syncing…' : 'Sync Now'}
          </button>
          <button onClick={load} style={btnSecondary} title="Refresh">
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {/* ── Sync message ────────────────────────────────── */}
      {syncMsg && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10,
          padding: '12px 16px', borderRadius: 12, marginBottom: 20,
          background:    syncMsg.ok ? 'rgba(16,185,129,0.06)'  : 'rgba(239,68,68,0.06)',
          border: `1px solid ${syncMsg.ok ? 'rgba(16,185,129,0.2)' : 'rgba(239,68,68,0.2)'}`,
          color: syncMsg.ok ? '#10B981' : '#EF4444',
          fontSize: 13, fontWeight: 600,
        }}>
          {syncMsg.ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
          {syncMsg.text}
        </div>
      )}

      {/* ── Error ───────────────────────────────────────── */}
      {error && <ErrBox msg={error} />}

      {/* ── Engine status bar ───────────────────────────── */}
      {status && (
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: 8,
          background: '#F7F8FA', border: '1px solid #E8EAED',
          borderRadius: 14, padding: '12px 18px', marginBottom: 28,
          fontSize: 12, color: '#64748B',
        }}>
          {[
            ['Rows in DB',       status.total_rows],
            ['Latest Date',      status.latest_date || '—'],
            ['Last Sync',        status.last_sync ? new Date(status.last_sync).toLocaleString() : 'Never'],
            ['Next Run',         status.next_run_at ? new Date(status.next_run_at).toLocaleTimeString() : '—'],
            ['Today',            status.current_date],
          ].map(([k, v]) => (
            <div key={k} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '3px 10px', background: '#FFFFFF', borderRadius: 8, border: '1px solid #E8EAED' }}>
              <span style={{ color: '#94A3B8' }}>{k}:</span>
              <span style={{ fontWeight: 600, color: '#0F172A' }}>{String(v)}</span>
            </div>
          ))}
        </div>
      )}

      {/* ── Primary currency cards ───────────────────────── */}
      <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>
          Primary Currencies · ZWG
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 16 }}>
          {primaryRates.map((rate, i) => (
            <RateCard
              key={PRIMARY_CURRENCIES[i]}
              rate={rate}
              loading={loading}
            />
          ))}
        </div>
      </div>

      {/* ── Other currencies ────────────────────────────── */}
      {otherRates.length > 0 && (
        <div style={{ marginTop: 24, marginBottom: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>
            Additional Currencies
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 16 }}>
            {otherRates.map(rate => (
              <RateCard key={rate.currency} rate={rate} loading={false} />
            ))}
          </div>
        </div>
      )}

      {/* ── No data state ────────────────────────────────── */}
      {!loading && rates.length === 0 && !error && (
        <div style={{ textAlign: 'center', padding: '56px 24px' }}>
          <DollarSign size={40} color="#CBD5E1" style={{ margin: '0 auto 16px', display: 'block' }} />
          <div style={{ fontSize: 16, fontWeight: 700, color: '#64748B', marginBottom: 8 }}>
            No rates in database yet
          </div>
          <div style={{ fontSize: 13, color: '#94A3B8', marginBottom: 24 }}>
            Click "Sync Now" to fetch today's rates from the Reserve Bank of Zimbabwe.
          </div>
          <button onClick={handleSync} disabled={syncing} style={{
            background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', border: 'none',
            borderRadius: 10, padding: '10px 22px',
            fontSize: 13, fontWeight: 700, color: '#FFFFFF',
            cursor: syncing ? 'not-allowed' : 'pointer',
            display: 'inline-flex', alignItems: 'center', gap: 6,
          }}>
            <RefreshCw size={13} />
            {syncing ? 'Syncing…' : 'Fetch Rates Now'}
          </button>
        </div>
      )}

      {/* ── Historical rates panel ───────────────────────── */}
      <div style={{ marginTop: 32 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Historical Rates (Last 30 Days)
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {PRIMARY_CURRENCIES.map(c => (
              <button key={c} onClick={() => { setHistCcy(c); setViewAll(true) }}
                style={{
                  padding: '4px 10px', borderRadius: 7, border: '1px solid',
                  fontSize: 11, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s',
                  background:   histCcy === c && viewAll ? 'rgba(79,70,229,0.08)' : '#FFFFFF',
                  borderColor:  histCcy === c && viewAll ? 'rgba(79,70,229,0.3)'  : '#E8EAED',
                  color:        histCcy === c && viewAll ? '#4F46E5'               : '#64748B',
                }}>
                {c}
              </button>
            ))}
          </div>
        </div>

        {viewAll && (
          <div style={{ background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 16, overflow: 'hidden' }}>
            {histLoading ? <Spinner /> : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: '#F7F8FA', borderBottom: '1px solid #E8EAED' }}>
                    {['Date', 'Currency', 'Buy (ZWG)', 'Mid (ZWG)', 'Sell (ZWG)', 'Source'].map(h => (
                      <th key={h} style={{ textAlign: 'left', padding: '10px 16px', fontSize: 11, fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {history.map((r, i) => (
                    <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9', background: i % 2 === 0 ? '#FFFFFF' : '#FAFAFF' }}>
                      <td style={{ padding: '10px 16px', fontSize: 13, color: '#0F172A', fontWeight: 600 }}>{new Date(r.effective_date).toLocaleDateString()}</td>
                      <td style={{ padding: '10px 16px' }}>
                        <span style={{ ...CURRENCY_META[r.currency] ? { color: CURRENCY_META[r.currency].accent, fontWeight: 700, fontSize: 12 } : { fontSize: 12, color: '#64748B' } }}>
                          {CURRENCY_META[r.currency]?.flag} {r.currency}
                        </span>
                      </td>
                      <td style={{ padding: '10px 16px', fontSize: 13, color: '#10B981', fontFamily: 'monospace' }}>{Number(r.buy_rate).toFixed(4)}</td>
                      <td style={{ padding: '10px 16px', fontSize: 13, color: '#4F46E5', fontFamily: 'monospace', fontWeight: 700 }}>{Number(r.mid_rate).toFixed(4)}</td>
                      <td style={{ padding: '10px 16px', fontSize: 13, color: '#EF4444', fontFamily: 'monospace' }}>{Number(r.sell_rate).toFixed(4)}</td>
                      <td style={{ padding: '10px 16px', fontSize: 11, color: '#94A3B8', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.source || '—'}</td>
                    </tr>
                  ))}
                  {history.length === 0 && (
                    <tr><td colSpan={6} style={{ padding: 32, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>No history for {histCcy} yet</td></tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}

        {!viewAll && (
          <button onClick={() => setViewAll(true)} style={{ ...btnSecondary, fontSize: 12 }}>
            Show historical rates
          </button>
        )}
      </div>

      {/* ── Integration note ─────────────────────────────── */}
      <div style={{ marginTop: 32, padding: '16px 20px', background: 'rgba(79,70,229,0.04)', border: '1px solid rgba(79,70,229,0.12)', borderRadius: 14 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#4F46E5', marginBottom: 4 }}>
          Future Integration Points
        </div>
        <div style={{ fontSize: 12, color: '#64748B', lineHeight: 1.7 }}>
          These rates are available to BOE calculations, customs valuation, duty estimation, VAT computation,
          and audit reports via <code style={{ background: '#F1F5F9', padding: '1px 5px', borderRadius: 4, fontSize: 11 }}>rbzService.getLatestRate('USD')</code> or the REST API at <code style={{ background: '#F1F5F9', padding: '1px 5px', borderRadius: 4, fontSize: 11 }}>/api/intelligence/rbz/USD</code>.
        </div>
      </div>
    </div>
  )
}

const SECTIONS = [
  { id: 'dashboard',       label: 'Dashboard',        Icon: LayoutDashboard },
  { id: 'analytics',       label: 'Analytics',         Icon: BarChart2       },
  { id: 'users',           label: 'Users',             Icon: Users           },
  { id: 'companies',       label: 'Companies',         Icon: Building2       },
  { id: 'subscriptions',   label: 'Subscriptions',     Icon: CreditCard      },
  { id: 'payments',        label: 'Payments',          Icon: Wallet          },
  { id: 'boe_activity',    label: 'BOE Activity',      Icon: FileText        },
  { id: 'activity_center', label: 'Activity Center',   Icon: Activity        },
  { id: 'executive',        label: 'Executive Intel',   Icon: TrendingUp      },
  { id: 'reviews',          label: 'HS Reviews',        Icon: CheckCircle     },
  { id: 'shadow',           label: 'Shadow Analytics',  Icon: Database        },
  { id: 'invoice_analytics', label: 'Invoice Analytics', Icon: TrendingUp      },
  { id: 'audit_logs',           label: 'Audit Logs',           Icon: Shield        },
  { id: 'customs_intelligence', label: 'Customs Intelligence', Icon: Brain         },
  { id: 'financial_intel',      label: 'Financial Intel',      Icon: DollarSign    },
  { id: 'public_site',          label: 'Public Site',          Icon: Globe         },
  { id: 'asycuda_tax_codes',    label: 'ASYCUDA Tax Codes',    Icon: Database      },
  { id: 'learning_engine',      label: 'Learning Engine',      Icon: Brain         },
  { id: 'welcome_messages',     label: 'Welcome Messages',     Icon: Gift          },
  { id: 'email_campaigns',      label: 'Email Campaigns',      Icon: Mail          },
  { id: 'settings',             label: 'System Settings',      Icon: Settings      },
  { id: 'support',              label: 'Support',              Icon: HelpCircle    },
]

/* ══════════════════════════════════════════════════════════
   ROOT SUPER ADMIN
   ══════════════════════════════════════════════════════════ */
export default function SuperAdmin({ onNavigate }) {
  const { user } = useAuth()
  const [section,    setSection]    = useState('dashboard')
  const [collapsed,  setCollapsed]  = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchVal,  setSearchVal]  = useState('')
  const isMobile = useIsMobile()

  const sidebarW = isMobile ? 0 : (collapsed ? 64 : 240)

  function goSection(id) { setSection(id); setDrawerOpen(false) }

  if (user?.role !== 'super_admin') {
    return (
      <div style={{ minHeight: '100vh', background: '#F7F8FA', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter', sans-serif" }}>
        <div style={{ textAlign: 'center' }}>
          <Shield size={48} color="#CBD5E1" style={{ margin: '0 auto 16px', display: 'block' }} />
          <div style={{ fontSize: 20, fontWeight: 700, color: '#EF4444', marginBottom: 8 }}>Access Denied</div>
          <div style={{ fontSize: 14, color: '#64748B', marginBottom: 24 }}>Super Admin access required</div>
          <button onClick={() => onNavigate('home')} style={btnSecondary}><Home size={14} />Go Home</button>
        </div>
      </div>
    )
  }

  /* ── Sidebar inner content (shared between desktop + mobile drawer) ── */
  const SidebarInner = () => (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Logo + collapse */}
      <div style={{ padding: collapsed && !isMobile ? '20px 0 16px' : '20px 16px 16px', borderBottom: '1px solid #E8EAED', display: 'flex', alignItems: 'center', justifyContent: collapsed && !isMobile ? 'center' : 'space-between', gap: 10 }}>
        {(!collapsed || isMobile) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            
            {/* Updated Admin Logo Badge (30x30) */}
            <div style={{ 
              width: 30, 
              height: 30, 
              borderRadius: 8, 
              background: '#ffffff', // Changed from purple gradient to white to match your logo
              display: 'flex', 
              alignItems: 'center', 
              justify: 'center', 
              flexShrink: 0,
              overflow: 'hidden' // Keeps your logo crisp inside the 8px border radius
            }}>
              <img 
                src="/media/lunaraeai_logo.png" 
                alt="Lunarae AI Logo" 
                style={{ 
                  width: '100%', 
                  height: '100%', 
                  objectFit: 'cover' 
                }} 
              />
            </div>

            <div>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#4F46E5', letterSpacing: '0.02em' }}>Admin</div>
              <div style={{ fontSize: 10, color: '#64748B' }}>Super Admin Portal</div>
            </div>
          </div>
        )}
        {collapsed && !isMobile && (
          <div style={{ 
            width: 30, 
            height: 30, 
            borderRadius: 8, 
            background: '#ffffff', // Swapped from purple gradient to white to match your logo
            display: 'flex', 
            alignItems: 'center', 
            justify: 'center',
            overflow: 'hidden' // Masks the square image to fit perfectly inside the 8px corners
          }}>
            <img 
              src="/media/lunaraeai_logo.png" 
              alt="Lunarae AI Logo" 
              style={{ 
                width: '100%', 
                height: '100%', 
                objectFit: 'cover' 
              }} 
            />
          </div>
        )}
        {!isMobile && (
          <button onClick={() => setCollapsed(c => !c)} style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', padding: 4, display: 'flex', flexShrink: 0, borderRadius: 6 }}>
            <ChevronLeft size={16} style={{ transform: collapsed ? 'rotate(180deg)' : 'none', transition: 'transform 0.3s' }} />
          </button>
        )}
        {isMobile && (
          <button onClick={() => setDrawerOpen(false)} style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: 4 }}>
            <X size={18} />
          </button>
        )}
      </div>

      {/* Nav links */}
      <nav style={{ flex: 1, padding: '10px 8px', overflowY: 'auto' }}>
        {!collapsed || isMobile ? (
          <div style={{ fontSize: 10, color: '#CBD5E1', textTransform: 'uppercase', letterSpacing: '0.12em', fontWeight: 700, padding: '4px 8px 8px', marginTop: 4 }}>Navigation</div>
        ) : null}

        {SECTIONS.map(s => {
          const active = section === s.id
          return (
            <button
              key={s.id}
              onClick={() => goSection(s.id)}
              title={collapsed && !isMobile ? s.label : undefined}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%',
                background: active ? 'rgba(79,70,229,0.07)' : 'transparent',
                border: `1px solid ${active ? 'rgba(79,70,229,0.2)' : 'transparent'}`,
                borderRadius: 10, padding: collapsed && !isMobile ? '10px 0' : '9px 11px',
                marginBottom: 2, cursor: 'pointer', textAlign: 'left',
                color: active ? '#4F46E5' : '#64748B',
                fontSize: 13, fontWeight: active ? 700 : 400,
                transition: 'all 0.15s',
                justifyContent: collapsed && !isMobile ? 'center' : 'flex-start',
              }}
              onMouseEnter={e => { if (!active) e.currentTarget.style.background = '#F7F8FA' }}
              onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}
            >
              <s.Icon size={16} strokeWidth={active ? 2 : 1.6} style={{ flexShrink: 0 }} />
              {(!collapsed || isMobile) && s.label}
              {(!collapsed || isMobile) && active && <ArrowRight size={12} style={{ marginLeft: 'auto', opacity: 0.6 }} />}
            </button>
          )
        })}
      </nav>

      {/* Footer */}
      <div style={{ padding: '10px 8px 14px', borderTop: '1px solid #E8EAED' }}>
        <a href="#" onClick={e => e.preventDefault()} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: collapsed && !isMobile ? '9px 0' : '9px 11px', borderRadius: 10, color: '#94A3B8', fontSize: 12, textDecoration: 'none', transition: 'color 0.15s', justifyContent: collapsed && !isMobile ? 'center' : 'flex-start', marginBottom: 2 }}
          onMouseEnter={e => e.currentTarget.style.color = '#64748B'}
          onMouseLeave={e => e.currentTarget.style.color = '#94A3B8'}
        >
          <ExternalLink size={14} strokeWidth={1.6} />
          {(!collapsed || isMobile) && 'Documentation'}
        </a>
        <button onClick={() => onNavigate('home')} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: collapsed && !isMobile ? '9px 0' : '9px 11px', background: 'none', border: 'none', borderRadius: 10, color: '#94A3B8', fontSize: 12, cursor: 'pointer', transition: 'color 0.15s', justifyContent: collapsed && !isMobile ? 'center' : 'flex-start' }}
          onMouseEnter={e => e.currentTarget.style.color = '#64748B'}
          onMouseLeave={e => e.currentTarget.style.color = '#94A3B8'}
        >
          <LogOut size={14} strokeWidth={1.6} />
          {(!collapsed || isMobile) && 'Back to Lunarae'}
        </button>
      </div>
    </div>
  )

  const currentSection = SECTIONS.find(s => s.id === section)

  return (
    <>
      <style>{`
        @keyframes sa-spin { to { transform: rotate(360deg) } }
        * { box-sizing: border-box; }
      `}</style>

      <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: '#F7F8FA', fontFamily: "'Inter', -apple-system, sans-serif", color: '#0F172A' }}>

        {/* ── Desktop Sidebar ── */}
        {!isMobile && (
          <aside style={{
            width: sidebarW, flexShrink: 0,
            background: '#FFFFFF',
            borderRight: '1px solid #E8EAED',
            height: '100vh', overflowY: 'auto', overflowX: 'hidden',
            transition: 'width 0.28s cubic-bezier(0.22,1,0.36,1)',
          }}>
            <SidebarInner />
          </aside>
        )}

        {/* ── Mobile Drawer Overlay ── */}
        {isMobile && drawerOpen && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 700, background: 'rgba(15,23,42,0.4)', backdropFilter: 'blur(4px)' }} onClick={() => setDrawerOpen(false)} />
        )}

        {/* ── Mobile Drawer Panel ── */}
        {isMobile && (
          <div style={{
            position: 'fixed', top: 0, left: 0, bottom: 0, zIndex: 800, width: 260,
            background: '#FFFFFF', borderRight: '1px solid #E8EAED',
            transform: drawerOpen ? 'translateX(0)' : 'translateX(-100%)',
            transition: 'transform 0.3s cubic-bezier(0.22,1,0.36,1)',
            boxShadow: drawerOpen ? '8px 0 40px rgba(0,0,0,0.6)' : 'none',
          }}>
            <SidebarInner />
          </div>
        )}

        {/* ── Right Column: Header + Content ── */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>

          {/* Admin Header */}
          <header style={{
            height: 56, flexShrink: 0,
            background: '#FFFFFF',
            borderBottom: '1px solid #E8EAED',
            display: 'flex', alignItems: 'center', gap: 12,
            padding: '0 20px',
            backdropFilter: 'blur(16px)',
            position: 'sticky', top: 0, zIndex: 100,
          }}>
            {/* Mobile hamburger */}
            {isMobile && (
              <button onClick={() => setDrawerOpen(true)} style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: '4px 6px', display: 'flex', flexShrink: 0 }}>
                <Menu size={20} />
              </button>
            )}

            {/* Page title */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              {currentSection?.Icon && <currentSection.Icon size={16} color="#4F46E5" strokeWidth={1.8} />}
              <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A', letterSpacing: '-0.01em' }}>
                {currentSection?.label || 'Admin'}
              </span>
            </div>

            {/* Search bar */}
            <div style={{ flex: 1, maxWidth: 400, display: 'flex', alignItems: 'center', gap: 8, background: '#F7F8FA', border: '1px solid #E8EAED', borderRadius: 10, padding: '0 12px', height: 36 }}>
              <Search size={14} color="#94A3B8" strokeWidth={1.8} />
              <input
                value={searchVal}
                onChange={e => setSearchVal(e.target.value)}
                placeholder="Search…"
                style={{ flex: 1, background: 'none', border: 'none', outline: 'none', fontSize: 13, color: '#0F172A', fontFamily: 'inherit' }}
              />
            </div>

            <div style={{ flex: 1 }} />

            {/* Bell */}
            <button style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: 6, display: 'flex', borderRadius: 8, transition: 'color 0.15s' }}
              onMouseEnter={e => e.currentTarget.style.color = '#64748B'}
              onMouseLeave={e => e.currentTarget.style.color = '#64748B'}
            >
              <Bell size={17} strokeWidth={1.8} />
            </button>

            {/* User pill */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(79,70,229,0.06)', border: '1px solid rgba(79,70,229,0.15)', borderRadius: 20, padding: '5px 12px 5px 5px', cursor: 'default' }}>
              <div style={{ width: 26, height: 26, borderRadius: '50%', background: 'rgba(79,70,229,0.1)', border: '1px solid rgba(79,70,229,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: '#4F46E5', flexShrink: 0 }}>
                {(user?.full_name || 'A')[0].toUpperCase()}
              </div>
              {!isMobile && <span style={{ fontSize: 13, color: '#4F46E5', fontWeight: 600 }}>{user?.full_name?.split(' ')[0]}</span>}
            </div>
          </header>

          {/* Page content */}
          <main style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: isMobile ? '20px 16px 48px' : '28px 32px 48px' }}>
            <UsageFailOpenBanner />
            {section === 'dashboard'       && <SectionDashboard goSection={goSection} />}
            {section === 'analytics'       && <SectionAnalytics />}
            {section === 'users'           && <SectionUsers />}
            {section === 'companies'       && <SectionCompanies />}
            {section === 'subscriptions'   && <SectionSubscriptions />}
            {section === 'payments'        && <SectionPayments />}
            {section === 'boe_activity'    && <SectionBoeActivity />}
            {section === 'activity_center' && <SectionActivityCenter />}
            {section === 'executive'       && <SectionExecutive />}
            {section === 'reviews'         && <SectionReviews />}
            {section === 'shadow'            && <SectionShadow />}
            {section === 'invoice_analytics' && <SectionInvoiceAnalytics />}
            {section === 'audit_logs'            && <SectionLogs />}
            {section === 'customs_intelligence'  && <CustomsIntelligenceAdmin />}
            {section === 'financial_intel'       && <SectionFinancialIntelligence />}
            {section === 'public_site'           && <SiteContentEditor />}
            {section === 'asycuda_tax_codes'     && <AsycudaTaxCodesEditor />}
            {section === 'learning_engine'       && <LearningEngineAdmin />}
            {section === 'welcome_messages'      && <WelcomeOutreachAdmin />}
            {section === 'email_campaigns'       && <EmailCampaignsAdmin />}
            {section === 'settings'              && <SystemSettingsAdmin />}
            {section === 'support'               && <SectionSupport />}
          </main>
        </div>
      </div>
    </>
  )
}
