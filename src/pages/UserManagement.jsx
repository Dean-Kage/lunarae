import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { API } from '../config/api.js'

const ROLE_OPTS = [
  { value: 'clearing_agent', label: 'Clearing Agent' },
  { value: 'clerk',          label: 'Clerk'           },
]

const ROLE_COLORS = {
  super_admin:    { color: '#4F46E5', bg: 'rgba(79,70,229,0.08)'   },
  company_owner:  { color: '#7C3AED', bg: 'rgba(124,58,237,0.08)'  },
  clearing_agent: { color: '#3B82F6', bg: 'rgba(59,130,246,0.08)'  },
  clerk:          { color: '#64748B', bg: 'rgba(100,116,139,0.08)' },
}
const ROLE_LABELS = {
  super_admin: 'Super Admin', company_owner: 'Company Owner',
  clearing_agent: 'Clearing Agent', clerk: 'Clerk',
}

export default function UserManagement({ onNavigate }) {
  const { user } = useAuth()
  const isOwner  = user?.role === 'company_owner' || user?.role === 'super_admin'

  const [users,   setUsers]   = useState([])
  const [invites, setInvites] = useState([])
  const [loading, setLoading] = useState(true)
  const [tab,     setTab]     = useState('team') // 'team' | 'invites'

  /* invite form state */
  const [showInvite, setShowInvite] = useState(false)
  const [invEmail,   setInvEmail]   = useState('')
  const [invRole,    setInvRole]    = useState('clearing_agent')
  const [inviting,   setInviting]   = useState(false)
  const [inviteResult, setInviteResult] = useState(null)
  const [inviteErr, setInviteErr]   = useState('')

  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const authHeader = () => ({})

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [uRes, iRes] = await Promise.all([
        fetch(`${API}/api/company/users`,   { credentials: 'include', headers: authHeader() }),
        isOwner ? fetch(`${API}/api/company/invites`, { credentials: 'include', headers: authHeader() }) : Promise.resolve(null),
      ])
      const uData = await uRes.json()
      setUsers(uData.users || [])
      if (iRes) {
        const iData = await iRes.json()
        setInvites(iData.invites || [])
      }
    } catch { /* swallow */ }
    finally { setLoading(false) }
  }, [isOwner])

  useEffect(() => { load() }, [load])

  async function changeRole(userId, role) {
    setMsg(''); setErr('')
    try {
      const res  = await fetch(`${API}/api/company/users/${userId}/role`, {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setMsg('Role updated')
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, role } : u))
    } catch (err) { setErr(err.message) }
  }

  async function toggleStatus(userId, currentStatus) {
    const newStatus = currentStatus === 'active' ? 'suspended' : 'active'
    setMsg(''); setErr('')
    try {
      const res  = await fetch(`${API}/api/company/users/${userId}/status`, {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setMsg(`User ${newStatus}`)
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, status: newStatus } : u))
    } catch (err) { setErr(err.message) }
  }

  async function cancelInvite(inviteId) {
    setMsg(''); setErr('')
    try {
      const res  = await fetch(`${API}/api/company/invites/${inviteId}`, {
        method: 'DELETE', credentials: 'include', headers: authHeader(),   // cookie was missing → always 401
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setMsg('Invitation cancelled')
      setInvites(prev => prev.filter(i => i.id !== inviteId))
    } catch (err) { setErr(err.message) }
  }

  async function resendInvite(inv) {
    setMsg(''); setErr('')
    try {
      const res  = await fetch(`${API}/api/company/invites/${inv.id}/resend`, { method: 'POST', credentials: 'include' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      if (data.email_sent) setMsg(`Invitation emailed again to ${inv.email}`)
      else setErr(data.email_status === 'not_configured'
        ? 'Email is not set up on the server yet. Use "Copy link" and send it yourself.'
        : `The email to ${inv.email} could not be sent. Use "Copy link" and send it yourself.`)
    } catch (err) { setErr(err.message) }
  }

  function copyInviteLink(inv) {
    const url = `${window.location.origin}/?invite=${inv.invite_code}`
    navigator.clipboard.writeText(url).then(() => setMsg(`Invite link for ${inv.email} copied`), () => setErr('Could not copy the link'))
  }

  async function sendInvite(e) {
    e.preventDefault()
    setInviting(true); setInviteErr(''); setInviteResult(null)
    try {
      const res  = await fetch(`${API}/api/company/invites`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: invEmail, role: invRole }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setInviteResult({ ...data, sentTo: invEmail.trim().toLowerCase() })
      setInvEmail('')
      load()
    } catch (err) { setInviteErr(err.message) }
    finally { setInviting(false) }
  }

  return (
    <div className="portal-page" style={page}>
      {/* Page header */}
      <div style={headerWrap}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#0F172A', letterSpacing: '-0.02em' }}>Team Management</div>
          <div style={{ fontSize: 13, color: '#64748B', marginTop: 4 }}>
            {users.length} member{users.length !== 1 ? 's' : ''} in your company
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            onClick={() => onNavigate('company')}
            style={ghostBtn}
            onMouseEnter={e => { e.currentTarget.style.borderColor = '#CBD5E1'; e.currentTarget.style.color = '#0F172A' }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = '#E8EAED'; e.currentTarget.style.color = '#64748B' }}
          >← Dashboard</button>
          {isOwner && (
            <button
              onClick={() => { setShowInvite(true); setInviteResult(null); setInviteErr('') }}
              style={primaryBtn}
              onMouseEnter={e => { e.currentTarget.style.filter = 'brightness(1.1)'; e.currentTarget.style.transform = 'translateY(-1px)' }}
              onMouseLeave={e => { e.currentTarget.style.filter = 'brightness(1)'; e.currentTarget.style.transform = 'translateY(0)' }}
            >
              + Invite Member
            </button>
          )}
        </div>
      </div>

      {msg && <MsgBox type="success">{msg}</MsgBox>}
      {err && <MsgBox type="error">{err}</MsgBox>}

      {/* Invite Panel */}
      {showInvite && isOwner && (
        <div style={invitePanel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(79,70,229,0.08)', border: '1px solid rgba(79,70,229,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>
                ✉️
              </div>
              <span style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}>Invite a New Member</span>
            </div>
            <button
              onClick={() => { setShowInvite(false); setInviteResult(null) }}
              style={{ background: 'none', border: 'none', color: '#94A3B8', fontSize: 20, cursor: 'pointer', lineHeight: 1, padding: 4 }}
            >✕</button>
          </div>

          {inviteResult ? (
            <div>
              <div style={{ background: 'rgba(52,211,153,0.08)', border: '1px solid rgba(52,211,153,0.2)', borderRadius: 12, padding: 16, marginBottom: 16 }}>
                <div style={{ fontSize: 12, color: '#065F46', fontWeight: 700, marginBottom: 8 }}>
                  {inviteResult.email_sent ? `✓ Invitation emailed to ${inviteResult.sentTo}` : '✓ Invitation created'}
                </div>
                {!inviteResult.email_sent && (
                  <div style={{ fontSize: 12, color: '#92400E', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: 8, padding: '8px 10px', marginBottom: 10 }}>
                    {inviteResult.email_status === 'not_configured'
                      ? 'Email is not set up on the server yet, so no email was sent. Copy the link below and send it yourself (e.g. on WhatsApp).'
                      : 'The invitation email could not be sent. Copy the link below and send it yourself, or try "Resend" from the Invites tab later.'}
                  </div>
                )}
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 8 }}>
                  {inviteResult.email_sent ? 'You can also share the link directly:' : 'Share this link with your new team member:'}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <code style={{ flex: 1, background: '#F7F8FA', border: '1px solid #E8EAED', borderRadius: 8, padding: '8px 12px', fontSize: 11, color: '#4F46E5', wordBreak: 'break-all' }}>
                    {inviteResult.invite_url}
                  </code>
                  <button
                    onClick={() => navigator.clipboard.writeText(inviteResult.invite_url).then(() => setMsg('Link copied!'))}
                    style={{ ...ghostBtn, flexShrink: 0 }}>Copy</button>
                </div>
              </div>
              <button
                onClick={() => { setInviteResult(null); setInvEmail('') }}
                style={primaryBtn}
                onMouseEnter={e => e.currentTarget.style.filter = 'brightness(1.1)'}
                onMouseLeave={e => e.currentTarget.style.filter = 'brightness(1)'}
              >Invite Another</button>
            </div>
          ) : (
            <form onSubmit={sendInvite}>
              {inviteErr && <MsgBox type="error">{inviteErr}</MsgBox>}
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
                <div style={{ flex: '2 1 220px' }}>
                  <label style={lbl}>Email Address</label>
                  <input type="email" required value={invEmail} onChange={e => setInvEmail(e.target.value)}
                    placeholder="employee@company.com" style={inp}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}/>
                </div>
                <div style={{ flex: '1 1 160px' }}>
                  <label style={lbl}>Role</label>
                  <select value={invRole} onChange={e => setInvRole(e.target.value)} style={{ ...inp, cursor: 'pointer' }}>
                    {ROLE_OPTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={inviting}
                style={{ ...primaryBtn, opacity: inviting ? 0.7 : 1 }}
                onMouseEnter={e => !inviting && (e.currentTarget.style.filter = 'brightness(1.1)')}
                onMouseLeave={e => (e.currentTarget.style.filter = 'brightness(1)')}
              >
                {inviting ? 'Sending…' : 'Send Invitation'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Tabs */}
      {isOwner && (
        <div style={{ display: 'flex', gap: 0, marginBottom: 24, borderBottom: '1px solid #E8EAED' }}>
          {['team', 'invites'].map(t => (
            <button key={t} onClick={() => setTab(t)} style={{
              background: 'none', border: 'none',
              borderBottom: tab === t ? '2px solid #4F46E5' : '2px solid transparent',
              padding: '10px 20px', fontSize: 13, fontWeight: tab === t ? 700 : 500,
              color: tab === t ? '#4F46E5' : '#64748B', cursor: 'pointer',
              marginBottom: -1, transition: 'color 0.15s', fontFamily: 'inherit',
            }}>
              {t === 'team' ? `Team (${users.length})` : `Invites (${invites.filter(i => i.status === 'pending').length})`}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: '80px 0', color: '#94A3B8' }}>
          <div style={{ width: 32, height: 32, border: '3px solid #E8EAED', borderTopColor: '#4F46E5', borderRadius: '50%', animation: 'spin 0.9s linear infinite', margin: '0 auto 14px' }} />
          <div style={{ fontSize: 13 }}>Loading team…</div>
        </div>
      ) : tab === 'team' ? (
        <TeamTab users={users} currentUser={user} isOwner={isOwner} onChangeRole={changeRole} onToggleStatus={toggleStatus} />
      ) : (
        <InvitesTab invites={invites} onCancel={cancelInvite} onResend={resendInvite} onCopy={copyInviteLink} />
      )}
    </div>
  )
}

/* ── Team Tab ─────────────────────────────────────────────── */
function TeamTab({ users, currentUser, isOwner, onChangeRole, onToggleStatus }) {
  if (!users.length) return (
    <div style={emptyState}>
      <div style={{ fontSize: 40, marginBottom: 14, opacity: 0.5 }}>👥</div>
      <div style={{ fontSize: 15, fontWeight: 700, color: '#64748B', marginBottom: 6 }}>No team members yet</div>
      <div style={{ color: '#94A3B8', fontSize: 13 }}>Invite your first employee to get started.</div>
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {users.map(u => (
        <UserCard
          key={u.id}
          user={u}
          isSelf={u.id === currentUser?.id}
          isOwner={isOwner}
          onChangeRole={role => onChangeRole(u.id, role)}
          onToggleStatus={() => onToggleStatus(u.id, u.status)}
        />
      ))}
    </div>
  )
}

function UserCard({ user: u, isSelf, isOwner, onChangeRole, onToggleStatus }) {
  const rc = ROLE_COLORS[u.role] || ROLE_COLORS.clerk
  const canManage = isOwner && !isSelf && u.role !== 'company_owner'

  return (
    <div
      style={{
        background: '#FFFFFF',
        border: '1px solid #E8EAED',
        borderRadius: 14,
        padding: '16px 20px',
        display: 'flex', alignItems: 'center', gap: 16,
        flexWrap: 'wrap',
        transition: 'border-color 0.15s, box-shadow 0.15s',
      }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = '#CBD5E1'; e.currentTarget.style.boxShadow = '0 4px 16px rgba(15,23,42,0.06)' }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = '#E8EAED'; e.currentTarget.style.boxShadow = 'none' }}
    >
      {/* Avatar */}
      <div style={{
        width: 44, height: 44, borderRadius: 12,
        background: `${rc.bg}`,
        border: `1.5px solid ${rc.color}33`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 16, fontWeight: 700, color: rc.color, flexShrink: 0,
        boxShadow: `0 0 0 3px ${rc.color}0d`,
      }}>
        {(u.full_name || 'U')[0].toUpperCase()}
      </div>

      {/* Info */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: '#0F172A' }}>{u.full_name}</span>
          {isSelf && (
            <span style={{ fontSize: 10, color: '#64748B', fontWeight: 700, background: '#F1F3F7', borderRadius: 20, padding: '2px 8px', border: '1px solid #E8EAED' }}>You</span>
          )}
          <StatusPill status={u.status} />
        </div>
        <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{u.email}</div>
        {u.last_login && (
          <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>
            Last login: {new Date(u.last_login).toLocaleDateString('en-ZW', { day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' })}
          </div>
        )}
      </div>

      {/* Role badge / selector */}
      <div style={{ flexShrink: 0 }}>
        {canManage ? (
          <select
            value={u.role}
            onChange={e => onChangeRole(e.target.value)}
            style={{
              background: rc.bg, color: rc.color,
              border: `1px solid ${rc.color}33`, borderRadius: 20,
              padding: '5px 12px', fontSize: 11, fontWeight: 700,
              cursor: 'pointer', outline: 'none', fontFamily: 'inherit',
            }}>
            {ROLE_OPTS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ) : (
          <span style={{ background: rc.bg, color: rc.color, border: `1px solid ${rc.color}33`, fontSize: 11, fontWeight: 700, borderRadius: 20, padding: '4px 12px' }}>
            {ROLE_LABELS[u.role]}
          </span>
        )}
      </div>

      {/* Actions */}
      {canManage && (
        <button
          onClick={onToggleStatus}
          style={{
            background: u.status === 'active' ? 'rgba(239,68,68,0.06)' : 'rgba(16,185,129,0.06)',
            border: `1px solid ${u.status === 'active' ? 'rgba(239,68,68,0.2)' : 'rgba(16,185,129,0.2)'}`,
            borderRadius: 8, padding: '7px 14px', fontSize: 12, fontWeight: 600,
            color: u.status === 'active' ? '#EF4444' : '#10B981',
            cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit',
            transition: 'all 0.15s',
          }}
          onMouseEnter={e => { e.currentTarget.style.filter = 'brightness(1.2)' }}
          onMouseLeave={e => { e.currentTarget.style.filter = 'brightness(1)' }}
        >
          {u.status === 'active' ? 'Disable' : 'Enable'}
        </button>
      )}
    </div>
  )
}

/* ── Invites Tab ──────────────────────────────────────────── */
function InvitesTab({ invites, onCancel, onResend, onCopy }) {
  if (!invites.length) return (
    <div style={emptyState}>
      <div style={{ fontSize: 40, marginBottom: 14, opacity: 0.5 }}>✉️</div>
      <div style={{ fontSize: 15, fontWeight: 700, color: '#64748B', marginBottom: 6 }}>No invitations yet</div>
      <div style={{ color: '#94A3B8', fontSize: 13 }}>Send your first invite to grow your team.</div>
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {invites.map(inv => {
        const isPending = inv.status === 'pending' && new Date(inv.expires_at) > new Date()
        const rc = ROLE_COLORS[inv.role] || ROLE_COLORS.clerk
        return (
          <div key={inv.id} style={{
            background: '#FFFFFF',
            border: '1px solid #E8EAED',
            borderRadius: 14,
            padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
            opacity: isPending ? 1 : 0.5,
            transition: 'border-color 0.15s',
          }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: '#F7F8FA', border: '1px solid #E8EAED', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, flexShrink: 0 }}>✉️</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: '#0F172A' }}>{inv.email}</div>
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                Invited by {inv.invited_by_name} · Expires {new Date(inv.expires_at).toLocaleDateString('en-ZW')}
              </div>
            </div>
            <span style={{ background: rc.bg, color: rc.color, border: `1px solid ${rc.color}33`, fontSize: 11, fontWeight: 700, borderRadius: 20, padding: '4px 10px', flexShrink: 0 }}>
              {ROLE_LABELS[inv.role]}
            </span>
            <InviteStatusPill status={inv.status} expires={inv.expires_at} />
            {isPending && (
              <button onClick={() => onResend(inv)} style={{
                background: 'rgba(79,70,229,0.06)', border: '1px solid rgba(79,70,229,0.2)',
                borderRadius: 8, padding: '5px 12px', fontSize: 11, fontWeight: 700,
                color: '#4F46E5', cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit',
              }}>Resend email</button>
            )}
            {isPending && inv.invite_code && (
              <button onClick={() => onCopy(inv)} style={{
                background: '#FFFFFF', border: '1px solid #E8EAED',
                borderRadius: 8, padding: '5px 12px', fontSize: 11, fontWeight: 700,
                color: '#64748B', cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit',
              }}>Copy link</button>
            )}
            {isPending && (
              <button onClick={() => onCancel(inv.id)} style={{
                background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)',
                borderRadius: 8, padding: '5px 12px', fontSize: 11, fontWeight: 700,
                color: '#EF4444', cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit',
              }}>Cancel</button>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ── Small components ─────────────────────────────────────── */
function StatusPill({ status }) {
  const map = {
    active:    { c: '#10B981', bg: 'rgba(16,185,129,0.08)', border: 'rgba(16,185,129,0.2)'  },
    suspended: { c: '#EF4444', bg: 'rgba(239,68,68,0.06)',  border: 'rgba(239,68,68,0.2)'   },
    inactive:  { c: '#94A3B8', bg: 'rgba(148,163,184,0.08)', border: 'rgba(148,163,184,0.2)' },
  }
  const s = map[status] || map.inactive
  return <span style={{ background: s.bg, color: s.c, border: `1px solid ${s.border}`, fontSize: 10, fontWeight: 700, borderRadius: 20, padding: '2px 8px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{status}</span>
}

function InviteStatusPill({ status, expires }) {
  const expired = new Date(expires) < new Date()
  const label   = status === 'accepted' ? 'accepted' : status === 'expired' || expired ? 'expired' : 'pending'
  const map = {
    pending:  { c: '#F59E0B', bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.2)'  },
    accepted: { c: '#10B981', bg: 'rgba(16,185,129,0.08)', border: 'rgba(16,185,129,0.2)'  },
    expired:  { c: '#94A3B8', bg: 'rgba(148,163,184,0.08)', border: 'rgba(148,163,184,0.2)' },
  }
  const s = map[label] || map.expired
  return <span style={{ background: s.bg, color: s.c, border: `1px solid ${s.border}`, fontSize: 10, fontWeight: 700, borderRadius: 20, padding: '2px 8px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</span>
}

function MsgBox({ type, children }) {
  const isErr = type === 'error'
  return (
    <div style={{
      background: isErr ? 'rgba(239,68,68,0.06)' : 'rgba(16,185,129,0.06)',
      border: `1px solid ${isErr ? 'rgba(239,68,68,0.2)' : 'rgba(16,185,129,0.2)'}`,
      borderRadius: 10, padding: '10px 14px', marginBottom: 16,
      fontSize: 13, color: isErr ? '#991B1B' : '#065F46',
    }}>{children}</div>
  )
}

/* ── Styles ── */
const page = {
  minHeight: '100vh', background: '#F7F8FA',
  fontFamily: "'Inter', -apple-system, sans-serif",
  color: '#0F172A', padding: '32px 24px 80px',
  maxWidth: 900, margin: '0 auto',
}
const headerWrap = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
  flexWrap: 'wrap', gap: 16, marginBottom: 28,
  paddingBottom: 24, borderBottom: '1px solid #E8EAED',
}
const invitePanel = {
  background: '#FFFFFF',
  border: '1px solid rgba(79,70,229,0.2)',
  borderRadius: 16, padding: '24px', marginBottom: 28,
  boxShadow: '0 4px 24px rgba(15,23,42,0.06)',
}
const emptyState = {
  display: 'flex', flexDirection: 'column', alignItems: 'center',
  padding: '64px 20px', background: '#FFFFFF',
  border: '1px solid #E8EAED', borderRadius: 16, textAlign: 'center',
}
const primaryBtn = {
  background: 'linear-gradient(135deg, #4F46E5, #7C3AED)',
  border: 'none', borderRadius: 10, padding: '10px 20px',
  fontSize: 13, fontWeight: 700, color: '#fff', cursor: 'pointer',
  minHeight: 40, display: 'inline-flex', alignItems: 'center', gap: 6,
  transition: 'all 0.18s ease', fontFamily: 'inherit', boxShadow: '0 4px 16px rgba(79,70,229,0.2)',
}
const ghostBtn = {
  background: '#FFFFFF',
  border: '1px solid #E8EAED',
  borderRadius: 10, padding: '9px 18px', fontSize: 13,
  fontWeight: 600, color: '#64748B', cursor: 'pointer', minHeight: 40,
  display: 'inline-flex', alignItems: 'center', gap: 6,
  transition: 'all 0.15s', fontFamily: 'inherit',
}
const lbl = { display: 'block', fontSize: 11, fontWeight: 600, color: '#94A3B8', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }
const inp = {
  width: '100%', boxSizing: 'border-box',
  background: '#FFFFFF', border: '1px solid #E8EAED',
  borderRadius: 10, padding: '10px 14px', fontSize: 14,
  color: '#0F172A', outline: 'none', transition: 'border-color 0.15s',
  fontFamily: 'inherit', minHeight: 42,
}
