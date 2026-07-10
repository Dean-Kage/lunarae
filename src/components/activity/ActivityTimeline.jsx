import { useState } from 'react'
import {
  LogIn, LogOut, UserPlus, Key, Building2, Users,
  FileText, Download, Eye, CheckCircle, XCircle,
  CreditCard, AlertTriangle, Shield, Activity,
  ChevronDown, ChevronUp,
} from 'lucide-react'

/* ── Action metadata ─────────────────────────────────────── */
const ACTION_META = {
  LOGIN:                    { color: '#3B82F6', Icon: LogIn,       label: 'Login'             },
  LOGOUT:                   { color: '#94A3B8', Icon: LogOut,      label: 'Logout'            },
  REGISTER:                 { color: '#3B82F6', Icon: UserPlus,    label: 'Register'          },
  PASSWORD_CHANGE:          { color: '#3B82F6', Icon: Key,         label: 'Password Change'   },
  PASSWORD_RESET:           { color: '#3B82F6', Icon: Key,         label: 'Password Reset'    },
  COMPANY_CREATED:          { color: '#10B981', Icon: Building2,   label: 'Company Created'   },
  COMPANY_UPDATED:          { color: '#10B981', Icon: Building2,   label: 'Company Updated'   },
  USER_INVITED:             { color: '#10B981', Icon: Users,       label: 'User Invited'      },
  USER_REMOVED:             { color: '#F97316', Icon: Users,       label: 'User Removed'      },
  USER_ACCEPTED_INVITE:     { color: '#10B981', Icon: UserPlus,    label: 'Invite Accepted'   },
  BOE_CREATED:              { color: '#4F46E5', Icon: FileText,    label: 'BOE Created'       },
  BOE_UPDATED:              { color: '#4F46E5', Icon: FileText,    label: 'BOE Updated'       },
  BOE_DELETED:              { color: '#EF4444', Icon: FileText,    label: 'BOE Deleted'       },
  BOE_EXPORTED_XML:         { color: '#4F46E5', Icon: Download,    label: 'XML Export'        },
  BOE_VIEWED:               { color: '#94A3B8', Icon: Eye,         label: 'BOE Viewed'        },
  CLASSIFICATION_APPROVED:  { color: '#10B981', Icon: CheckCircle, label: 'Approved'          },
  CLASSIFICATION_REJECTED:  { color: '#EF4444', Icon: XCircle,    label: 'Rejected'          },
  CLASSIFICATION_SUBMITTED: { color: '#7C3AED', Icon: Activity,    label: 'Submitted'         },
  SUBSCRIPTION_CHANGED:     { color: '#10B981', Icon: CreditCard,  label: 'Plan Changed'      },
  PAYMENT_CREATED:          { color: '#10B981', Icon: CreditCard,  label: 'Payment Created'   },
  PAYMENT_CONFIRMED:        { color: '#10B981', Icon: CheckCircle, label: 'Payment Confirmed' },
  PAYMENT_FAILED:           { color: '#EF4444', Icon: XCircle,    label: 'Payment Failed'    },
  USER_DISABLED:            { color: '#F97316', Icon: Shield,      label: 'User Disabled'     },
  USER_ENABLED:             { color: '#10B981', Icon: Shield,      label: 'User Enabled'      },
  USER_DELETED:             { color: '#EF4444', Icon: Shield,      label: 'User Deleted'      },
  SETTINGS_CHANGED:         { color: '#7C3AED', Icon: Shield,      label: 'Settings Changed'  },
  COMPANY_SETTINGS_CHANGED: { color: '#7C3AED', Icon: Building2,   label: 'Company Settings'  },
}

function getMeta(action) {
  return ACTION_META[action] || { color: '#94A3B8', Icon: Activity, label: action }
}

/* ── Time ago ────────────────────────────────────────────── */
function timeAgo(d) {
  if (!d) return '—'
  const mins = Math.floor((Date.now() - new Date(d)) / 60000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24)  return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 30) return `${days}d ago`
  return new Date(d).toLocaleDateString()
}

function fmtDateTime(d) {
  return d ? new Date(d).toLocaleString() : '—'
}

/* ── Empty & spinner ─────────────────────────────────────── */
function Spinner() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: 52 }}>
      <div style={{
        width: 28, height: 28,
        border: '2px solid #E8EAED',
        borderTopColor: '#4F46E5', borderRadius: '50%',
        animation: 'ac-spin 0.7s linear infinite',
      }} />
    </div>
  )
}

function EmptyState() {
  return (
    <div style={{ textAlign: 'center', padding: '64px 24px' }}>
      <Activity size={38} color="#CBD5E1" style={{ margin: '0 auto 14px', display: 'block' }} strokeWidth={1.2} />
      <div style={{ fontSize: 14, fontWeight: 600, color: '#64748B', marginBottom: 5 }}>No events found</div>
      <div style={{ fontSize: 12, color: '#94A3B8' }}>Try adjusting your filters or date range</div>
    </div>
  )
}

function ErrBox({ msg }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 10,
      padding: '14px 18px', color: '#DC2626',
      background: 'rgba(239,68,68,0.07)',
      borderRadius: 12, border: '1px solid rgba(239,68,68,0.2)',
      fontSize: 13, margin: '24px 0',
    }}>
      <AlertTriangle size={15} color="#EF4444" strokeWidth={2} style={{ flexShrink: 0 }} />
      {msg}
    </div>
  )
}

/* ── Single timeline event ───────────────────────────────── */
function TimelineEvent({ log, isLast }) {
  const [expanded, setExpanded] = useState(false)
  const { color, Icon, label } = getMeta(log.action)

  const hasDetails = log.details || log.ip_address || log.entity_type

  return (
    <div style={{ display: 'flex', gap: 0 }}>
      {/* Timeline rail */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 40, flexShrink: 0 }}>
        <div style={{
          width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
          background: color + '12', border: `1.5px solid ${color}35`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 1,
        }}>
          <Icon size={14} color={color} strokeWidth={1.8} />
        </div>
        {!isLast && (
          <div style={{
            flex: 1, width: 1,
            background: '#E8EAED',
            minHeight: 16, marginTop: 4,
          }} />
        )}
      </div>

      {/* Event card */}
      <div style={{
        flex: 1, minWidth: 0,
        marginLeft: 12,
        marginBottom: isLast ? 0 : 8,
        paddingBottom: isLast ? 0 : 4,
      }}>
        <div
          style={{
            background: '#FFFFFF',
            border: '1px solid #E8EAED',
            borderRadius: 12, overflow: 'hidden',
            transition: 'border-color 0.15s, box-shadow 0.15s',
            cursor: hasDetails ? 'pointer' : 'default',
          }}
          onClick={() => hasDetails && setExpanded(x => !x)}
          onMouseEnter={e => {
            e.currentTarget.style.borderColor = color + '50'
            e.currentTarget.style.boxShadow = '0 2px 8px rgba(15,23,42,0.06)'
          }}
          onMouseLeave={e => {
            e.currentTarget.style.borderColor = '#E8EAED'
            e.currentTarget.style.boxShadow = 'none'
          }}
        >
          {/* Main row */}
          <div style={{
            display: 'flex', alignItems: 'center', flexWrap: 'wrap',
            gap: 8, padding: '10px 14px',
          }}>
            {/* Action badge */}
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              padding: '3px 8px', borderRadius: 6,
              fontSize: 11, fontWeight: 700,
              background: color + '12', color,
              border: `1px solid ${color}28`,
              fontFamily: 'monospace', letterSpacing: '0.02em',
              flexShrink: 0,
            }}>
              {label}
            </span>

            {/* Entity */}
            {log.entity_type && (
              <span style={{ fontSize: 11, color: '#94A3B8', fontFamily: 'monospace' }}>
                {log.entity_type}{log.entity_id ? `#${log.entity_id}` : ''}
              </span>
            )}

            {/* Time */}
            <span style={{ fontSize: 11, color: '#CBD5E1', marginLeft: 'auto', flexShrink: 0, whiteSpace: 'nowrap' }}>
              {timeAgo(log.created_at)}
            </span>

            {/* Expand icon */}
            {hasDetails && (
              <span style={{ color: '#CBD5E1', flexShrink: 0 }}>
                {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </span>
            )}
          </div>

          {/* Actor row */}
          {(log.actor_name || log.company_name) && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '0 14px 10px', flexWrap: 'wrap',
            }}>
              {log.actor_name && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <div style={{
                    width: 18, height: 18, borderRadius: 5,
                    background: 'rgba(79,70,229,0.08)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 9, fontWeight: 800, color: '#4F46E5',
                  }}>
                    {log.actor_name[0].toUpperCase()}
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 500, color: '#64748B' }}>
                    {log.actor_name}
                  </span>
                </div>
              )}
              {log.company_name && (
                <span style={{ fontSize: 11, color: '#94A3B8' }}>
                  · {log.company_name}
                </span>
              )}
            </div>
          )}

          {/* Expanded details */}
          {expanded && hasDetails && (
            <div style={{
              borderTop: '1px solid #E8EAED',
              background: '#F7F8FA',
              padding: '10px 14px',
              display: 'flex', flexDirection: 'column', gap: 6,
            }}>
              {log.details && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <span style={{ fontSize: 10, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 700, flexShrink: 0, minWidth: 70 }}>Details</span>
                  <span style={{ fontSize: 12, color: '#64748B', lineHeight: 1.5 }}>{log.details}</span>
                </div>
              )}
              {log.ip_address && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <span style={{ fontSize: 10, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 700, flexShrink: 0, minWidth: 70 }}>IP</span>
                  <span style={{ fontSize: 11, color: '#64748B', fontFamily: 'monospace' }}>{log.ip_address}</span>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <span style={{ fontSize: 10, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 700, flexShrink: 0, minWidth: 70 }}>Timestamp</span>
                <span style={{ fontSize: 11, color: '#64748B' }}>{fmtDateTime(log.created_at)}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ── Main timeline component ─────────────────────────────── */
export default function ActivityTimeline({ logs = [], loading = false, error = null }) {
  return (
    <>
      <style>{`@keyframes ac-spin { to { transform: rotate(360deg) } }`}</style>

      {loading  && <Spinner />}
      {!loading && error  && <ErrBox msg={error} />}
      {!loading && !error && logs.length === 0 && <EmptyState />}

      {!loading && !error && logs.length > 0 && (
        <div style={{ padding: '4px 0' }}>
          {logs.map((log, i) => (
            <TimelineEvent key={log.id} log={log} isLast={i === logs.length - 1} />
          ))}
        </div>
      )}
    </>
  )
}
