import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'

export default function Register({ onNavigate }) {
  const { register } = useAuth()
  const [form, setForm] = useState({
    full_name: '', email: '', company_name: '',
    phone: '', password: '', confirm_password: '', account_type: 'clearing_agent',
  })
  const [agreed, setAgreed] = useState(false)
  const [error,    setError]    = useState('')
  const [loading,  setLoading]  = useState(false)
  const [showPass, setShowPass] = useState(false)
  const [paused,   setPaused]   = useState(false)   // Admin → System Settings → Sign-ups (the server enforces it too)

  useEffect(() => {
    fetch('/api/settings/public', { credentials: 'include' }).then(r => (r.ok ? r.json() : null))
      .then(d => { if (d && d.signups_enabled === false) setPaused(true) }).catch(() => {})
  }, [])

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (form.password !== form.confirm_password) {
      setError('Passwords do not match')
      return
    }
    if (!agreed) {
      setError('Please agree to the Terms and Conditions to create your account')
      return
    }
    setLoading(true)
    try {
      await register({ ...form, accept_terms: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const fields = [
    { key: 'full_name',    label: 'Full Name',                  type: 'text',     placeholder: 'John Doe',             half: false },
    { key: 'email',        label: 'Email Address',              type: 'email',    placeholder: 'you@company.com',      half: false },
    { key: 'company_name', label: 'Company / Firm Name',        type: 'text',     placeholder: form.account_type === 'transporter' ? 'Acme Haulage' : 'Acme Clearing Agents', half: false },
    { key: 'phone',        label: 'Phone Number (optional)',     type: 'tel',      placeholder: '+263 77 xxx xxxx',     half: false },
    { key: 'password',     label: 'Password',                   type: showPass ? 'text' : 'password', placeholder: 'Min. 8 characters', half: true },
    { key: 'confirm_password', label: 'Confirm Password',       type: showPass ? 'text' : 'password', placeholder: 'Repeat password',   half: true },
  ]

  return (
    <div style={{
      minHeight: '100vh', background: '#F7F8FA',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Inter', -apple-system, sans-serif",
      padding: '24px 16px',
    }}>
      <div style={{
        position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none',
        background: 'radial-gradient(ellipse at 50% 0%, rgba(79,70,229,0.05) 0%, transparent 60%)',
      }}/>

      <div style={{ width: '100%', maxWidth: 480, position: 'relative', zIndex: 1 }}>

       {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{
            width: 48, height: 48, borderRadius: 12,
            background: '#ffffff', // Swapped from purple gradient to white to match your logo background
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 12px', 
            boxShadow: '0 8px 24px rgba(0,0,0,0.05)', // Softened shadow to fit a clean white badge
            overflow: 'hidden', // Ensures the image masks perfectly within the 12px rounded corners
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
          <div style={{ fontSize: 20, fontWeight: 700, color: '#0F172A' }}>Create your account</div>
          <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 2 }}>Lunarae Customs Intel</div>
        </div>

        {/* Card */}
        <div style={{
          background: '#FFFFFF',
          border: '1px solid #E8EAED',
          borderRadius: 20, padding: '32px 28px',
          boxShadow: '0 8px 32px rgba(15,23,42,0.08)',
        }}>

          {paused && (
            <div role="status" style={{
              background: '#FFFBEB', border: '1px solid #FDE68A',
              borderRadius: 10, padding: '10px 14px', marginBottom: 20, fontSize: 13, color: '#92400E',
            }}>New sign-ups are paused for now. Please try again later. If you already have an account, sign in instead.</div>
          )}

          {error && (
            <div style={{
              background: 'rgba(239,68,68,0.07)', border: '1px solid rgba(239,68,68,0.2)',
              borderRadius: 10, padding: '10px 14px', marginBottom: 20, fontSize: 13, color: '#DC2626',
            }}>{error}</div>
          )}

          <form onSubmit={submit}>
            {/* Account type: clearing agent, transporter, or both */}
            <div style={{ marginBottom: 16 }}>
              <span style={lbl}>I am a…</span>
              <div role="radiogroup" aria-label="Account type" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                {[['clearing_agent', 'Clearing agent'], ['transporter', 'Transporter'], ['both', 'Both']].map(([v, l]) => {
                  const on = form.account_type === v
                  return <button key={v} type="button" role="radio" aria-checked={on} onClick={() => setForm(f => ({ ...f, account_type: v }))}
                    style={{ padding: '10px 6px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
                             border: `1.5px solid ${on ? '#4F46E5' : '#E8EAED'}`, background: on ? 'rgba(79,70,229,0.07)' : '#fff', color: on ? '#4F46E5' : '#475569' }}>{l}</button>
                })}
              </div>
            </div>
            {/* Full-width fields */}
            {fields.filter(f => !f.half).map(f => (
              <div key={f.key} style={{ marginBottom: 16 }}>
                <label style={lbl}>{f.label}</label>
                <input
                  type={f.type} value={form[f.key]} onChange={set(f.key)}
                  placeholder={f.placeholder}
                  required={f.key !== 'phone'}
                  autoComplete={f.key === 'email' ? 'email' : f.key === 'full_name' ? 'name' : 'off'}
                  style={inp}
                  onFocus={e => e.target.style.borderColor = '#4F46E5'}
                  onBlur={e  => e.target.style.borderColor = '#E8EAED'}
                />
              </div>
            ))}

            {/* Half-width password fields */}
            <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
              {fields.filter(f => f.half).map(f => (
                <div key={f.key} style={{ flex: '1 1 180px', minWidth: 0 }}>
                  <label style={lbl}>{f.label}</label>
                  <input
                    type={f.type} value={form[f.key]} onChange={set(f.key)}
                    placeholder={f.placeholder} required
                    autoComplete="new-password"
                    style={inp}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}
                  />
                </div>
              ))}
            </div>

            {/* Show password toggle */}
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 24, cursor: 'pointer' }}>
              <input type="checkbox" checked={showPass} onChange={e => setShowPass(e.target.checked)}
                style={{ accentColor: '#4F46E5', width: 15, height: 15 }}/>
              <span style={{ fontSize: 12, color: '#64748B' }}>Show passwords</span>
            </label>

            {/* Terms and Conditions — required (recorded on the server with the account) */}
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, marginBottom: 20, cursor: 'pointer', padding: '11px 12px', borderRadius: 10, border: `1px solid ${agreed ? '#C7D2FE' : '#E2E8F0'}`, background: agreed ? '#F5F7FF' : '#FAFBFC' }}>
              <input type="checkbox" required checked={agreed} onChange={e => setAgreed(e.target.checked)}
                style={{ accentColor: '#4F46E5', width: 16, height: 16, marginTop: 1, flexShrink: 0 }}/>
              <span style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.55 }}>
                I agree to the{' '}
                <a href="/terms" target="_blank" rel="noopener" style={{ color: '#4F46E5', fontWeight: 600 }}>Terms and Conditions</a>
                {' '}and the{' '}
                <a href="/privacy" target="_blank" rel="noopener" style={{ color: '#4F46E5', fontWeight: 600 }}>Privacy Policy</a>
              </span>
            </label>

            <button type="submit" disabled={loading} style={{ ...primaryBtn, opacity: loading ? 0.7 : 1 }}>
              {loading ? <><span style={spinner}/> Creating account…</> : 'Create Account →'}
            </button>
          </form>

          <div style={{ marginTop: 20, textAlign: 'center', fontSize: 13, color: '#64748B' }}>
            Already have an account?{' '}
            <button onClick={() => onNavigate('login')}
              style={{ background: 'none', border: 'none', color: '#4F46E5', fontWeight: 600, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>
              Sign in
            </button>
          </div>
        </div>

        <div style={{ textAlign: 'center', marginTop: 20, fontSize: 11, color: '#CBD5E1' }}>
          <a href="/terms" target="_blank" rel="noopener" style={{ color: '#94A3B8' }}>Terms and Conditions</a> · <a href="/privacy" target="_blank" rel="noopener" style={{ color: '#94A3B8' }}>Privacy Policy</a>
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}

const lbl = {
  display: 'block', fontSize: 12, fontWeight: 600, color: '#94A3B8',
  marginBottom: 6, letterSpacing: '0.02em',
}
const inp = {
  width: '100%', boxSizing: 'border-box',
  background: '#FFFFFF', border: '1px solid #E8EAED',
  borderRadius: 10, padding: '11px 14px', fontSize: 14,
  color: '#0F172A', outline: 'none', transition: 'border-color 0.15s',
  fontFamily: 'inherit', minHeight: 44,
}
const primaryBtn = {
  width: '100%', minHeight: 48,
  background: 'linear-gradient(135deg, #4F46E5, #7C3AED)',
  border: 'none', borderRadius: 12, padding: '12px',
  fontSize: 15, fontWeight: 700, color: '#fff',
  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  boxShadow: '0 4px 20px rgba(79,70,229,0.25)', transition: 'opacity 0.15s', fontFamily: 'inherit',
}
const spinner = {
  display: 'inline-block', width: 16, height: 16,
  border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff',
  borderRadius: '50%', animation: 'spin 0.7s linear infinite',
}
