import { useState } from 'react'
import { API } from '../config/api.js'

export default function ForgotPassword({ onNavigate }) {
  const [step,     setStep]    = useState('request') // 'request' | 'reset' | 'done'
  const [email,    setEmail]   = useState('')
  const [code,     setCode]    = useState('')
  const [newPass,  setNewPass] = useState('')
  const [confPass, setConfPass] = useState('')
  const [devCode,  setDevCode] = useState('')
  const [error,    setError]   = useState('')
  const [loading,  setLoading] = useState(false)
  const [showPass, setShowPass] = useState(false)

  const requestReset = async (e) => {
    e.preventDefault()
    setError(''); setLoading(true)
    try {
      const res  = await fetch(`${API}/api/auth/forgot-password`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      if (data.dev_code) setDevCode(data.dev_code)
      setStep('reset')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const doReset = async (e) => {
    e.preventDefault()
    setError('')
    if (newPass !== confPass) { setError('Passwords do not match'); return }
    setLoading(true)
    try {
      const res  = await fetch(`${API}/api/auth/reset-password`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), code: code.trim(), password: newPass, confirm_password: confPass }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setStep('done')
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
      fontFamily: "'Inter', -apple-system, sans-serif", padding: '24px 16px',
    }}>
      <div style={{
        position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none',
        background: 'radial-gradient(ellipse at 50% 0%, rgba(79,70,229,0.05) 0%, transparent 60%)',
      }}/>

      <div style={{ width: '100%', maxWidth: 420, position: 'relative', zIndex: 1 }}>

        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{
            width: 48, height: 48, borderRadius: 12,
            background: '#ffffff', // Changed from purple gradient to white to match your logo asset
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 12px', 
            boxShadow: '0 8px 24px rgba(0,0,0,0.05)', // Softened shadow to blend cleanly with the white wrapper
            overflow: 'hidden', // Masks the square logo asset edges within the 12px rounded corners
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
          <div style={{ fontSize: 20, fontWeight: 700, color: '#0F172A' }}>Reset password</div>
        </div>

        <div style={{
          background: '#FFFFFF', border: '1px solid #E8EAED',
          borderRadius: 20, padding: '32px 28px',
          boxShadow: '0 8px 32px rgba(15,23,42,0.08)',
        }}>

          {step === 'done' && (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 40, marginBottom: 16 }}>✅</div>
              <div style={{ fontSize: 16, fontWeight: 600, color: '#0F172A', marginBottom: 8 }}>Password reset!</div>
              <div style={{ fontSize: 13, color: '#64748B', marginBottom: 24 }}>You can now sign in with your new password.</div>
              <button onClick={() => onNavigate('login')} style={primaryBtn}>Back to Sign In</button>
            </div>
          )}

          {step === 'request' && (
            <>
              <p style={{ fontSize: 13, color: '#64748B', marginBottom: 24 }}>
                Enter your email address and we'll send you a reset code.
              </p>
              {error && <ErrBox>{error}</ErrBox>}
              <form onSubmit={requestReset}>
                <div style={{ marginBottom: 20 }}>
                  <label style={lbl}>Email Address</label>
                  <input type="email" required value={email} onChange={e => setEmail(e.target.value)}
                    placeholder="you@company.com" style={inp}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}/>
                </div>
                <button type="submit" disabled={loading} style={{ ...primaryBtn, opacity: loading ? 0.7 : 1 }}>
                  {loading ? <><span style={spinner}/> Sending…</> : 'Send reset code →'}
                </button>
              </form>
            </>
          )}

          {step === 'reset' && (
            <>
              <p style={{ fontSize: 13, color: '#64748B', marginBottom: 16 }}>
                Enter the 6-character code sent to <strong style={{ color: '#4F46E5' }}>{email}</strong> and your new password.
              </p>
              {devCode && (
                <div style={{
                  background: 'rgba(79,70,229,0.06)', border: '1px solid rgba(79,70,229,0.2)',
                  borderRadius: 10, padding: '10px 14px', marginBottom: 16, textAlign: 'center',
                }}>
                  <div style={{ fontSize: 11, color: '#94A3B8', marginBottom: 4 }}>DEV — Reset Code (check server console)</div>
                  <div style={{ fontSize: 22, fontWeight: 700, color: '#4F46E5', letterSpacing: '0.2em', fontFamily: 'JetBrains Mono, monospace' }}>{devCode}</div>
                </div>
              )}
              {error && <ErrBox>{error}</ErrBox>}
              <form onSubmit={doReset}>
                <div style={{ marginBottom: 16 }}>
                  <label style={lbl}>Reset Code</label>
                  <input type="text" required value={code} onChange={e => setCode(e.target.value.toUpperCase())}
                    placeholder="ABC123" maxLength={6}
                    style={{ ...inp, letterSpacing: '0.15em', textAlign: 'center', fontFamily: 'JetBrains Mono, monospace' }}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}/>
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label style={lbl}>New Password</label>
                  <input type={showPass ? 'text' : 'password'} required value={newPass} onChange={e => setNewPass(e.target.value)}
                    placeholder="Min. 8 characters" style={inp}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}/>
                </div>
                <div style={{ marginBottom: 20 }}>
                  <label style={lbl}>Confirm New Password</label>
                  <input type={showPass ? 'text' : 'password'} required value={confPass} onChange={e => setConfPass(e.target.value)}
                    placeholder="Repeat password" style={inp}
                    onFocus={e => e.target.style.borderColor = '#4F46E5'}
                    onBlur={e  => e.target.style.borderColor = '#E8EAED'}/>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20, cursor: 'pointer' }}>
                  <input type="checkbox" checked={showPass} onChange={e => setShowPass(e.target.checked)}
                    style={{ accentColor: '#4F46E5' }}/>
                  <span style={{ fontSize: 12, color: '#64748B' }}>Show passwords</span>
                </label>
                <button type="submit" disabled={loading} style={{ ...primaryBtn, opacity: loading ? 0.7 : 1 }}>
                  {loading ? <><span style={spinner}/> Resetting…</> : 'Reset Password →'}
                </button>
              </form>
            </>
          )}

          {step !== 'done' && (
            <div style={{ marginTop: 20, textAlign: 'center' }}>
              <button onClick={() => onNavigate('login')}
                style={{ background: 'none', border: 'none', color: '#64748B', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>
                ← Back to Sign In
              </button>
            </div>
          )}
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}

function ErrBox({ children }) {
  return (
    <div style={{
      background: 'rgba(239,68,68,0.07)', border: '1px solid rgba(239,68,68,0.2)',
      borderRadius: 10, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#DC2626',
    }}>{children}</div>
  )
}

const lbl = { display: 'block', fontSize: 12, fontWeight: 600, color: '#94A3B8', marginBottom: 6 }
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
  fontSize: 15, fontWeight: 700, color: '#fff', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  boxShadow: '0 4px 20px rgba(79,70,229,0.25)', fontFamily: 'inherit',
}
const spinner = {
  display: 'inline-block', width: 16, height: 16,
  border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff',
  borderRadius: '50%', animation: 'spin 0.7s linear infinite',
}
