import { useState, useEffect, useRef } from 'react'

const C = {
  bg:       '#F7F8FA',
  white:    '#FFFFFF',
  border:   '#E8EAED',
  text:     '#0F172A',
  muted:    '#64748B',
  light:    '#94A3B8',
  accent:   '#4F46E5',
  amber:    '#F59E0B',
  amberBg:  'rgba(245,158,11,0.06)',
}

const POLL_INTERVAL_MS = 4000
const MAX_POLLS        = 60  // 4 min total before giving up

function authHeaders() {
  const t = localStorage.getItem('lunarae_auth_token')
  return { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }
}

function getRef() {
  return new URLSearchParams(window.location.search).get('reference') || null
}

function fmt(n) {
  return `USD ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export default function PaymentPending({ onNavigate }) {
  const [status,   setStatus]   = useState('processing')
  const [payment,  setPayment]  = useState(null)
  const [polls,    setPolls]    = useState(0)
  const [dots,     setDots]     = useState('.')
  const timerRef = useRef(null)
  const ref = getRef()

  const poll = async () => {
    if (!ref) return
    try {
      const res  = await fetch(`/api/payments/paynow/status/${encodeURIComponent(ref)}`, { headers: authHeaders() })
      const data = res.ok ? await res.json() : null
      if (data?.payment) {
        setPayment(data.payment)
        const s = data.payment.status
        if (s === 'completed') {
          setStatus('completed')
          clearInterval(timerRef.current)
          // Auto-redirect to success page after 1.5s
          setTimeout(() => {
            window.location.href = `/payment/success?reference=${encodeURIComponent(ref)}`
          }, 1500)
          return
        }
        if (s === 'failed' || s === 'cancelled') {
          setStatus('failed')
          clearInterval(timerRef.current)
          setTimeout(() => {
            window.location.href = `/payment/failed?reference=${encodeURIComponent(ref)}`
          }, 1500)
          return
        }
      }
    } catch { /* network hiccup — keep polling */ }

    setPolls(p => {
      const next = p + 1
      if (next >= MAX_POLLS) {
        clearInterval(timerRef.current)
        setStatus('timeout')
      }
      return next
    })
  }

  // Animated dots: . → .. → ...
  useEffect(() => {
    const id = setInterval(() => setDots(d => d.length >= 3 ? '.' : d + '.'), 600)
    return () => clearInterval(id)
  }, [])

  // Start polling immediately + on interval
  useEffect(() => {
    if (!ref) return
    poll()
    timerRef.current = setInterval(poll, POLL_INTERVAL_MS)
    return () => clearInterval(timerRef.current)
  }, [ref]) // eslint-disable-line

  const secondsLeft = Math.max(0, (MAX_POLLS - polls) * (POLL_INTERVAL_MS / 1000))
  const isActive    = status === 'processing'

  return (
    <div style={{ minHeight: '100vh', background: C.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px', fontFamily: "'Inter', sans-serif" }}>
      <div style={{ width: '100%', maxWidth: 480 }}>

        {/* Card */}
        <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 20, padding: '40px 36px', textAlign: 'center', boxShadow: '0 8px 40px rgba(15,23,42,0.06)' }}>

          {/* Status icon */}
          {status === 'processing' && (
            <div style={{ margin: '0 auto 24px', position: 'relative', width: 80, height: 80 }}>
              <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '2px solid rgba(79,70,229,0.15)', background: 'rgba(79,70,229,0.04)' }} />
              <div style={{ position: 'absolute', inset: 4, borderRadius: '50%', border: '3px solid transparent', borderTopColor: C.accent, animation: 'pp-spin 1s linear infinite' }} />
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" stroke={C.accent} strokeWidth="2" strokeLinecap="round" />
                </svg>
              </div>
            </div>
          )}

          {status === 'completed' && (
            <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'rgba(16,185,129,0.06)', border: '2px solid rgba(16,185,129,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                <path d="M8 18L15 25L28 11" stroke="#10B981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          )}

          {(status === 'failed' || status === 'timeout') && (
            <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'rgba(239,68,68,0.06)', border: '2px solid rgba(239,68,68,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                <path d="M10 10L22 22M22 10L10 22" stroke="#EF4444" strokeWidth="2.8" strokeLinecap="round" />
              </svg>
            </div>
          )}

          {/* Title */}
          <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: '0 0 8px', letterSpacing: '-0.02em' }}>
            {status === 'processing' && `Checking payment${dots}`}
            {status === 'completed' && 'Payment Confirmed!'}
            {status === 'failed'    && 'Payment Failed'}
            {status === 'timeout'   && 'Check Timed Out'}
          </h1>

          <p style={{ fontSize: 14, color: C.muted, margin: '0 0 24px' }}>
            {status === 'processing' && 'Please wait while we confirm your payment with Paynow. Do not close this window.'}
            {status === 'completed'  && 'Your payment was successful. Redirecting to your receipt…'}
            {status === 'failed'     && 'Payment was not completed. Redirecting…'}
            {status === 'timeout'    && 'We could not confirm your payment automatically. Please check below.'}
          </p>

          {/* Payment summary */}
          {payment && (
            <div style={{ background: C.amberBg, border: '1px solid rgba(245,158,11,0.2)', borderRadius: 12, padding: '16px 20px', marginBottom: 20, textAlign: 'left' }}>
              <Row label="Reference" value={payment.reference} mono />
              {payment.amount && <Row label="Amount"    value={fmt(payment.amount)} bold />}
              <Row label="Status"    value={payment.status}  last />
            </div>
          )}

          {/* Progress bar */}
          {isActive && (
            <div style={{ marginBottom: 20 }}>
              <div style={{ background: '#E8EAED', borderRadius: 6, height: 4, overflow: 'hidden', marginBottom: 8 }}>
                <div style={{
                  height: '100%', borderRadius: 6,
                  background: `linear-gradient(90deg, ${C.accent}, #7C3AED)`,
                  width: `${Math.min(100, (polls / MAX_POLLS) * 100)}%`,
                  transition: 'width 0.4s ease',
                }} />
              </div>
              <p style={{ margin: 0, fontSize: 12, color: C.light }}>
                Checking every {POLL_INTERVAL_MS / 1000}s · {secondsLeft > 0 ? `${Math.round(secondsLeft)}s remaining` : 'Last attempt…'}
              </p>
            </div>
          )}

          {/* Timeout / manual check */}
          {status === 'timeout' && (
            <div style={{ background: '#F7F8FA', border: '1px solid #E8EAED', borderRadius: 12, padding: '14px 18px', marginBottom: 20, textAlign: 'left' }}>
              <p style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 600, color: C.text }}>What to do next</p>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: C.muted, lineHeight: 1.7 }}>
                <li>Check your EcoCash/bank for a debit notification</li>
                <li>If charged, contact support with reference: <span style={{ fontFamily: 'monospace', color: C.accent }}>{ref}</span></li>
                <li>If not charged, you can safely retry</li>
              </ul>
            </div>
          )}

          {/* Actions */}
          <div style={{ display: 'flex', gap: 10, flexDirection: 'column' }}>
            {status === 'timeout' && (
              <>
                <button onClick={() => { setStatus('processing'); setPolls(0); poll(); timerRef.current = setInterval(poll, POLL_INTERVAL_MS) }} style={btnPrimary(C.accent)}>
                  Check Again
                </button>
                <button onClick={() => onNavigate('checkout')} style={btnSecondary}>
                  Retry Payment
                </button>
              </>
            )}
            <button onClick={() => onNavigate('home')} style={btnSecondary}>
              Return to Dashboard
            </button>
          </div>
        </div>

        <p style={{ textAlign: 'center', marginTop: 20, fontSize: 12, color: C.light }}>
          Lunarae AI — Zimbabwe Customs Intelligence Platform
        </p>
      </div>

      <style>{`
        @keyframes pp-spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  )
}

function Row({ label, value, mono, bold, last }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: last ? 0 : 10, marginBottom: last ? 0 : 10, borderBottom: last ? 'none' : '1px solid rgba(245,158,11,0.12)', gap: 12 }}>
      <span style={{ fontSize: 12, color: '#64748B', flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 13, color: '#0F172A', fontWeight: bold ? 700 : 500, fontFamily: mono ? 'monospace' : 'inherit', textAlign: 'right', wordBreak: 'break-all' }}>{value || '—'}</span>
    </div>
  )
}

function btnPrimary(bg) {
  return {
    width: '100%', padding: '13px 20px', border: 'none', borderRadius: 10,
    background: bg, color: '#FFFFFF', fontSize: 14, fontWeight: 700,
    cursor: 'pointer',
  }
}

const btnSecondary = {
  width: '100%', padding: '12px 20px',
  border: '1px solid #E8EAED', borderRadius: 10,
  background: '#FFFFFF', color: '#64748B', fontSize: 14, fontWeight: 600,
  cursor: 'pointer',
}
