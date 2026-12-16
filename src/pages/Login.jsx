import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useAuth } from '../context/AuthContext.jsx'
import { API }     from '../config/api.js'

// ── Design tokens ─────────────────────────────────────────────
const T = {
  bg:       '#F7F8FA',
  card:     '#FFFFFF',
  navy:     '#0F172A',
  mid:      '#334155',
  slate:    '#64748B',
  dim:      '#94A3B8',
  border:   '#E2E8F0',
  indigo:   '#4F46E5',
  error:    '#DC2626',
  errorBg:  'rgba(239,68,68,0.07)',
  errorBdr: 'rgba(239,68,68,0.2)',
}

const ease = [0.16, 1, 0.3, 1]

// ── Google Identity Services ──────────────────────────────────
// GIS loads once per page — reused across remounts.
let _gisPromise = null
function loadGIS() {
  if (typeof window === 'undefined') return Promise.resolve()
  if (window.google?.accounts?.id) return Promise.resolve()
  if (_gisPromise) return _gisPromise
  _gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.defer = true
    s.onload  = resolve
    s.onerror = () => reject(new Error('Failed to load Google Sign-In'))
    document.head.appendChild(s)
  })
  return _gisPromise
}

// ── Google Sign-In Button ─────────────────────────────────────
// Renders Google's own branded button via GIS. If VITE_GOOGLE_CLIENT_ID is
// not set the component returns null so nothing breaks.
function GoogleButton({ onCredential, onError, disabled }) {
  const ref  = useRef(null)
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID

  useEffect(() => {
    if (!clientId || !ref.current) return
    let cancelled = false

    loadGIS()
      .then(() => {
        if (cancelled || !window.google || !ref.current) return
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response?.credential) onCredential(response.credential)
            else onError('Google did not return a valid credential.')
          },
        })
        const w = Math.min(ref.current.offsetWidth || 360, 400)
        window.google.accounts.id.renderButton(ref.current, {
          type: 'standard', theme: 'outline', size: 'large',
          text: 'continue_with', shape: 'pill',
          width: w, logo_alignment: 'left',
        })
      })
      .catch(() => {
        if (!cancelled) onError('Could not load Google Sign-In. Check your connection.')
      })

    return () => { cancelled = true }
  }, [clientId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!clientId) return null

  return (
    <div
      ref={ref}
      style={{
        width: '100%',
        display: 'flex',
        justifyContent: 'center',
        opacity: disabled ? 0.5 : 1,
        pointerEvents: disabled ? 'none' : 'auto',
        minHeight: 44,
      }}
    />
  )
}

// ── Login page ────────────────────────────────────────────────
export default function Login({ onNavigate }) {
  const { login } = useAuth()
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID

  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [error,    setError]    = useState('')
  const [loading,  setLoading]  = useState(false)
  const [gLoading, setGLoading] = useState(false)
  const [focused,  setFocused]  = useState(null)

  // ── Email / password login ──────────────────────────────────
  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!email.trim() || !password) {
      setError('Email and password are required')
      return
    }
    setLoading(true)
    try {
      await login(email.trim(), password)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  // ── Google Sign-In ──────────────────────────────────────────
  const handleGoogleCredential = async (credential) => {
    setGLoading(true)
    setError('')
    try {
      const res = await fetch(`${API}/api/auth/sso/google`, {
        method:      'POST',
        credentials: 'include',
        headers:     { 'Content-Type': 'application/json' },
        body:        JSON.stringify({ credential }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Google sign-in failed')
      // Cookie is now set — reload so AuthContext picks up the new session
      window.location.reload()
    } catch (err) {
      setError(err.message)
      setGLoading(false)
    }
  }

  const inputStyle = (name) => ({
    width: '100%',
    boxSizing: 'border-box',
    background: '#FAFBFC',
    border: `1.5px solid ${focused === name ? T.indigo : T.border}`,
    borderRadius: 10,
    padding: '11px 14px',
    fontSize: 14,
    color: T.navy,
    outline: 'none',
    transition: 'border-color 0.15s',
    fontFamily: 'inherit',
    minHeight: 44,
  })

  const busy = loading || gLoading

  return (
    <div style={{
      minHeight: '100vh',
      background: T.bg,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
      padding: '24px 16px',
      position: 'relative',
    }}>
      {/* Subtle radial glow */}
      <div style={{
        position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none',
        background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(79,70,229,0.06) 0%, transparent 70%)',
      }} />

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease }}
        style={{ width: '100%', maxWidth: 400, position: 'relative', zIndex: 1 }}
      >
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <motion.div
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.4, ease, delay: 0.05 }}
            style={{
              width: 48, height: 48, borderRadius: 13,
              background: T.card,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 12px',
              boxShadow: '0 2px 12px rgba(15,23,42,0.08), 0 0 0 1px rgba(15,23,42,0.05)',
              overflow: 'hidden',
            }}
          >
            <img
              src="/media/lunaraeai_logo.png"
              alt="Lunarae AI"
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          </motion.div>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.12, duration: 0.35 }}
          >
            <div style={{ fontSize: 20, fontWeight: 700, color: T.navy, letterSpacing: '-0.02em' }}>
              Lunarae AI
            </div>
            <div style={{ fontSize: 11, color: T.dim, letterSpacing: '0.1em', textTransform: 'uppercase', marginTop: 2 }}>
              BOE Intelligence Platform
            </div>
          </motion.div>
        </div>

        {/* Card */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease, delay: 0.08 }}
          style={{
            background: T.card,
            border: `1px solid ${T.border}`,
            borderRadius: 18,
            padding: '32px 28px 28px',
            boxShadow: '0 4px 24px rgba(15,23,42,0.07)',
          }}
        >
          <h1 style={{ fontSize: 17, fontWeight: 700, color: T.navy, marginBottom: 2, letterSpacing: '-0.01em' }}>
            Sign in to your account
          </h1>
          <p style={{ fontSize: 13, color: T.slate, marginBottom: 24 }}>
            Zimbabwe Customs Intelligence Platform
          </p>

          {/* Error banner */}
          <AnimatePresence mode="wait">
            {error && (
              <motion.div
                key="err"
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: 'auto', marginBottom: 16 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                transition={{ duration: 0.2 }}
                style={{
                  background: T.errorBg, border: `1px solid ${T.errorBdr}`,
                  borderRadius: 9, padding: '9px 13px',
                  fontSize: 13, color: T.error, overflow: 'hidden',
                }}
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Google Sign-In ── */}
          {googleClientId && (
            <>
              <GoogleButton
                onCredential={handleGoogleCredential}
                onError={setError}
                disabled={busy}
              />
              {gLoading && (
                <div style={{ textAlign: 'center', fontSize: 12, color: T.slate, marginTop: 8 }}>
                  <span style={spinnerStyle} /> Signing in with Google…
                </div>
              )}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 10,
                margin: '20px 0', color: T.dim, fontSize: 11,
                fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em',
              }}>
                <div style={{ flex: 1, height: 1, background: T.border }} />
                or
                <div style={{ flex: 1, height: 1, background: T.border }} />
              </div>
            </>
          )}

          {/* ── Email / password form ── */}
          <form onSubmit={submit}>
            <div style={{ marginBottom: 16 }}>
              <label style={labelStyle}>Email address</label>
              <input
                type="email" required autoComplete="email"
                autoFocus={!googleClientId}
                value={email} onChange={e => setEmail(e.target.value)}
                placeholder="you@company.com"
                style={inputStyle('email')}
                onFocus={() => setFocused('email')}
                onBlur={() => setFocused(null)}
              />
            </div>

            <div style={{ marginBottom: 22 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label style={{ ...labelStyle, marginBottom: 0 }}>Password</label>
                <button
                  type="button" onClick={() => onNavigate('forgot')}
                  style={{ background: 'none', border: 'none', fontSize: 12, color: T.indigo, cursor: 'pointer', padding: 0, fontFamily: 'inherit', fontWeight: 500 }}
                >
                  Forgot password?
                </button>
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPass ? 'text' : 'password'} required autoComplete="current-password"
                  value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{ ...inputStyle('password'), paddingRight: 44 }}
                  onFocus={() => setFocused('password')}
                  onBlur={() => setFocused(null)}
                />
                <button
                  type="button" onClick={() => setShowPass(v => !v)}
                  aria-label={showPass ? 'Hide password' : 'Show password'}
                  style={{
                    position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                    background: 'none', border: 'none', color: T.dim, cursor: 'pointer',
                    fontSize: 13, padding: '4px', lineHeight: 1,
                  }}
                >
                  {showPass ? '🙈' : '👁'}
                </button>
              </div>
            </div>

            <motion.button
              type="submit"
              disabled={busy}
              whileTap={{ scale: busy ? 1 : 0.98 }}
              style={{
                width: '100%', minHeight: 46,
                background: 'linear-gradient(135deg, #4F46E5, #7C3AED)',
                border: 'none', borderRadius: 11,
                fontSize: 14, fontWeight: 700, color: '#fff',
                cursor: busy ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                boxShadow: '0 4px 16px rgba(79,70,229,0.3)',
                transition: 'opacity 0.15s',
                fontFamily: 'inherit',
                opacity: busy ? 0.7 : 1,
              }}
            >
              {loading
                ? <><span style={spinnerStyle} /> Signing in…</>
                : 'Sign in'
              }
            </motion.button>
          </form>

          {/* Register link */}
          <div style={{ marginTop: 20, textAlign: 'center', fontSize: 13, color: T.slate }}>
            New to Lunarae?{' '}
            <button
              type="button" onClick={() => onNavigate('register')}
              style={{ background: 'none', border: 'none', color: T.indigo, fontWeight: 600, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit', padding: 0 }}
            >
              Create an account
            </button>
          </div>
        </motion.div>

        {/* Footer */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3, duration: 0.4 }}
          style={{ textAlign: 'center', marginTop: 20, fontSize: 11, color: T.dim, lineHeight: 1.5 }}
        >
          For licensed Zimbabwe customs clearing agents
        </motion.div>
      </motion.div>

      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}

const labelStyle = {
  display: 'block', fontSize: 12, fontWeight: 600,
  color: '#94A3B8', marginBottom: 6, letterSpacing: '0.02em',
}

const spinnerStyle = {
  display: 'inline-block', width: 15, height: 15,
  border: '2px solid rgba(255,255,255,0.3)',
  borderTopColor: '#fff', borderRadius: '50%',
  animation: 'spin 0.7s linear infinite',
  verticalAlign: 'middle',
}
