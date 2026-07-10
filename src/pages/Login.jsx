import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'

export default function Login({ onNavigate }) {
  const { login } = useAuth()
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [error,    setError]    = useState('')
  const [loading,  setLoading]  = useState(false)
  const [showPass, setShowPass] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login(email.trim(), password)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh', background: '#F7F8FA',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Inter', -apple-system, sans-serif",
      padding: '24px 16px',
    }}>
      {/* Subtle background decoration */}
      <div style={{
        position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none',
        background: 'radial-gradient(ellipse at 50% 0%, rgba(79,70,229,0.05) 0%, transparent 60%)',
      }}/>

      <div style={{ width: '100%', maxWidth: 440, position: 'relative', zIndex: 1 }}>

        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 36 }}>
          <div style={{
            width: 52, height: 52, borderRadius: 14,
            background: '#ffffff', // Changed from purple gradient to white to match your logo
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 14px', 
            boxShadow: '0 8px 24px rgba(0,0,0,0.05)', // Optional: softened shadow to blend with white background
            overflow: 'hidden', // Ensures the image masks perfectly within the 14px rounded corners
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
          <div style={{ fontSize: 22, fontWeight: 700, color: '#0F172A', letterSpacing: '-0.01em' }}>Lunarae</div>
          <div style={{ fontSize: 12, color: '#94A3B8', letterSpacing: '0.1em', textTransform: 'uppercase', marginTop: 2 }}>BOE Intelligence</div>
        </div>

        {/* Card */}
        <div style={{
          background: '#FFFFFF',
          border: '1px solid #E8EAED',
          borderRadius: 20,
          padding: '36px 32px',
          boxShadow: '0 8px 32px rgba(15,23,42,0.08)',
        }}>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: '#0F172A', marginBottom: 6 }}>Sign in to your account</h1>
          <p style={{ fontSize: 13, color: '#64748B', marginBottom: 28 }}>
            Zimbabwe Customs Intelligence Platform
          </p>

          {error && (
            <div style={{
              background: 'rgba(239,68,68,0.07)', border: '1px solid rgba(239,68,68,0.2)',
              borderRadius: 10, padding: '10px 14px', marginBottom: 20,
              fontSize: 13, color: '#DC2626',
            }}>
              {error}
            </div>
          )}

          <form onSubmit={submit}>
            <div style={{ marginBottom: 18 }}>
              <label style={lbl}>Email address</label>
              <input
                type="email" required autoComplete="email" autoFocus
                value={email} onChange={e => setEmail(e.target.value)}
                placeholder="you@company.com"
                style={inp}
                onFocus={e => e.target.style.borderColor = '#4F46E5'}
                onBlur={e  => e.target.style.borderColor = '#E8EAED'}
              />
            </div>

            <div style={{ marginBottom: 24 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={lbl}>Password</label>
                <button type="button" onClick={() => onNavigate('forgot')}
                  style={{ background: 'none', border: 'none', fontSize: 12, color: '#4F46E5', cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>
                  Forgot password?
                </button>
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPass ? 'text' : 'password'} required autoComplete="current-password"
                  value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{ ...inp, paddingRight: 44 }}
                  onFocus={e => e.target.style.borderColor = '#4F46E5'}
                  onBlur={e  => e.target.style.borderColor = '#E8EAED'}
                />
                <button type="button" onClick={() => setShowPass(v => !v)}
                  style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                    background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', fontSize: 13, padding: '4px' }}>
                  {showPass ? '🙈' : '👁'}
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading} style={{ ...primaryBtn, opacity: loading ? 0.7 : 1 }}>
              {loading ? <><span style={spinner}/> Signing in…</> : 'Sign in →'}
            </button>
          </form>

          <div style={{ marginTop: 20, textAlign: 'center', fontSize: 13, color: '#64748B' }}>
            Don't have an account?{' '}
            <button onClick={() => onNavigate('register')}
              style={{ background: 'none', border: 'none', color: '#4F46E5', fontWeight: 600, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>
              Register
            </button>
          </div>
        </div>

        <div style={{ textAlign: 'center', marginTop: 24, fontSize: 11, color: '#CBD5E1' }}>
          For use by licensed Zimbabwe customs clearing agents only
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
  borderRadius: 10, padding: '12px 14px', fontSize: 14,
  color: '#0F172A', outline: 'none', transition: 'border-color 0.15s',
  fontFamily: 'inherit', minHeight: 44,
}
const primaryBtn = {
  width: '100%', minHeight: 48,
  background: 'linear-gradient(135deg, #4F46E5, #7C3AED)',
  border: 'none', borderRadius: 12, padding: '13px',
  fontSize: 15, fontWeight: 700, color: '#fff',
  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  boxShadow: '0 4px 20px rgba(79,70,229,0.25)',
  transition: 'opacity 0.15s', fontFamily: 'inherit',
}
const spinner = {
  display: 'inline-block', width: 16, height: 16,
  border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff',
  borderRadius: '50%', animation: 'spin 0.7s linear infinite',
}
