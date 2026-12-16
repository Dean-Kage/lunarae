/* Dashboard banner for the welcome gift (30 days of Starter). Shows only while the gift is
   running, from GET /api/welcome/gift. Can be hidden for the day. */
import { useEffect, useState } from 'react'

const fmt = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

export default function WelcomeGiftBanner({ onDemo }) {
  const [gift, setGift] = useState(null)
  const [hidden, setHidden] = useState(() => {
    try { return sessionStorage.getItem('lunarae_gift_banner_hidden') === '1' } catch { return false }
  })
  useEffect(() => {
    fetch('/api/welcome/gift', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null).then(d => { if (d?.active) setGift(d) }).catch(() => {})
  }, [])
  if (!gift || hidden) return null
  const hide = () => { setHidden(true); try { sessionStorage.setItem('lunarae_gift_banner_hidden', '1') } catch { /* ignore */ } }
  return (
    <div data-tour="welcome-gift" role="status" style={{
      display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 24,
      padding: '16px 20px', borderRadius: 16, border: '1px solid #F4D27A',
      background: 'linear-gradient(135deg,#FFF8E6 0%,#FFFDF6 60%,#F4F2FF 100%)',
      boxShadow: '0 6px 24px rgba(201,154,46,0.12)', fontFamily: "'Inter',-apple-system,sans-serif",
    }}>
      <div style={{ width: 48, height: 48, borderRadius: 14, background: '#fff', border: '1px solid #F4D27A', display: 'grid', placeItems: 'center', fontSize: 26, flexShrink: 0 }}>🎁</div>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontSize: 15.5, fontWeight: 700, color: '#5B3F00' }}>Your welcome gift: 30 days of Starter, free</div>
        <div style={{ fontSize: 13.5, color: '#6B5A2E', marginTop: 3, lineHeight: 1.5 }}>
          Make up to {gift.boes_per_month} Bills of Entry a month until <strong>{fmt(gift.expires_at)}</strong>
          {gift.days_left != null ? ` (${gift.days_left} day${gift.days_left === 1 ? '' : 's'} left)` : ''}. Nothing to pay — afterwards you go back to the Free plan.
        </div>
      </div>
      {onDemo && (
        <button onClick={onDemo} style={{ border: 'none', borderRadius: 10, padding: '9px 16px', fontWeight: 700, fontSize: 13.5, color: '#fff', cursor: 'pointer', background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', whiteSpace: 'nowrap' }}>
          Make a Bill of Entry →
        </button>
      )}
      <button onClick={hide} aria-label="Hide" title="Hide for now" style={{ border: 'none', background: 'none', color: '#9A8550', fontSize: 16, cursor: 'pointer', padding: 4 }}>✕</button>
    </div>
  )
}
