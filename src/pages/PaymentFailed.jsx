import { useState, useEffect } from 'react'

const C = {
  bg:     '#F7F8FA',
  white:  '#FFFFFF',
  border: '#E8EAED',
  text:   '#0F172A',
  muted:  '#64748B',
  light:  '#94A3B8',
  accent: '#4F46E5',
  red:    '#EF4444',
  redBg:  'rgba(239,68,68,0.06)',
}

function authHeaders() {
  const t = localStorage.getItem('lunarae_auth_token')
  return { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }
}

function getRef() {
  return new URLSearchParams(window.location.search).get('reference') || null
}

function getReason() {
  return new URLSearchParams(window.location.search).get('reason') || null
}

function fmt(n) {
  return `USD ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export default function PaymentFailed({ onNavigate }) {
  const [payment, setPayment] = useState(null)
  const [loading, setLoading] = useState(true)
  const ref    = getRef()
  const reason = getReason()

  useEffect(() => {
    if (!ref) { setLoading(false); return }
    fetch(`/api/payments/paynow/status/${encodeURIComponent(ref)}`, { headers: authHeaders() })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.payment) setPayment(d.payment) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [ref])

  const handleRetry = () => {
    // Navigate back to checkout / payment page so user can try again
    onNavigate('checkout')
  }

  return (
    <div style={{ minHeight: '100vh', background: C.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px', fontFamily: "'Inter', sans-serif" }}>
      <div style={{ width: '100%', maxWidth: 480 }}>

        {/* Card */}
        <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 20, padding: '40px 36px', textAlign: 'center', boxShadow: '0 8px 40px rgba(15,23,42,0.06)' }}>

          {/* Red X circle */}
          <div style={{
            width: 80, height: 80, borderRadius: '50%',
            background: C.redBg, border: '2px solid rgba(239,68,68,0.3)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 24px',
          }}>
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <path d="M10 10L22 22M22 10L10 22" stroke="#EF4444" strokeWidth="2.8" strokeLinecap="round" />
            </svg>
          </div>

          <h1 style={{ fontSize: 24, fontWeight: 800, color: C.text, margin: '0 0 8px', letterSpacing: '-0.02em' }}>
            Payment Failed
          </h1>
          <p style={{ fontSize: 14, color: C.muted, margin: '0 0 24px' }}>
            We were unable to complete your payment. No money has been charged.
          </p>

          {/* Reason block */}
          {(reason || (!loading && payment?.status !== 'completed')) && (
            <div style={{ background: C.redBg, border: '1px solid rgba(239,68,68,0.2)', borderRadius: 12, padding: '14px 18px', marginBottom: 24, textAlign: 'left' }}>
              <p style={{ margin: 0, fontSize: 13, color: C.red, fontWeight: 600 }}>
                Reason:&nbsp;
                <span style={{ fontWeight: 500, color: C.muted }}>
                  {reason || 'Payment was cancelled or declined by the gateway.'}
                </span>
              </p>
              {ref && (
                <p style={{ margin: '8px 0 0', fontSize: 12, color: C.light }}>
                  Reference: <span style={{ fontFamily: 'monospace', color: C.muted }}>{ref}</span>
                </p>
              )}
            </div>
          )}

          {loading && ref && (
            <div style={{ display: 'flex', justifyContent: 'center', margin: '12px 0 24px' }}>
              <div style={{ width: 22, height: 22, border: '2px solid #E8EAED', borderTopColor: C.red, borderRadius: '50%', animation: 'pf-spin 0.7s linear infinite' }} />
            </div>
          )}

          {/* Info box */}
          <div style={{ background: '#F7F8FA', border: '1px solid #E8EAED', borderRadius: 12, padding: '14px 18px', marginBottom: 24, textAlign: 'left' }}>
            <p style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 600, color: C.text }}>What can you do?</p>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: C.muted, lineHeight: 1.7 }}>
              <li>Check your EcoCash/bank balance and try again</li>
              <li>Ensure your card details are correct</li>
              <li>Try a different payment method</li>
              <li>Contact support if the issue persists</li>
            </ul>
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', gap: 10, flexDirection: 'column' }}>
            <button onClick={handleRetry} style={btnPrimary(C.accent)}>
              Retry Payment
            </button>
            <button onClick={() => onNavigate('home')} style={btnSecondary}>
              Return to Dashboard
            </button>
          </div>
        </div>

        {/* Footer */}
        <p style={{ textAlign: 'center', marginTop: 20, fontSize: 12, color: C.light }}>
          Lunarae AI — Zimbabwe Customs Intelligence Platform
        </p>
      </div>

      <style>{`
        @keyframes pf-spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  )
}

function btnPrimary(bg) {
  return {
    width: '100%', padding: '13px 20px', border: 'none', borderRadius: 10,
    background: bg, color: '#FFFFFF', fontSize: 14, fontWeight: 700,
    cursor: 'pointer', transition: 'filter 0.15s',
  }
}

const btnSecondary = {
  width: '100%', padding: '12px 20px',
  border: '1px solid #E8EAED', borderRadius: 10,
  background: '#FFFFFF', color: '#64748B', fontSize: 14, fontWeight: 600,
  cursor: 'pointer',
}
