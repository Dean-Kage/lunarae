import { useState, useEffect } from 'react'

const C = {
  bg:      '#F7F8FA',
  white:   '#FFFFFF',
  border:  '#E8EAED',
  text:    '#0F172A',
  muted:   '#64748B',
  light:   '#94A3B8',
  accent:  '#4F46E5',
  green:   '#10B981',
  greenBg: 'rgba(16,185,129,0.06)',
}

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

function fmtDate(d) {
  return d ? new Date(d).toLocaleString() : '—'
}

export default function PaymentSuccess({ onNavigate }) {
  const [payment, setPayment] = useState(null)
  const [loading, setLoading] = useState(true)
  const [printed, setPrinted] = useState(false)
  const ref = getRef()

  useEffect(() => {
    if (!ref) { setLoading(false); return }
    fetch(`/api/payments/paynow/status/${encodeURIComponent(ref)}`, { headers: authHeaders() })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.payment) setPayment(d.payment) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [ref])

  const handlePrint = () => {
    window.print()
    setPrinted(true)
  }

  const handleDownload = () => {
    if (!payment) return
    const lines = [
      '=================================================',
      '          LUNARAE AI — PAYMENT RECEIPT',
      '=================================================',
      `Reference:    ${payment.reference}`,
      `Date:         ${fmtDate(payment.created_at)}`,
      `Customer:     ${payment.customer_name}`,
      `Email:        ${payment.customer_email}`,
      `Amount:       ${fmt(payment.amount)} ${payment.currency}`,
      `Status:       PAID`,
      `Method:       ${payment.payment_method || 'Paynow'}`,
      `Gateway Ref:  ${payment.gateway_reference || '—'}`,
      '-------------------------------------------------',
      'Thank you for your payment.',
      'Lunarae AI — Zimbabwe Customs Intelligence Platform',
    ].join('\n')

    const blob = new Blob([lines], { type: 'text/plain' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = `receipt-${payment.reference}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div style={{ minHeight: '100vh', background: C.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px', fontFamily: "'Inter', sans-serif" }}>
      <div style={{ width: '100%', maxWidth: 480 }}>

        {/* Card */}
        <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 20, padding: '40px 36px', textAlign: 'center', boxShadow: '0 8px 40px rgba(15,23,42,0.06)' }}>

          {/* Green circle */}
          <div style={{
            width: 80, height: 80, borderRadius: '50%',
            background: C.greenBg, border: `2px solid rgba(16,185,129,0.3)`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 24px',
          }}>
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
              <path d="M8 18L15 25L28 11" stroke="#10B981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>

          <h1 style={{ fontSize: 24, fontWeight: 800, color: C.text, margin: '0 0 8px', letterSpacing: '-0.02em' }}>
            Payment Successful
          </h1>
          <p style={{ fontSize: 14, color: C.muted, margin: '0 0 28px' }}>
            Your payment has been confirmed and processed.
          </p>

          {loading && (
            <div style={{ display: 'flex', justifyContent: 'center', margin: '20px 0' }}>
              <div style={{ width: 24, height: 24, border: '2px solid #E8EAED', borderTopColor: C.green, borderRadius: '50%', animation: 'ps-spin 0.7s linear infinite' }} />
            </div>
          )}

          {payment && (
            <div style={{ background: C.greenBg, border: '1px solid rgba(16,185,129,0.2)', borderRadius: 14, padding: '20px 22px', textAlign: 'left', marginBottom: 24 }}>
              <Row label="Receipt No."   value={payment.reference} mono />
              <Row label="Amount"        value={fmt(payment.amount)} bold />
              <Row label="Customer"      value={payment.customer_name} />
              <Row label="Email"         value={payment.customer_email} />
              <Row label="Method"        value={payment.payment_method || 'Paynow'} />
              {payment.gateway_reference && (
                <Row label="Gateway Ref" value={payment.gateway_reference} mono />
              )}
              <Row label="Date"          value={fmtDate(payment.created_at)} last />
            </div>
          )}

          {!payment && !loading && ref && (
            <div style={{ background: C.greenBg, border: '1px solid rgba(16,185,129,0.2)', borderRadius: 14, padding: '16px 20px', marginBottom: 24 }}>
              <p style={{ margin: 0, fontSize: 13, color: C.muted }}>
                Reference: <span style={{ fontFamily: 'monospace', color: C.text, fontWeight: 600 }}>{ref}</span>
              </p>
            </div>
          )}

          {/* Actions */}
          <div style={{ display: 'flex', gap: 10, flexDirection: 'column' }}>
            {payment && (
              <button onClick={handleDownload} style={btnPrimary(C.green)}>
                Download Receipt
              </button>
            )}
            <button onClick={handlePrint} style={btnPrimary(C.accent)}>
              {printed ? 'Printed' : 'Print Receipt'}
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
        @keyframes ps-spin { to { transform: rotate(360deg); } }
        @media print { button { display: none !important; } }
      `}</style>
    </div>
  )
}

function Row({ label, value, mono, bold, last }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: last ? 0 : 10, marginBottom: last ? 0 : 10, borderBottom: last ? 'none' : '1px solid rgba(16,185,129,0.12)', gap: 12 }}>
      <span style={{ fontSize: 12, color: '#64748B', flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 13, color: '#0F172A', fontWeight: bold ? 700 : 500, fontFamily: mono ? 'monospace' : 'inherit', textAlign: 'right', wordBreak: 'break-all' }}>{value || '—'}</span>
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
  cursor: 'pointer', transition: 'border-color 0.15s',
}
