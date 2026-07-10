import { useState, useEffect } from 'react'
import {
  Activity, LogIn, UserPlus, FileText, Download,
  CheckCircle, XCircle, CreditCard, Shield,
  AlertTriangle, ArrowRight,
} from 'lucide-react'
import { API } from '../../config/api.js'

function authHdr() {
  const t = localStorage.getItem('lunarae_auth_token')
  return t ? { Authorization: `Bearer ${t}` } : {}
}

function timeAgo(d) {
  if (!d) return '—'
  const mins = Math.floor((Date.now() - new Date(d)) / 60000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24)  return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

const ACTION_META = {
  LOGIN:                    { color: '#3B82F6', Icon: LogIn },
  LOGOUT:                   { color: '#94A3B8', Icon: Activity },
  REGISTER:                 { color: '#3B82F6', Icon: UserPlus },
  PASSWORD_CHANGE:          { color: '#3B82F6', Icon: Shield },
  BOE_CREATED:              { color: '#4F46E5', Icon: FileText },
  BOE_EXPORTED_XML:         { color: '#4F46E5', Icon: Download },
  BOE_VIEWED:               { color: '#94A3B8', Icon: FileText },
  BOE_DELETED:              { color: '#EF4444', Icon: FileText },
  USER_INVITED:             { color: '#10B981', Icon: UserPlus },
  USER_REMOVED:             { color: '#F97316', Icon: Shield },
  USER_ACCEPTED_INVITE:     { color: '#10B981', Icon: UserPlus },
  CLASSIFICATION_APPROVED:  { color: '#10B981', Icon: CheckCircle },
  CLASSIFICATION_REJECTED:  { color: '#EF4444', Icon: XCircle },
  PAYMENT_CREATED:          { color: '#10B981', Icon: CreditCard },
  PAYMENT_CONFIRMED:        { color: '#10B981', Icon: CreditCard },
  PAYMENT_FAILED:           { color: '#EF4444', Icon: CreditCard },
  SUBSCRIPTION_CHANGED:     { color: '#10B981', Icon: CreditCard },
  USER_DISABLED:            { color: '#F97316', Icon: Shield },
  USER_ENABLED:             { color: '#10B981', Icon: Shield },
  USER_DELETED:             { color: '#EF4444', Icon: Shield },
}

function getMeta(action) {
  return ACTION_META[action] || { color: '#94A3B8', Icon: Activity }
}

/* ─── KPI widget (Events Today / 7d / 30d) ─────────────── */
export function AuditKpiWidgets({ onNavigate }) {
  const [metrics, setMetrics] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`${API}/api/audit/admin/metrics`, { headers: authHdr() })
      .then(r => r.ok ? r.json() : null)
      .then(d => setMetrics(d))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  function Card({ label, value, accent, loading: l }) {
    return (
      <div
        style={{
          background: '#FFFFFF', border: `1px solid ${accent}20`,
          borderRadius: 16, padding: '20px 22px', minWidth: 0,
          cursor: onNavigate ? 'pointer' : 'default',
          transition: 'border-color 0.2s, box-shadow 0.15s',
          boxShadow: '0 2px 8px rgba(15,23,42,0.04)',
        }}
        onClick={() => onNavigate?.('activity_center')}
        onMouseEnter={e => { e.currentTarget.style.borderColor = accent + '40'; e.currentTarget.style.boxShadow = '0 4px 16px rgba(15,23,42,0.08)' }}
        onMouseLeave={e => { e.currentTarget.style.borderColor = accent + '20'; e.currentTarget.style.boxShadow = '0 2px 8px rgba(15,23,42,0.04)' }}
      >
        <div style={{ width: 36, height: 36, borderRadius: 10, background: accent + '10', border: `1px solid ${accent}20`, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
          <Activity size={16} color={accent} strokeWidth={1.8} />
        </div>
        <div style={{ fontSize: 28, fontWeight: 800, color: accent, letterSpacing: '-0.03em', lineHeight: 1, marginBottom: 4 }}>
          {l ? '—' : (value?.toLocaleString() || '0')}
        </div>
        <div style={{ fontSize: 11, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</div>
      </div>
    )
  }

  return (
    <>
      <Card label="Events Today"    value={metrics?.totals?.events_today}  accent="#4F46E5" loading={loading} />
      <Card label="Events This Week" value={metrics?.totals?.events_7d}    accent="#3B82F6" loading={loading} />
      <Card label="Active Users"     value={metrics?.totals?.active_users}  accent="#10B981" loading={loading} />
    </>
  )
}

/* ─── Most Active Users mini-widget ─────────────────────── */
export function MostActiveUsersWidget({ onNavigate }) {
  const [metrics, setMetrics] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`${API}/api/audit/admin/metrics`, { headers: authHdr() })
      .then(r => r.ok ? r.json() : null)
      .then(d => setMetrics(d))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const users = metrics?.mostActiveUsers?.slice(0, 5) || []

  return (
    <div style={{
      background: '#FFFFFF', border: '1px solid #E8EAED',
      borderRadius: 16, overflow: 'hidden',
      boxShadow: '0 2px 8px rgba(15,23,42,0.04)',
    }}>
      <style>{`@keyframes ac-spin { to { transform: rotate(360deg) } }`}</style>
      <div style={{
        padding: '16px 22px 12px', borderBottom: '1px solid #E8EAED',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Shield size={15} color="#94A3B8" strokeWidth={1.8} />
          <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>Most Active Users</span>
        </div>
        {onNavigate && (
          <button
            onClick={() => onNavigate('activity_center')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, padding: '4px 6px', borderRadius: 6, transition: 'color 0.15s', fontFamily: 'inherit' }}
            onMouseEnter={e => e.currentTarget.style.color = '#4F46E5'}
            onMouseLeave={e => e.currentTarget.style.color = '#94A3B8'}
          >
            View all <ArrowRight size={11} />
          </button>
        )}
      </div>
      <div style={{ padding: '8px 0' }}>
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}>
            <div style={{ width: 22, height: 22, border: '2px solid #E8EAED', borderTopColor: '#4F46E5', borderRadius: '50%', animation: 'ac-spin 0.7s linear infinite' }} />
          </div>
        ) : users.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '24px', color: '#94A3B8', fontSize: 12 }}>No data yet</div>
        ) : users.map((u, i) => (
          <div key={u.user_id || i} style={{
            display: 'flex', alignItems: 'center', gap: 12,
            padding: '9px 22px',
            borderBottom: i < users.length - 1 ? '1px solid #F1F3F7' : 'none',
          }}>
            <div style={{
              width: 30, height: 30, borderRadius: 8,
              background: 'rgba(79,70,229,0.08)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 12, fontWeight: 700, color: '#4F46E5', flexShrink: 0,
            }}>
              {(u.actor_name || '?')[0].toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {u.actor_name || 'Unknown'}
              </div>
              <div style={{ fontSize: 11, color: '#94A3B8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {u.company_name || u.actor_email || '—'}
              </div>
            </div>
            <div style={{
              fontSize: 11, fontWeight: 700, color: '#4F46E5',
              background: 'rgba(79,70,229,0.08)', border: '1px solid rgba(79,70,229,0.15)',
              borderRadius: 6, padding: '2px 8px', flexShrink: 0,
            }}>
              {u.count}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ─── Recent Activity feed widget ────────────────────────── */
export default function RecentActivityWidget({ limit = 10, onNavigate }) {
  const [logs,    setLogs]    = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`${API}/api/audit?limit=${limit}`, { headers: authHdr() })
      .then(r => r.ok ? r.json() : null)
      .then(d => setLogs(d?.logs || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [limit])

  return (
    <div style={{
      background: '#FFFFFF', border: '1px solid #E8EAED',
      borderRadius: 16, overflow: 'hidden',
      boxShadow: '0 2px 8px rgba(15,23,42,0.04)',
    }}>
      <style>{`@keyframes ac-spin { to { transform: rotate(360deg) } }`}</style>

      <div style={{
        padding: '16px 22px 12px', borderBottom: '1px solid #E8EAED',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Activity size={15} color="#94A3B8" strokeWidth={1.8} />
          <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>Recent Activity</span>
        </div>
        {onNavigate && (
          <button
            onClick={() => onNavigate('activity_center')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, padding: '4px 6px', borderRadius: 6, transition: 'color 0.15s', fontFamily: 'inherit' }}
            onMouseEnter={e => e.currentTarget.style.color = '#4F46E5'}
            onMouseLeave={e => e.currentTarget.style.color = '#94A3B8'}
          >
            View all <ArrowRight size={11} />
          </button>
        )}
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 32 }}>
          <div style={{ width: 22, height: 22, border: '2px solid #E8EAED', borderTopColor: '#4F46E5', borderRadius: '50%', animation: 'ac-spin 0.7s linear infinite' }} />
        </div>
      ) : logs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '32px 16px', color: '#94A3B8', fontSize: 12 }}>No activity yet</div>
      ) : (
        <div>
          {logs.map((log, i) => {
            const { color, Icon } = getMeta(log.action)
            return (
              <div key={log.id} style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '11px 22px',
                borderBottom: i < logs.length - 1 ? '1px solid #F1F3F7' : 'none',
                transition: 'background 0.1s',
              }}
                onMouseEnter={e => e.currentTarget.style.background = '#F7F8FA'}
                onMouseLeave={e => e.currentTarget.style.background = ''}
              >
                <div style={{
                  width: 32, height: 32, borderRadius: 9,
                  background: color + '12', border: `1px solid ${color}25`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  <Icon size={14} color={color} strokeWidth={1.8} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 11, color: '#94A3B8', marginBottom: 1, fontFamily: 'monospace' }}>{log.action}</div>
                  <div style={{
                    fontSize: 13, fontWeight: 600, color: '#0F172A',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {log.actor_name || 'System'}
                  </div>
                  {log.company_name && (
                    <div style={{ fontSize: 11, color: '#94A3B8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {log.company_name}
                    </div>
                  )}
                </div>
                <div style={{ fontSize: 11, color: '#CBD5E1', flexShrink: 0, whiteSpace: 'nowrap' }}>
                  {timeAgo(log.created_at)}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
