import { useState, useEffect } from 'react'
import { LayoutDashboard, Eye, Brain, FileText, Calculator, FileCheck, Shield, BookOpen, BarChart2, ChevronRight, Activity, MessageSquare, Database } from 'lucide-react'
import LearningCenter      from '../learning/LearningCenter.jsx'
import SIUpdates           from '../si/SIUpdates.jsx'
import TariffManager       from '../tariff/TariffManager.jsx'
import LicenceRules        from '../licence/LicenceRules.jsx'
import CBCARules           from '../cbca/CBCARules.jsx'
import KnowledgeBase       from '../knowledge/KnowledgeBase.jsx'
import TrainingAudit       from '../audit/TrainingAudit.jsx'
import KnowledgeTimeline   from '../timeline/KnowledgeTimeline.jsx'
import AskLunarae          from '../assistant/AskLunarae.jsx'
import IntelligenceHealth  from './IntelligenceHealth.jsx'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd',
}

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

const NAV = [
  { id: 'overview',   label: 'Overview',           Icon: LayoutDashboard },
  { id: 'hs_review',  label: 'HS Reviews',          Icon: Eye },
  { id: 'learning',   label: 'Learning Center',     Icon: Brain },
  { id: 'si',         label: 'SI Updates',          Icon: FileText },
  { id: 'tariff',     label: 'Tariff Manager',      Icon: Calculator },
  { id: 'licence',    label: 'Licence Rules',       Icon: FileCheck },
  { id: 'cbca',       label: 'CBCA Rules',          Icon: Shield },
  { id: 'knowledge',  label: 'Knowledge Base',      Icon: BookOpen },
  { id: 'audit',      label: 'AI Training Audit',   Icon: BarChart2 },
  { id: 'timeline',   label: 'Knowledge Timeline',  Icon: Activity },
  { id: 'assistant',  label: 'Ask Lunarae',         Icon: MessageSquare },
  { id: 'health',     label: 'DB Health',           Icon: Database },
]

function KpiCard({ label, value, color }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: '18px 22px', flex: '1 1 160px', minWidth: 150 }}>
      <div style={{ fontSize: 11, color: C.sub, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 800, color: color || C.gold }}>{value ?? '—'}</div>
    </div>
  )
}

function OverviewSection() {
  const [kpis, setKpis] = useState({})
  useEffect(() => {
    Promise.allSettled([
      apiFetch('/api/customs/intelligence/knowledge/stats'),
      apiFetch('/api/customs/intelligence/si/active'),
      apiFetch('/api/customs/intelligence/learning/stats'),
      apiFetch('/api/customs/intelligence/tariff?status=active&limit=1'),
      apiFetch('/api/customs/intelligence/audit/summary'),
    ]).then(([kd, si, lc, tr, au]) => {
      setKpis({
        docs:     kd.status === 'fulfilled' ? kd.value?.data?.total_documents : '—',
        si:       si.status === 'fulfilled' ? si.value?.data?.length : '—',
        learned:  lc.status === 'fulfilled' ? lc.value?.data?.total : '—',
        accuracy: au.status === 'fulfilled' ? `${au.value?.data?.accuracy_pct ?? 0}%` : '—',
        pending:  au.status === 'fulfilled' ? au.value?.data?.pending_reviews ?? '—' : '—',
        tariff:   tr.status === 'fulfilled' ? tr.value?.data?.length : '—',
      })
    })
  }, [])

  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 700, color: C.text, marginBottom: 4 }}>Customs Intelligence Platform</div>
      <div style={{ fontSize: 13, color: C.sub, marginBottom: 24 }}>Database-driven rules engine — all tariff, CBCA, licence, and SI logic managed here.</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        <KpiCard label="Knowledge Documents" value={kpis.docs} color={C.blue} />
        <KpiCard label="Active SI Updates"   value={kpis.si} color={C.gold} />
        <KpiCard label="Learned Rules"       value={kpis.learned} color={C.green} />
        <KpiCard label="Customs Accuracy"    value={kpis.accuracy} color={C.green} />
        <KpiCard label="Pending Reviews"     value={kpis.pending} color={C.gold} />
        <KpiCard label="Tariff Rules"        value={kpis.tariff} color={C.blue} />
      </div>
    </div>
  )
}

export default function CustomsIntelligenceAdmin() {
  const [active, setActive] = useState('overview')
  const nav = NAV.find(n => n.id === active)

  return (
    <div style={{ display: 'flex', gap: 0, minHeight: '100%', fontFamily: "'DM Sans', -apple-system, sans-serif" }}>
      {/* Left nav */}
      <aside style={{ width: 200, flexShrink: 0, borderRight: `1px solid ${C.border}`, paddingTop: 4, paddingBottom: 24 }}>
        <div style={{ fontSize: 10, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700, padding: '8px 14px 10px' }}>Intelligence</div>
        {NAV.map(n => {
          const on = active === n.id
          return (
            <button key={n.id} onClick={() => setActive(n.id)} style={{
              display: 'flex', alignItems: 'center', gap: 9, width: '100%',
              background: on ? 'rgba(233,186,76,0.08)' : 'transparent',
              border: `1px solid ${on ? 'rgba(233,186,76,0.2)' : 'transparent'}`,
              borderRadius: 9, padding: '8px 12px', marginBottom: 2, cursor: 'pointer',
              color: on ? C.gold : C.sub, fontSize: 13, fontWeight: on ? 700 : 400,
              textAlign: 'left', transition: 'all 0.12s',
            }}
              onMouseEnter={e => { if (!on) e.currentTarget.style.background = 'rgba(255,255,255,0.03)' }}
              onMouseLeave={e => { if (!on) e.currentTarget.style.background = 'transparent' }}
            >
              <n.Icon size={14} strokeWidth={on ? 2 : 1.6} style={{ flexShrink: 0 }} />
              {n.label}
              {on && <ChevronRight size={11} style={{ marginLeft: 'auto', opacity: 0.5 }} />}
            </button>
          )
        })}
      </aside>

      {/* Right content */}
      <div style={{ flex: 1, minWidth: 0, padding: '8px 0 0 28px' }}>
        {active === 'overview'   && <OverviewSection />}
        {active === 'hs_review'  && <div style={{ color: C.sub, paddingTop: 16 }}>HS Reviews — use the <strong style={{ color: C.text }}>Review Center</strong> section in the main admin sidebar.</div>}
        {active === 'learning'   && <LearningCenter />}
        {active === 'si'         && <SIUpdates />}
        {active === 'tariff'     && <TariffManager />}
        {active === 'licence'    && <LicenceRules />}
        {active === 'cbca'       && <CBCARules />}
        {active === 'knowledge'  && <KnowledgeBase />}
        {active === 'audit'      && <TrainingAudit />}
        {active === 'timeline'   && <KnowledgeTimeline />}
        {active === 'assistant'  && <AskLunarae />}
        {active === 'health'     && <IntelligenceHealth />}
      </div>
    </div>
  )
}
