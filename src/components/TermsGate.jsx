/* "Agree to continue" screen for signed-in users who haven't agreed to the current
   Terms and Conditions (existing accounts, Google sign-ups, and everyone after the terms change).
   Shown by App.jsx when user.terms_accepted === false. The terms open in a new tab. */
import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'

export default function TermsGate() {
  const { user, acceptTerms, logout } = useAuth()
  const [ticked, setTicked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const agree = async () => {
    if (!ticked) { setErr('Please tick the box to agree.'); return }
    setBusy(true); setErr('')
    try { await acceptTerms(user.terms_version) } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const first = String(user?.full_name || '').trim().split(/\s+/)[0]

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="terms-gate-title" style={{
      position: 'fixed', inset: 0, zIndex: 2147483000, display: 'grid', placeItems: 'center', padding: 16,
      background: 'rgba(15,23,42,0.55)', backdropFilter: 'blur(6px)', fontFamily: "'Inter',-apple-system,sans-serif",
    }}>
      <div style={{ width: '100%', maxWidth: 460, background: '#fff', borderRadius: 20, padding: '28px 26px', boxShadow: '0 24px 70px rgba(15,23,42,0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
          <img src="/media/lunaraeai_logo.png" alt="" width="34" height="34" style={{ borderRadius: 8 }} />
          <span style={{ fontWeight: 700, fontSize: 16, color: '#15122B' }}>Lunarae <span style={{ color: '#6A45F5' }}>AI</span></span>
        </div>
        <h2 id="terms-gate-title" style={{ margin: 0, fontSize: 21, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
          {first ? `One quick thing, ${first}` : 'One quick thing'}
        </h2>
        <p style={{ margin: '10px 0 0', fontSize: 14.5, lineHeight: 1.65, color: '#475569' }}>
          Before you carry on, please read and agree to our Terms and Conditions. In short: Lunarae helps you prepare
          customs work, and <b>you check everything before you submit it</b> to ZIMRA.
        </p>
        <div style={{ display: 'flex', gap: 14, marginTop: 14, fontSize: 14 }}>
          <a href="/terms" target="_blank" rel="noopener" style={{ color: '#4F46E5', fontWeight: 600 }}>Read the Terms and Conditions ↗</a>
          <a href="/privacy" target="_blank" rel="noopener" style={{ color: '#4F46E5', fontWeight: 600 }}>Privacy Policy ↗</a>
        </div>

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 20, padding: '12px 14px', borderRadius: 12, border: `1px solid ${ticked ? '#C7BFFB' : '#E2E8F0'}`, background: ticked ? '#F6F3FF' : '#F8FAFC', cursor: 'pointer' }}>
          <input type="checkbox" checked={ticked} onChange={e => { setTicked(e.target.checked); setErr('') }}
            style={{ accentColor: '#6A45F5', width: 18, height: 18, marginTop: 1, flexShrink: 0 }} />
          <span style={{ fontSize: 14, color: '#0F172A', lineHeight: 1.5 }}>I have read and agree to the Terms and Conditions and the Privacy Policy.</span>
        </label>
        {err && <div role="alert" style={{ color: '#DC2626', fontSize: 13, marginTop: 10 }}>{err}</div>}

        <button onClick={agree} disabled={busy} style={{
          width: '100%', marginTop: 18, border: 'none', borderRadius: 12, padding: '13px 16px', fontSize: 15, fontWeight: 700, color: '#fff',
          background: ticked ? 'linear-gradient(135deg,#4F46E5,#7C3AED)' : '#A5A1C9', cursor: busy ? 'wait' : 'pointer', fontFamily: 'inherit',
        }}>{busy ? 'Saving…' : 'Agree and continue'}</button>
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <button onClick={logout} style={{ background: 'none', border: 'none', color: '#64748B', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>
            Not now — sign out
          </button>
        </div>
      </div>
    </div>
  )
}
