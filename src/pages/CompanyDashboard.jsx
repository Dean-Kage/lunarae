import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { API } from '../config/api.js'
import {
  Building2, Users, FileText, Zap, CreditCard,
  TrendingUp, ArrowRight, Circle, FilePlus, Settings,
  Clock, CheckCircle, AlertTriangle,
} from 'lucide-react'

const C = {
  bg: '#F7F8FA', surface: '#FFFFFF', border: '#E8EAED',
  text: '#0F172A', sub: '#64748B', muted: '#94A3B8',
  accent: '#4F46E5', violet: '#7C3AED',
  success: '#10B981', warning: '#F59E0B', danger: '#EF4444', info: '#3B82F6',
}

const ROLE_LABELS = {
  super_admin:    'Super Admin',
  company_owner:  'Company Owner',
  clearing_agent: 'Clearing Agent',
  clerk:          'Clerk',
}

const PLAN_COLORS = {
  free:         { color: C.muted,   bg: '#F1F3F7'              },
  starter:      { color: C.info,    bg: 'rgba(59,130,246,0.08)'},
  professional: { color: C.violet,  bg: 'rgba(124,58,237,0.08)'},
  enterprise:   { color: C.accent,  bg: 'rgba(79,70,229,0.08)' },
}

export default function CompanyDashboard({ onNavigate }) {
  const { user } = useAuth()
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState('')
  const isOwner = user?.role === 'company_owner' || user?.role === 'super_admin'

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true); setError('')
    try {
      const token = localStorage.getItem('lunarae_auth_token')
      const res   = await fetch(`${API}/api/company/dashboard`, { headers: { Authorization: `Bearer ${token}` } })
      const json  = await res.json()
      if (!res.ok) throw new Error(json.error)
      setData(json)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }

  const stats = data?.stats || {}
  const sub   = data?.subscription
  const plan  = sub?.plan || 'free'
  const pc    = PLAN_COLORS[plan] || PLAN_COLORS.free

  return (
    <div style={{ background: C.bg, minHeight: '100vh', fontFamily: "'Inter',-apple-system,sans-serif", color: C.text }}>
      <div style={{ maxWidth: 1200, margin: '0 auto', padding: '32px 32px 80px' }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16, marginBottom: 32 }} className="fade-up">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ width: 52, height: 52, borderRadius: 14, background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: '0 8px 24px rgba(79,70,229,0.25)' }}>
              <span style={{ fontSize: 22, fontWeight: 800, color: '#fff' }}>
                {(data?.company?.company_name || user?.company_name || 'C')[0].toUpperCase()}
              </span>
            </div>
            <div>
              <h1 style={{ fontSize: 22, fontWeight: 700, color: C.text, letterSpacing: '-0.025em', margin: 0 }}>
                {data?.company?.company_name || 'Company Dashboard'}
              </h1>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 5 }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, background: pc.bg, color: pc.color, padding: '3px 10px', borderRadius: 999 }}>
                  {ROLE_LABELS[user?.role] || user?.role}
                </span>
                <span style={{ fontSize: 12.5, color: C.muted }}>{user?.email}</span>
              </div>
            </div>
          </div>
          {isOwner && (
            <button onClick={() => onNavigate('users')} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', border: 'none', borderRadius: 12, padding: '10px 18px', fontSize: 13.5, fontWeight: 600, color: '#fff', cursor: 'pointer', fontFamily: 'inherit', boxShadow: '0 4px 14px rgba(79,70,229,0.25)', transition: 'all 0.15s' }}
              onMouseEnter={e => { e.currentTarget.style.opacity = '0.9'; e.currentTarget.style.transform = 'translateY(-1px)' }}
              onMouseLeave={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.transform = 'translateY(0)' }}
            >
              <Users size={15} />
              Manage Team
            </button>
          )}
        </div>

        {error && (
          <div style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 12, padding: '12px 16px', marginBottom: 20, fontSize: 13, color: '#DC2626' }}>
            {error}
          </div>
        )}

        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '80px 0', gap: 14 }}>
            <div style={{ width: 36, height: 36, border: '3px solid #E8EAED', borderTopColor: C.accent, borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
            <p style={{ fontSize: 13, color: C.muted }}>Loading dashboard…</p>
          </div>
        ) : data && (
          <>
            {/* Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 16, marginBottom: 24 }} className="fade-up delay-1">
              <StatTile icon={Users}    label="Team Members"     value={stats.total_users}     sub={`${stats.active_users || 0} active`} color={C.info}    />
              <StatTile icon={FileText} label="BOEs Generated"   value={stats.total_boes}      sub="all time"              color={C.accent}  />
              {isOwner && <StatTile icon={Clock} label="Pending Invites" value={stats.pending_invites} sub="awaiting acceptance"   color={C.warning} />}
              <SubscriptionTile sub={sub} onNavigate={onNavigate} isOwner={isOwner} />
            </div>

            {/* Quick actions */}
            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: 24, boxShadow: '0 10px 40px rgba(15,23,42,0.06)', marginBottom: 20 }} className="fade-up delay-2">
              <h2 style={{ fontSize: 13.5, fontWeight: 600, color: C.text, marginBottom: 16 }}>Quick Actions</h2>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {[
                  { icon: FilePlus, label: 'BOE Generator', id: 'boe',     color: C.accent  },
                  { icon: FileText, label: 'BOE History',   id: 'history', color: C.info    },
                  { icon: Users,    label: 'Manage Team',   id: 'users',   color: C.violet, hide: !isOwner },
                  { icon: Settings, label: 'My Profile',    id: 'profile', color: C.sub     },
                  { icon: CreditCard, label: 'Billing',     id: 'payments',color: C.success  },
                ].filter(a => !a.hide).map(({ icon: Icon, label, id, color }) => (
                  <button key={id} onClick={() => onNavigate(id)} style={{ display: 'flex', alignItems: 'center', gap: 9, background: `${color}0f`, border: `1px solid ${color}20`, borderRadius: 12, padding: '10px 16px', cursor: 'pointer', fontFamily: 'inherit', transition: 'all 0.15s' }}
                    onMouseEnter={e => { e.currentTarget.style.background = `${color}18`; e.currentTarget.style.borderColor = `${color}40`; e.currentTarget.style.transform = 'translateY(-1px)' }}
                    onMouseLeave={e => { e.currentTarget.style.background = `${color}0f`; e.currentTarget.style.borderColor = `${color}20`; e.currentTarget.style.transform = 'translateY(0)' }}
                  >
                    <Icon size={16} style={{ color }} />
                    <span style={{ fontSize: 13, fontWeight: 600, color }}>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Recent BOEs */}
            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, overflow: 'hidden', boxShadow: '0 10px 40px rgba(15,23,42,0.06)' }} className="fade-up delay-3">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 24px', borderBottom: `1px solid ${C.border}` }}>
                <h2 style={{ fontSize: 14, fontWeight: 600, color: C.text, margin: 0 }}>
                  {isOwner ? 'Recent Company BOEs' : 'My Recent BOEs'}
                </h2>
                <button onClick={() => onNavigate('history')} style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'none', border: 'none', fontSize: 13, fontWeight: 500, color: C.accent, cursor: 'pointer', fontFamily: 'inherit' }}>
                  View all <ArrowRight size={13} />
                </button>
              </div>

              {!data.recent_boes?.length ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '60px 20px', textAlign: 'center' }}>
                  <div style={{ width: 56, height: 56, borderRadius: 16, background: 'rgba(79,70,229,0.07)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                    <FileText size={24} style={{ color: C.accent }} />
                  </div>
                  <p style={{ fontSize: 15, fontWeight: 600, color: C.text, marginBottom: 6 }}>No BOEs saved yet</p>
                  <p style={{ fontSize: 13, color: C.muted, maxWidth: 300, lineHeight: 1.6, marginBottom: 20 }}>
                    Generate a BOE and save it to record it here for team visibility.
                  </p>
                  <button onClick={() => onNavigate('boe')} style={{ background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', border: 'none', borderRadius: 10, padding: '10px 20px', fontSize: 13.5, fontWeight: 600, color: '#fff', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <FilePlus size={15} /> Generate a BOE
                  </button>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
                    <thead>
                      <tr style={{ background: '#F7F8FA' }}>
                        {['Importer','Exporter','Duty','VAT','Payable','Created By','Date','Status'].map(h => (
                          <th key={h} style={{ textAlign: 'left', padding: '10px 16px', fontSize: 11, fontWeight: 600, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em', borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent_boes.map((boe, i) => (
                        <tr key={boe.id} style={{ borderBottom: `1px solid ${C.border}`, transition: 'background 0.12s', cursor: 'default' }}
                          onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                          onMouseLeave={e => e.currentTarget.style.background = ''}
                        >
                          <td style={{ padding: '13px 16px', color: C.text, fontWeight: 500 }}>{boe.importer || '—'}</td>
                          <td style={{ padding: '13px 16px', color: C.sub }}>{boe.exporter || '—'}</td>
                          <td style={{ padding: '13px 16px', color: C.sub }}>${Number(boe.total_duty || 0).toFixed(2)}</td>
                          <td style={{ padding: '13px 16px', color: C.sub }}>${Number(boe.total_vat || 0).toFixed(2)}</td>
                          <td style={{ padding: '13px 16px', fontWeight: 700, color: C.accent }}>${Number(boe.total_payable || 0).toFixed(2)}</td>
                          <td style={{ padding: '13px 16px', color: C.sub }}>{boe.created_by}</td>
                          <td style={{ padding: '13px 16px', color: C.muted, fontSize: 12 }}>{new Date(boe.created_at).toLocaleDateString('en-ZW')}</td>
                          <td style={{ padding: '13px 16px' }}><BoeStatusBadge status={boe.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function StatTile({ icon: Icon, label, value, sub, color }) {
  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: '20px 24px', boxShadow: '0 10px 40px rgba(15,23,42,0.06)', display: 'flex', flexDirection: 'column', gap: 12, transition: 'box-shadow 0.2s, transform 0.2s' }}
      onMouseEnter={e => { e.currentTarget.style.boxShadow = '0 20px 60px rgba(15,23,42,0.10)'; e.currentTarget.style.transform = 'translateY(-2px)' }}
      onMouseLeave={e => { e.currentTarget.style.boxShadow = '0 10px 40px rgba(15,23,42,0.06)'; e.currentTarget.style.transform = 'translateY(0)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 12.5, fontWeight: 500, color: C.sub }}>{label}</span>
        <div style={{ width: 32, height: 32, borderRadius: 9, background: `${color}12`, display: 'flex', alignItems: 'center', justifyContent: 'center', color }}>
          <Icon size={15} />
        </div>
      </div>
      <div style={{ fontSize: 30, fontWeight: 700, color: C.text, letterSpacing: '-0.03em', lineHeight: 1 }}>{value ?? 0}</div>
      <div style={{ fontSize: 12, color: C.muted }}>{sub}</div>
    </div>
  )
}

function SubscriptionTile({ sub, onNavigate, isOwner }) {
  if (!sub) return null
  const plan  = sub.plan || 'free'
  const pc    = PLAN_COLORS[plan] || PLAN_COLORS.free
  const pct   = Math.min(sub.percent || 0, 100)
  const color = sub.blocked ? C.danger : sub.warning ? C.warning : pc.color

  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 20, padding: '20px 24px', boxShadow: '0 10px 40px rgba(15,23,42,0.06)', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 12.5, fontWeight: 500, color: C.sub }}>Subscription</span>
        <span style={{ fontSize: 11, fontWeight: 700, background: pc.bg, color: pc.color, padding: '3px 10px', borderRadius: 999, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {plan}
        </span>
      </div>
      {sub.unlimited ? (
        <div style={{ fontSize: 22, fontWeight: 700, color: pc.color, lineHeight: 1 }}>Unlimited</div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
            <span style={{ fontSize: 30, fontWeight: 700, color, letterSpacing: '-0.03em', lineHeight: 1 }}>{sub.used ?? 0}</span>
            <span style={{ fontSize: 14, color: C.muted, fontWeight: 500 }}>/ {sub.limit}</span>
          </div>
          <div style={{ height: 5, background: '#F1F3F7', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${pct}%`, borderRadius: 3, background: sub.blocked ? C.danger : sub.warning ? C.warning : pc.color, transition: 'width 0.5s ease' }} />
          </div>
          <span style={{ fontSize: 11.5, color: C.muted }}>BOEs used this month</span>
          {(sub.blocked || sub.warning) && isOwner && plan !== 'enterprise' && (
            <button onClick={() => onNavigate('checkout')} style={{ background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', border: 'none', borderRadius: 8, padding: '7px 14px', fontSize: 12.5, fontWeight: 600, color: '#fff', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Zap size={12} /> Upgrade Plan
            </button>
          )}
        </>
      )}
    </div>
  )
}

function BoeStatusBadge({ status }) {
  const map = {
    draft:     { bg: '#F1F3F7',                color: C.sub     },
    submitted: { bg: 'rgba(59,130,246,0.08)',  color: C.info    },
    approved:  { bg: 'rgba(16,185,129,0.08)', color: C.success  },
    generated: { bg: 'rgba(79,70,229,0.08)',  color: C.accent   },
  }
  const s = map[status] || map.draft
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: s.bg, color: s.color, fontSize: 11.5, fontWeight: 600, borderRadius: 999, padding: '3px 10px' }}>
      <Circle size={5} fill={s.color} strokeWidth={0} />
      {status || 'draft'}
    </span>
  )
}
