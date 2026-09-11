import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { API } from '../config/api.js'

const ROLE_LABELS = {
  clearing_agent: 'Clearing Agent',
  clerk:          'Clerk',
}

export default function AcceptInvite({ inviteCode }) {
  const { login } = useAuth()

  const [invite,     setInvite]     = useState(null)
  const [loading,    setLoading]    = useState(true)
  const [error,      setError]      = useState('')
  const [done,       setDone]       = useState(false)
  const [form,       setForm]       = useState({ full_name: '', phone: '', password: '', confirm_password: '' })
  const [submitting, setSubmitting] = useState(false)
  const [showPass,   setShowPass]   = useState(false)

  useEffect(() => {
    async function fetchInvite() {
      try {
        const res  = await fetch(`${API}/api/invite/${inviteCode}`)
        const data = await res.json()
        if (!res.ok) throw new Error(data.error)
        setInvite(data)
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }
    fetchInvite()
  }, [inviteCode])

  async function handleSubmit(e) {
    e.preventDefault()
    if (form.password !== form.confirm_password) {
      setError('Passwords do not match')
      return
    }
    setSubmitting(true); setError('')
    try {
      const res  = await fetch(`${API}/api/invite/${inviteCode}/accept`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)

      await login(invite.email, form.password)
      setDone(true)
      setTimeout(() => {
        window.location.href = window.location.origin
      }, 2000)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))

  return (
    <div style={{
      minHeight: '100vh', background: '#F7F8FA',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Inter', -apple-system, sans-serif", padding: '24px 16px',
    }}>
      <div style={{
        position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none',
        background: 'radial-gradient(ellipse at 50% 0%, rgba(79,70,229,0.05) 0%, transparent 60%)',
      }}/>

      <div style={{ width: '100%', maxWidth: 460, position: 'relative', zIndex: 1 }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div style={{
            width: 52, height: 52, borderRadius: 14,
            background: '#ffffff', // Changed from purple gradient to white to match your logo asset
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto', 
            boxShadow: '0 8px 24px rgba(0,0,0,0.05)', // Softened shadow to fit a clean white badge background
            overflow: 'hidden', // Masks the square logo asset edges within the 14px rounded corners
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
          <div style={{ fontSize: 20, fontWeight: 700, color: '#0F172A', marginTop: 10 }}>Lunarae</div>
          <div style={{ fontSize: 12, color: '#94A3B8', letterSpacing: '0.1em', textTransform: 'uppercase', marginTop: 2 }}>
            BOE Intelligence
          </div>
        </div>

        <div style={{
          background: '#FFFFFF', border: '1px solid #E8EAED',
          borderRadius: 20, padding: '32px 28px',
          boxShadow: '0 8px 32px rgba(15,23,42,0.08)',
        }}>

          {loading && (
            <div style={{ textAlign: 'center', padding: '40px 0', color: '#64748B' }}>
              Validating invitation…
            </div>
          )}

          {!loading && error && !invite && (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 40, marginBottom: 16 }}>⚠️</div>
              <div style={{ fontSize: 16, fontWeight: 600, color: '#0F172A', marginBottom: 8 }}>Invitation Invalid</div>
              <div style={{ fontSize: 13, color: '#64748B', lineHeight: 1.6 }}>{error}</div>
            </div>
          )}

          {!loading && done && (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 40, marginBottom: 16 }}>✅</div>
              <div style={{ fontSize: 16, fontWeight: 600, color: '#10B981', marginBottom: 8 }}>Account created!</div>
              <div style={{ fontSize: 13, color: '#64748B' }}>Signing you in…</div>
            </div>
          )}

          {!loading && invite && !done && (
            <>
              {/* Invite banner */}
              <div style={{
                background: 'rgba(79,70,229,0.05)', border: '1px solid rgba(79,70,229,0.15)',
                borderRadius: 12, padding: '14px 16px', marginBottom: 20,
              }}>
                <div style={{ fontSize: 12, color: '#94A3B8', marginBottom: 4 }}>You're invited to join</div>
                <div style={{ fontSize: 17, fontWeight: 700, color: '#0F172A', marginBottom: 4 }}>{invite.company_name}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: '#64748B' }}>{invite.email}</span>
                  <span style={{
                    background: 'rgba(59,130,246,0.08)', color: '#3B82F6',
                    fontSize: 10, fontWeight: 700, borderRadius: 20, padding: '2px 8px',
                    textTransform: 'uppercase', letterSpacing: '0.05em',
                  }}>
                    {ROLE_LABELS[invite.role] || invite.role}
                  </span>
                </div>
              </div>

              <div style={{ fontSize: 13, color: '#64748B', marginBottom: 20 }}>
                Complete your profile to accept the invitation.
              </div>

              {error && (
                <div style={{
                  background: 'rgba(239,68,68,0.07)', border: '1px solid rgba(239,68,68,0.2)',
                  borderRadius: 10, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#DC2626',
                }}>{error}</div>
              )}

              <form onSubmit={handleSubmit}>
                <Field label="Full Name">
                  <input type="text" required value={form.full_name} onChange={set('full_name')}
                    placeholder="Your full name" style={inp}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}/>
                </Field>

                <Field label="Phone Number (optional)">
                  <input type="tel" value={form.phone} onChange={set('phone')}
                    placeholder="+263 7X XXX XXXX" style={inp}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}/>
                </Field>

                <Field label="Password">
                  <input type={showPass ? 'text' : 'password'} required value={form.password} onChange={set('password')}
                    placeholder="Min. 8 characters" style={inp}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}/>
                </Field>

                <Field label="Confirm Password">
                  <input type={showPass ? 'text' : 'password'} required value={form.confirm_password} onChange={set('confirm_password')}
                    placeholder="Repeat password" style={inp}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}/>
                </Field>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20, cursor: 'pointer' }}>
                  <input type="checkbox" checked={showPass} onChange={e => setShowPass(e.target.checked)}
                    style={{ accentColor: '#4F46E5' }}/>
                  <span style={{ fontSize: 12, color: '#64748B' }}>Show passwords</span>
                </label>

                <button type="submit" disabled={submitting} style={{ ...submitBtn, opacity: submitting ? 0.7 : 1 }}>
                  {submitting ? 'Creating account…' : 'Accept & Join Team →'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#94A3B8', marginBottom: 6 }}>{label}</label>
      {children}
    </div>
  )
}

const inp = {
  width: '100%', boxSizing: 'border-box',
  background: '#FFFFFF', border: '1px solid #E8EAED',
  borderRadius: 10, padding: '11px 14px', fontSize: 14,
  color: '#0F172A', outline: 'none', transition: 'border-color 0.15s',
  fontFamily: 'inherit', minHeight: 44,
}
const submitBtn = {
  width: '100%', minHeight: 48,
  background: 'linear-gradient(135deg, #4F46E5, #7C3AED)',
  border: 'none', borderRadius: 12, padding: '12px',
  fontSize: 15, fontWeight: 700, color: '#fff', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  boxShadow: '0 4px 20px rgba(79,70,229,0.25)', fontFamily: 'inherit',
}
