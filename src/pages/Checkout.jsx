import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Lock, ShieldCheck, CreditCard, Building2, Mail, Phone,
  CheckCircle, BadgeCheck, Landmark, Sparkles, Receipt,
  ChevronRight, Check, X, AlertCircle, Loader2, ArrowLeft,
  User, Users, FileText, Globe, Shield, Smartphone, Zap,
  Star
} from 'lucide-react'

/* ─── Constants (UNCHANGED) ─────────────────────────────────── */
const PLANS = {
  starter:      { label: 'Starter',      price: 49,  boes: '50 BOEs/month',   users: '10 users',        color: '#3b82f6' },
  professional: { label: 'Professional', price: 149, boes: 'Unlimited BOEs',  users: '25 users',        color: '#8b5cf6' },
  enterprise:   { label: 'Enterprise',   price: 499, boes: 'Unlimited BOEs',  users: 'Unlimited users', color: '#4F46E5' },
}
const METHODS = [
  { id: 'ecocash',    label: 'EcoCash',    Icon: Smartphone, desc: 'Mobile money via USSD',    field: 'phone', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  { id: 'zipit',      label: 'ZIPIT',      Icon: Landmark,   desc: 'Interbank transfer',         field: 'phone', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  { id: 'visa',       label: 'Visa',       Icon: CreditCard, desc: 'Secure card via Paynow',     field: 'card',  color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
  { id: 'mastercard', label: 'Mastercard', Icon: CreditCard, desc: 'Secure card via Paynow',     field: 'card',  color: '#b91c1c', bg: '#fef2f2', border: '#fecaca' },
]
const METHOD_COLOR = { ecocash: '#16a34a', zipit: '#2563eb', visa: '#1d4ed8', mastercard: '#b91c1c' }

/* ─── API helpers (UNCHANGED) ───────────────────────────────── */
function authHeaders() {
  const t = localStorage.getItem('lunarae_auth_token')
  return { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }
}
async function api(path, opts = {}) {
  const res  = await fetch(path, { ...opts, headers: { ...authHeaders(), ...(opts.headers || {}) } })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Request failed')
  return data
}

/* ─── Colour helper ─────────────────────────────────────────── */
function darken(hex, pct) {
  const n = parseInt((hex || '#4F46E5').replace('#', ''), 16)
  const r = Math.round(Math.max(0, (n >> 16)        * (1 - pct)))
  const g = Math.round(Math.max(0, ((n >> 8) & 0xff)* (1 - pct)))
  const b = Math.round(Math.max(0, (n & 0xff)       * (1 - pct)))
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('')
}

/* ═══════════════════════════════════════════════════════════════
   LAYOUT ATOM — Section card
   Each major section lives in its own white card.
═══════════════════════════════════════════════════════════════ */
function SectionCard({ icon: Icon, title, subtitle, accentColor = '#4F46E5', children }) {
  return (
    <div style={{
      background: '#ffffff',
      borderRadius: 20,
      border: '1px solid rgba(15,23,42,0.07)',
      padding: 32,
      boxShadow: '0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(15,23,42,0.06), 0 20px 48px rgba(15,23,42,0.03)',
    }}>
      <div style={{ marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: subtitle ? 5 : 0 }}>
          <div style={{
            width: 36, height: 36, borderRadius: 11,
            background: `${accentColor}14`,
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <Icon size={17} color={accentColor} />
          </div>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: '#0F172A', margin: 0, letterSpacing: '-0.01em' }}>{title}</h3>
        </div>
        {subtitle && (
          <p style={{ fontSize: 13, color: '#94A3B8', margin: '0 0 0 48px', lineHeight: 1.5 }}>{subtitle}</p>
        )}
      </div>
      {children}
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   STEP BAR
═══════════════════════════════════════════════════════════════ */
const STEPS = ['Plan', 'Payment', 'Processing', 'Complete']
function StepBar({ step }) {
  const n = step === 'failed' ? 2 : Math.min(typeof step === 'number' ? step : 0, 3)
  return (
    <div style={{ display: 'flex', alignItems: 'center', marginBottom: 40 }}>
      {STEPS.map((s, i) => (
        <div key={s} style={{ display: 'flex', alignItems: 'center', flex: i < STEPS.length - 1 ? 1 : 'none' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <motion.div
              animate={{
                backgroundColor: i < n ? '#4F46E5' : i === n ? 'rgba(79,70,229,0.10)' : '#F1F5F9',
                borderColor:     i <= n ? '#4F46E5' : '#E2E8F0',
                color:           i < n ? '#fff'     : i === n ? '#4F46E5' : '#94A3B8',
              }}
              transition={{ duration: 0.3 }}
              style={{
                width: 36, height: 36, borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 13, fontWeight: 700, border: '2px solid', flexShrink: 0,
              }}>
              {i < n ? <Check size={14} /> : i + 1}
            </motion.div>
            <span style={{ fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', color: i === n ? '#4F46E5' : '#94A3B8' }}>{s}</span>
          </div>
          {i < STEPS.length - 1 && (
            <motion.div
              animate={{ backgroundColor: i < n ? '#4F46E5' : '#E2E8F0' }}
              transition={{ duration: 0.4 }}
              style={{ flex: 1, height: 2, margin: '0 8px 20px', borderRadius: 4 }}
            />
          )}
        </div>
      ))}
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   ALERT CARD
═══════════════════════════════════════════════════════════════ */
const ALERTS = {
  error:   { bg: '#FEF2F2', border: '#FECACA', text: '#991B1B', icon: AlertCircle, ic: '#EF4444' },
  warning: { bg: '#FFFBEB', border: '#FDE68A', text: '#92400E', icon: AlertCircle, ic: '#F59E0B' },
  success: { bg: '#F0FDF4', border: '#BBF7D0', text: '#166534', icon: CheckCircle, ic: '#16A34A' },
  info:    { bg: '#EFF6FF', border: '#BFDBFE', text: '#1E40AF', icon: Shield,      ic: '#3B82F6' },
}
function AlertCard({ type = 'error', message }) {
  const s = ALERTS[type]; const Icon = s.icon
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
      style={{
        background: s.bg, border: `1px solid ${s.border}`, borderRadius: 12,
        padding: '12px 16px', marginBottom: 16,
        display: 'flex', alignItems: 'flex-start', gap: 10,
      }}>
      <Icon size={15} color={s.ic} style={{ marginTop: 1, flexShrink: 0 }} />
      <p style={{ fontSize: 13.5, lineHeight: 1.5, color: s.text, margin: 0 }}>{message}</p>
    </motion.div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   FLOATING LABEL INPUT  (logic UNCHANGED)
═══════════════════════════════════════════════════════════════ */
function FloatingInput({ icon: Icon, label, value, onChange, type = 'text', placeholder, readOnly, error, hint }) {
  const [focused, setFocused] = useState(false)
  const has    = value && String(value).length > 0
  const lifted = focused || has
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{
        position: 'relative',
        borderRadius: 12,
        border: `1.5px solid ${error ? '#EF4444' : focused ? '#4F46E5' : '#E2E8F0'}`,
        boxShadow: focused
          ? (error ? '0 0 0 3px rgba(239,68,68,0.09)' : '0 0 0 3px rgba(79,70,229,0.09)')
          : '0 1px 2px rgba(0,0,0,0.03)',
        background: readOnly ? '#F8FAFC' : '#fff',
        transition: 'border-color 0.15s, box-shadow 0.15s',
      }}>
        {Icon && (
          <span style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
            <Icon size={15} color={error ? '#EF4444' : focused ? '#4F46E5' : '#94A3B8'} />
          </span>
        )}
        <label style={{
          position: 'absolute', pointerEvents: 'none', fontWeight: 600,
          transition: 'all 0.2s',
          left: Icon ? 40 : 14,
          top:       lifted ? 10 : '50%',
          transform: lifted ? 'none' : 'translateY(-50%)',
          fontSize:  lifted ? 10 : 14,
          color:     error ? '#EF4444' : focused ? '#4F46E5' : '#94A3B8',
          letterSpacing: lifted ? '0.05em' : 'normal',
          textTransform: lifted ? 'uppercase' : 'none',
        }}>{label}</label>
        <input type={type} value={value} onChange={onChange}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          readOnly={readOnly} placeholder={lifted ? (placeholder || '') : ''}
          aria-label={label}
          className="placeholder:text-slate-300"
          style={{
            display: 'block', width: '100%', background: 'transparent', outline: 'none',
            fontSize: 14, fontWeight: 600, color: '#1E293B', boxSizing: 'border-box',
            padding: lifted
              ? `26px ${has && !readOnly ? '36px' : '14px'} 10px ${Icon ? '40px' : '14px'}`
              : `18px 14px 18px ${Icon ? '40px' : '14px'}`,
            cursor: readOnly ? 'default' : 'text',
          }} />
        {has && !error && !readOnly && (
          <span style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)' }}>
            <Check size={14} color="#16A34A" />
          </span>
        )}
        {error && (
          <span style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)' }}>
            <X size={14} color="#EF4444" />
          </span>
        )}
      </div>
      {hint  && !error && <p style={{ marginTop: 6, fontSize: 12, color: '#94A3B8', paddingLeft: 4, margin: '6px 0 0 4px' }}>{hint}</p>}
      {error && <p style={{ marginTop: 6, fontSize: 12, color: '#EF4444', paddingLeft: 4, margin: '6px 0 0 4px' }}>{error}</p>}
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   PREMIUM PAYMENT METHOD CARD
═══════════════════════════════════════════════════════════════ */
function MethodCard({ method, selected, onClick }) {
  const { Icon } = method
  return (
    <motion.button
      onClick={onClick}
      whileHover={{ scale: 1.02, translateY: -3 }}
      whileTap={{ scale: 0.97 }}
      aria-pressed={selected}
      style={{
        position: 'relative', width: '100%', textAlign: 'left',
        borderRadius: 16,
        border: `2px solid ${selected ? method.color : 'rgba(15,23,42,0.08)'}`,
        padding: '20px 16px',
        background: selected ? method.bg : '#fff',
        boxShadow: selected
          ? `0 2px 8px ${method.color}22, 0 8px 28px ${method.color}18`
          : '0 1px 3px rgba(0,0,0,0.04)',
        cursor: 'pointer',
        transition: 'border-color 0.15s, background 0.15s, box-shadow 0.15s',
        display: 'flex', flexDirection: 'column', gap: 12, outline: 'none',
      }}>
      {selected && (
        <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 320, damping: 20 }}
          style={{
            position: 'absolute', top: 12, right: 12,
            width: 22, height: 22, borderRadius: '50%',
            background: method.color,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
          <Check size={11} color="#fff" />
        </motion.span>
      )}
      <div style={{
        width: 48, height: 48, borderRadius: 14,
        background: `${method.color}16`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <Icon size={24} color={method.color} />
      </div>
      <div>
        <p style={{ fontSize: 14, fontWeight: 700, color: '#0F172A', margin: '0 0 3px' }}>{method.label}</p>
        <p style={{ fontSize: 12, color: '#94A3B8', margin: 0, lineHeight: 1.3 }}>{method.desc}</p>
      </div>
    </motion.button>
  )
}

/* ═══════════════════════════════════════════════════════════════
   SECURITY CARD  (standalone, right column)
═══════════════════════════════════════════════════════════════ */
function SecurityCard() {
  const items = [
    { Icon: Lock,        label: 'SSL Secured',        sub: 'HTTPS encrypted' },
    { Icon: ShieldCheck, label: '256-bit Encryption', sub: 'Bank-grade security' },
    { Icon: BadgeCheck,  label: 'Verified Merchant',  sub: 'Paynow certified' },
    { Icon: Globe,       label: 'PCI Compliant',       sub: 'Global standard' },
  ]
  return (
    <div style={{
      background: 'linear-gradient(135deg,#f8faff 0%,#eef2ff 100%)',
      borderRadius: 20, border: '1px solid #dde5ff', padding: 28,
      boxShadow: '0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(79,70,229,0.07)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <div style={{ width: 36, height: 36, borderRadius: 11, background: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <ShieldCheck size={17} color="#4F46E5" />
        </div>
        <div>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: '#0F172A', margin: 0 }}>Security Guarantee</h3>
          <p style={{ fontSize: 12, color: '#94A3B8', margin: 0 }}>Your payment is fully protected</p>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {items.map(({ Icon, label, sub }) => (
          <div key={label} style={{
            display: 'flex', alignItems: 'center', gap: 10,
            background: '#fff', borderRadius: 14, padding: '12px 14px',
            border: '1px solid #dde5ff',
          }}>
            <div style={{ width: 32, height: 32, borderRadius: 9, background: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Icon size={15} color="#4F46E5" />
            </div>
            <div>
              <p style={{ fontSize: 12, fontWeight: 700, color: '#1E293B', margin: 0 }}>{label}</p>
              <p style={{ fontSize: 10.5, color: '#94A3B8', margin: 0 }}>{sub}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ─── Security panel (compact, inside left summary) ─────────── */
function SecurityPanel() {
  const items = [
    { Icon: Lock,        label: 'SSL Secured',        sub: 'HTTPS encrypted' },
    { Icon: ShieldCheck, label: '256-bit Encryption', sub: 'Bank-grade security' },
    { Icon: BadgeCheck,  label: 'Verified Merchant',  sub: 'Paynow certified' },
    { Icon: Globe,       label: 'PCI Compliant',       sub: 'Global standard' },
  ]
  return (
    <div style={{ borderRadius: 16, border: '1px solid #dde5ff', background: '#f8faff', padding: 16, marginTop: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <ShieldCheck size={13} color="#4F46E5" />
        <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#64748B' }}>Security Guarantee</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {items.map(({ Icon, label, sub }) => (
          <div key={label} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, background: '#fff', borderRadius: 10, padding: 10, border: '1px solid #dde5ff' }}>
            <div style={{ width: 24, height: 24, borderRadius: 7, background: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Icon size={12} color="#4F46E5" />
            </div>
            <div>
              <p style={{ fontSize: 11, fontWeight: 700, color: '#1E293B', margin: 0 }}>{label}</p>
              <p style={{ fontSize: 10, color: '#94A3B8', margin: 0 }}>{sub}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   ORDER SUMMARY PANEL  (left column — sticky on desktop)
═══════════════════════════════════════════════════════════════ */
function OrderSummaryPanel({ invoice, plan }) {
  const meta = PLANS[plan] || {}
  const features = [
    { Icon: Zap,      text: meta.boes },
    { Icon: Users,    text: meta.users },
    { Icon: Globe,    text: 'Full API access' },
    { Icon: FileText, text: 'Export XML & reports' },
    { Icon: Shield,   text: 'Priority support' },
  ]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

      {/* Plan hero */}
      <div style={{
        borderRadius: 20, padding: '28px 24px', color: '#fff',
        position: 'relative', overflow: 'hidden',
        background: `linear-gradient(145deg, ${meta.color || '#4F46E5'} 0%, ${darken(meta.color || '#4F46E5', 0.22)} 100%)`,
        boxShadow: `0 4px 14px ${meta.color || '#4F46E5'}35, 0 16px 48px ${meta.color || '#4F46E5'}20`,
      }}>
        <div style={{ position: 'absolute', top: -32, right: -32, width: 130, height: 130, borderRadius: '50%', background: 'rgba(255,255,255,0.07)' }} />
        <div style={{ position: 'absolute', bottom: -22, left: -22, width: 96, height: 96, borderRadius: '50%', background: 'rgba(255,255,255,0.07)' }} />
        <div style={{ position: 'relative' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
            <div>
              <p style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', color: 'rgba(255,255,255,0.6)', margin: '0 0 4px' }}>Selected Plan</p>
              <h3 style={{ fontSize: 22, fontWeight: 800, color: '#fff', margin: 0, letterSpacing: '-0.02em' }}>{meta.label}</h3>
            </div>
            <span style={{ background: 'rgba(255,255,255,0.18)', borderRadius: 20, padding: '5px 12px', fontSize: 11, fontWeight: 700, color: '#fff', whiteSpace: 'nowrap' }}>Monthly</span>
          </div>
          <div style={{ marginBottom: 20 }}>
            <span style={{ fontSize: 44, fontWeight: 900, color: '#fff', letterSpacing: '-0.03em' }}>${meta.price}</span>
            <span style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)', marginLeft: 4 }}>/month</span>
          </div>
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.18)', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {features.slice(0, 2).map(({ text }) => (
              <div key={text} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 18, height: 18, borderRadius: '50%', background: 'rgba(255,255,255,0.22)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Check size={9} color="white" strokeWidth={3} />
                </div>
                <span style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.82)' }}>{text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Invoice details */}
      <div style={{
        borderRadius: 18, border: '1px solid rgba(15,23,42,0.08)', background: '#fff',
        padding: '22px 24px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 6px 20px rgba(15,23,42,0.06)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <Receipt size={14} color="#4F46E5" />
          <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#64748B' }}>Invoice Details</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <SummaryRow label="Invoice #" value={<span style={{ fontFamily: 'monospace', color: '#4F46E5', fontWeight: 700, fontSize: 13 }}>{invoice?.invoice_number || '—'}</span>} />
          <SummaryRow label="Plan"     value={`${meta.label} Monthly`} />
          <SummaryRow label="Subtotal" value={`$${meta.price}.00`} />
          <SummaryRow label="Tax"      value="$0.00" muted />
          <div style={{ borderTop: '1px solid #F1F5F9', paddingTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>Total Due</span>
            <span style={{ fontSize: 24, fontWeight: 900, color: '#4F46E5', letterSpacing: '-0.02em' }}>
              ${meta.price} <span style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8' }}>USD</span>
            </span>
          </div>
        </div>
      </div>

      {/* What's included */}
      <div style={{
        borderRadius: 18, border: '1px solid rgba(15,23,42,0.08)', background: '#fff',
        padding: '22px 24px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 6px 20px rgba(15,23,42,0.06)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <Sparkles size={14} color="#4F46E5" />
          <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#64748B' }}>What's Included</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {features.map(({ text }) => (
            <div key={text} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 20, height: 20, borderRadius: '50%', background: '#f0fdf4', border: '1px solid #bbf7d0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Check size={9} color="#16A34A" strokeWidth={3} />
              </div>
              <span style={{ fontSize: 13, color: '#334155' }}>{text}</span>
            </div>
          ))}
        </div>
      </div>

      <SecurityPanel />

      {/* Method badges */}
      <div style={{ textAlign: 'center' }}>
        <p style={{ fontSize: 11, color: '#94A3B8', margin: '0 0 8px' }}>Accepted payment methods</p>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
          {[{ l: 'EcoCash', c: '#16a34a' }, { l: 'ZIPIT', c: '#2563eb' }, { l: 'Visa', c: '#1d4ed8' }, { l: 'Mastercard', c: '#b91c1c' }]
            .map(m => (
              <span key={m.l} style={{ padding: '4px 10px', borderRadius: 8, border: `1px solid ${m.c}50`, fontSize: 10, fontWeight: 700, color: m.c, background: `${m.c}0d` }}>{m.l}</span>
            ))}
        </div>
      </div>
    </div>
  )
}

function SummaryRow({ label, value, muted }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <span style={{ fontSize: 12.5, color: '#94A3B8' }}>{label}</span>
      <span style={{ fontSize: 12.5, fontWeight: 600, color: muted ? '#94A3B8' : '#334155' }}>{value}</span>
    </div>
  )
}

/* kept for backwards compat inside any call site */
function Row({ label, value, muted }) { return <SummaryRow label={label} value={value} muted={muted} /> }

/* ═══════════════════════════════════════════════════════════════
   STEP 0 — Plan selection  (logic UNCHANGED)
═══════════════════════════════════════════════════════════════ */
function StepPlan({ selectedPlan, onSelect, onNext, loading }) {
  return (
    <div>
      <div style={{ textAlign: 'center', marginBottom: 40 }}>
        <h2 style={{ fontSize: 26, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em', margin: '0 0 8px' }}>Choose Your Plan</h2>
        <p style={{ fontSize: 14, color: '#64748B', margin: 0 }}>Select the plan that fits your team's needs</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: 16, marginBottom: 40 }}>
        {Object.entries(PLANS).map(([id, meta], idx) => {
          const sel   = selectedPlan === id
          const isPro = id === 'professional'
          return (
            <motion.div key={id}
              initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.07 }}
              onClick={() => onSelect(id)}
              whileHover={{ scale: 1.03, translateY: -4 }} whileTap={{ scale: 0.97 }}
              role="button" aria-pressed={sel}
              style={{
                position: 'relative', borderRadius: 20, cursor: 'pointer',
                border: `2px solid ${sel ? meta.color : 'rgba(15,23,42,0.08)'}`,
                padding: 24,
                background: sel ? `${meta.color}0d` : '#fff',
                boxShadow: sel
                  ? `0 4px 12px ${meta.color}20, 0 16px 40px ${meta.color}18`
                  : '0 1px 4px rgba(15,23,42,0.04)',
                transition: 'border-color 0.15s, background 0.15s',
              }}>
              {isPro && (
                <div style={{
                  position: 'absolute', top: -12, left: '50%', transform: 'translateX(-50%)',
                  padding: '4px 12px', borderRadius: 20,
                  fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em',
                  color: '#fff', background: 'linear-gradient(135deg,#7c3aed,#4f46e5)', whiteSpace: 'nowrap',
                }}>Most Popular</div>
              )}
              <div style={{ width: 40, height: 40, borderRadius: 12, background: `${meta.color}15`, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                <Star size={19} color={meta.color} />
              </div>
              <p style={{ fontSize: 13, fontWeight: 700, color: meta.color, margin: '0 0 4px' }}>{meta.label}</p>
              <p style={{ fontSize: 30, fontWeight: 900, color: '#0F172A', margin: '0 0 4px', letterSpacing: '-0.02em' }}>
                ${meta.price}<span style={{ fontSize: 13, fontWeight: 400, color: '#94A3B8' }}>/mo</span>
              </p>
              <div style={{ borderTop: '1px solid rgba(15,23,42,0.06)', marginTop: 16, paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#475569' }}>
                  <Check size={11} color={meta.color} strokeWidth={3} />{meta.boes}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#475569' }}>
                  <Check size={11} color={meta.color} strokeWidth={3} />{meta.users}
                </div>
              </div>
              {sel && (
                <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }}
                  style={{ position: 'absolute', top: 14, right: 14, width: 24, height: 24, borderRadius: '50%', background: meta.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Check size={12} color="#fff" strokeWidth={3} />
                </motion.div>
              )}
            </motion.div>
          )
        })}
      </div>

      <motion.button onClick={onNext} disabled={!selectedPlan || loading}
        whileHover={selectedPlan && !loading ? { scale: 1.01, translateY: -2 } : {}}
        whileTap={selectedPlan  && !loading ? { scale: 0.99 } : {}}
        style={{
          width: '100%', height: 56, borderRadius: 16, border: 'none',
          fontWeight: 700, fontSize: 15,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
          background: selectedPlan && !loading ? 'linear-gradient(135deg,#4F46E5,#7C3AED)' : '#E2E8F0',
          color:   selectedPlan && !loading ? '#fff' : '#94A3B8',
          cursor: !selectedPlan || loading ? 'not-allowed' : 'pointer',
          boxShadow: selectedPlan && !loading
            ? '0 4px 6px rgba(79,70,229,0.15), 0 12px 32px rgba(79,70,229,0.35)'
            : 'none',
          transition: 'all 0.2s',
        }}>
        {loading
          ? <><Loader2 size={18} className="animate-spin" />Creating Invoice…</>
          : <>Continue to Payment<ChevronRight size={17} /></>}
      </motion.button>
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   STEP 1 — Payment form  (logic UNCHANGED, layout redesigned)
   Each section is now its own independent card.
═══════════════════════════════════════════════════════════════ */
function StepPayment({ invoice, plan, onPay, loading, error, user }) {
  const [method,     setMethod]    = useState(null)
  const [phone,      setPhone]     = useState('')
  const [notifEmail, setNotifEmail]= useState(user?.email || '')
  const [loadTxt,    setLoadTxt]   = useState('Creating Secure Session…')

  const selected = METHODS.find(m => m.id === method)
  const canPay   = method && notifEmail.trim() && !loading && (selected?.field !== 'phone' || phone.trim())

  useEffect(() => {
    if (!loading) return
    const msgs = ['Creating Secure Session…', 'Connecting to Paynow…', 'Generating Payment Link…', 'Redirecting…']
    let i = 0
    const id = setInterval(() => { i = (i + 1) % msgs.length; setLoadTxt(msgs[i]) }, 1800)
    return () => clearInterval(id)
  }, [loading])

  return (
    <div className="lg:grid lg:grid-cols-5 lg:gap-10 lg:items-start">

      {/* ── Left: sticky order summary ── */}
      <div className="lg:col-span-2 mb-8 lg:mb-0" style={{ position: 'sticky', top: 32, alignSelf: 'start' }}>
        <OrderSummaryPanel invoice={invoice} plan={plan} />
      </div>

      {/* ── Right: individual section cards ── */}
      <div className="lg:col-span-3" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

        {/* Card 1 — Customer Information */}
        <SectionCard icon={User} title="Customer Information" subtitle="Your billing and notification details">
          <FloatingInput icon={User} label="Full Name" value={user?.full_name || ''} readOnly />
          <FloatingInput icon={Mail} label="Notification Email" value={notifEmail}
            onChange={e => setNotifEmail(e.target.value)} type="email"
            hint="Payment notifications will be sent to this address" />
          {user?.company_name && (
            <FloatingInput icon={Building2} label="Company" value={user.company_name} readOnly />
          )}
        </SectionCard>

        {/* Card 2 — Payment Method */}
        <SectionCard icon={CreditCard} title="Payment Method" subtitle="Choose how you would like to pay">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {METHODS.map(m => (
              <MethodCard key={m.id} method={m} selected={method === m.id} onClick={() => setMethod(m.id)} />
            ))}
          </div>
        </SectionCard>

        {/* Card 3 — Payment Details (shown only when a method is selected) */}
        <AnimatePresence mode="wait">
          {selected?.field === 'phone' && (
            <motion.div key="phone-detail"
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0,   scale: 1    }}
              exit={{    opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.2 }}>
              <SectionCard icon={Phone} title={`${selected.label} Details`}
                subtitle="Enter your payment details to continue"
                accentColor={selected.color}>
                <FloatingInput icon={Phone}
                  label={method === 'ecocash' ? 'EcoCash Number' : 'ZIPIT Phone'}
                  value={phone} onChange={e => setPhone(e.target.value)} type="tel"
                  placeholder={method === 'ecocash' ? '077 123 4567' : '0772 123 456'}
                  hint={method === 'ecocash'
                    ? 'A USSD prompt will appear on your phone — approve to complete payment.'
                    : 'You will receive a transfer notification in your banking app.'} />
                <div style={{
                  display: 'flex', alignItems: 'flex-start', gap: 14,
                  padding: '16px 18px', borderRadius: 14,
                  background: `${selected.color}08`,
                  border: `1px solid ${selected.color}28`,
                }}>
                  <selected.Icon size={16} color={selected.color} style={{ marginTop: 1, flexShrink: 0 }} />
                  <div>
                    <p style={{ fontSize: 13, fontWeight: 700, color: selected.color, margin: '0 0 4px' }}>
                      {method === 'ecocash' ? 'How EcoCash works' : 'How ZIPIT works'}
                    </p>
                    <p style={{ fontSize: 12.5, color: selected.color + 'cc', margin: 0, lineHeight: 1.5 }}>
                      {method === 'ecocash'
                        ? <span>Dial <code style={{ padding: '2px 6px', borderRadius: 5, fontFamily: 'monospace', fontSize: 11, background: `${selected.color}15` }}>*151*2#</code> → Option 2 → Approve the debit.</span>
                        : 'Confirm the incoming transfer notification in your bank\'s mobile app.'}
                    </p>
                  </div>
                </div>
              </SectionCard>
            </motion.div>
          )}

          {selected?.field === 'card' && (
            <motion.div key="card-detail"
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0,   scale: 1    }}
              exit={{    opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.2 }}>
              <SectionCard icon={Lock} title="Secure Card Payment" subtitle="Your card details are fully protected">
                <div style={{
                  display: 'flex', alignItems: 'flex-start', gap: 14,
                  padding: '18px 20px', borderRadius: 14,
                  background: 'linear-gradient(135deg,#eef2ff 0%,#e0e7ff 100%)',
                  border: '1px solid #c7d2fe',
                }}>
                  <div style={{ width: 40, height: 40, borderRadius: 12, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: '0 2px 8px rgba(79,70,229,0.15)' }}>
                    <Lock size={18} color="#4F46E5" />
                  </div>
                  <div>
                    <p style={{ fontSize: 14, fontWeight: 700, color: '#312e81', margin: '0 0 6px' }}>PCI-Compliant Redirect</p>
                    <p style={{ fontSize: 13, color: '#4338ca', margin: 0, lineHeight: 1.5 }}>
                      You'll be redirected to Paynow's secure card payment page. Your card details never touch our servers.
                    </p>
                  </div>
                </div>
              </SectionCard>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Card 4 — Security */}
        <SecurityCard />

        {/* Error */}
        {error && <AlertCard type="error" message={error} />}

        {/* Pay button — own dedicated section */}
        <div style={{ paddingTop: 8 }}>
          <motion.button
            onClick={() => onPay({ method, phone, email: notifEmail, name: user?.full_name || '' })}
            disabled={!canPay}
            whileHover={canPay ? { scale: 1.01, translateY: -3 } : {}}
            whileTap={canPay  ? { scale: 0.99 } : {}}
            style={{
              width: '100%', height: 60, borderRadius: 18, border: 'none',
              fontWeight: 700, fontSize: 15,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
              position: 'relative', overflow: 'hidden',
              background: canPay ? 'linear-gradient(135deg,#4F46E5 0%,#7C3AED 100%)' : '#E2E8F0',
              color:  canPay ? '#fff' : '#94A3B8',
              cursor: !canPay ? 'not-allowed' : 'pointer',
              boxShadow: canPay
                ? '0 2px 4px rgba(79,70,229,0.12), 0 8px 24px rgba(79,70,229,0.30), 0 20px 52px rgba(79,70,229,0.18)'
                : 'none',
              transition: 'all 0.2s',
            }}>
            {canPay && (
              <span style={{
                position: 'absolute', inset: 0, pointerEvents: 'none',
                background: 'linear-gradient(90deg,transparent 20%,rgba(255,255,255,0.08) 50%,transparent 80%)',
              }} />
            )}
            {loading
              ? <><Loader2 size={18} className="animate-spin" />{loadTxt}</>
              : <><Lock size={16} />Pay ${PLANS[plan]?.price} USD Securely<ChevronRight size={17} /></>}
          </motion.button>
          <p style={{ textAlign: 'center', fontSize: 12, color: '#94A3B8', margin: '14px 0 0', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <ShieldCheck size={12} color="#94A3B8" />
            Payments processed by Paynow Zimbabwe · SSL encrypted · 256-bit AES
          </p>
        </div>
      </div>
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   STEP 2 — Processing  (logic UNCHANGED)
═══════════════════════════════════════════════════════════════ */
function StepProcessing({ paymentId, method, instructions, onSuccess, onFailed, mockMode }) {
  const [elapsed,   setElapsed]   = useState(0)
  const [statusMsg, setStatusMsg] = useState('Connecting to payment provider…')
  const pollRef = useRef(null)

  useEffect(() => {
    const tick = setInterval(() => setElapsed(e => e + 1), 1000)
    startPolling()
    return () => { clearInterval(tick); clearTimeout(pollRef.current) }
  }, [])

  function startPolling() { pollRef.current = setTimeout(poll, 3000) }

  async function poll() {
    try {
      const data = await api(`/api/payments/status/${paymentId}`)
      const s = data.payment?.status
      if (s === 'completed') { onSuccess(); return }
      if (s === 'failed')    { onFailed(data.payment?.failure_reason || 'Payment declined'); return }
      setStatusMsg(getMsg(method, elapsed))
      pollRef.current = setTimeout(poll, 3000)
    } catch { pollRef.current = setTimeout(poll, 5000) }
  }

  function getMsg(m, t) {
    if (t < 10) return `Waiting for ${m === 'ecocash' ? 'USSD confirmation' : m === 'zipit' ? 'bank confirmation' : 'payment confirmation'}…`
    if (t < 30) return 'Still waiting — please check your phone or banking app.'
    return 'Pending confirmation. This may take a moment.'
  }

  const mData = METHODS.find(m => m.id === method) || METHODS[0]
  const { Icon } = mData

  return (
    <div style={{ textAlign: 'center', padding: '52px 36px' }}>
      <div style={{ position: 'relative', width: 80, height: 80, margin: '0 auto 28px' }}>
        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '2px solid rgba(79,70,229,0.12)', background: 'rgba(79,70,229,0.04)' }} />
        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '2px solid transparent', borderTopColor: '#4F46E5', animation: 'spin 0.9s linear infinite' }} />
        <div style={{ position: 'absolute', inset: 12, borderRadius: '50%', background: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={24} color="#4F46E5" />
        </div>
      </div>

      <h2 style={{ fontSize: 24, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em', margin: '0 0 8px' }}>Processing Payment</h2>
      <p style={{ fontSize: 14, color: '#64748B', margin: '0 0 28px' }}>{elapsed}s · {statusMsg}</p>

      {instructions && (
        <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
          style={{
            maxWidth: 360, margin: '0 auto 28px',
            borderRadius: 16, border: `1px solid ${mData.border || '#E2E8F0'}`,
            padding: 20, textAlign: 'left', background: `${mData.color}0c`,
          }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Icon size={14} color={mData.color} />
            <span style={{ fontSize: 13, fontWeight: 700, color: mData.color }}>{mData.label} Instructions</span>
          </div>
          <p style={{ fontSize: 13, color: '#334155', lineHeight: 1.6, margin: 0 }}>{instructions}</p>
          {method === 'ecocash' && (
            <p style={{ fontSize: 12, color: '#64748B', margin: '8px 0 0' }}>
              Dial <code style={{ color: '#4F46E5', background: '#EEF2FF', padding: '2px 6px', borderRadius: 4, fontFamily: 'monospace' }}>*151*2#</code> → Option 2 → Approve
            </p>
          )}
        </motion.div>
      )}

      {mockMode && <p style={{ fontSize: 12, color: '#94A3B8', fontStyle: 'italic', marginTop: 16 }}>Mock mode — payment will auto-complete shortly</p>}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 24 }}>
        {[0, 1, 2].map(i => (
          <motion.div key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: '#a5b4fc' }}
            animate={{ opacity: [0.3, 1, 0.3] }}
            transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.4 }} />
        ))}
      </div>
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   STEP 3 — Success  (logic UNCHANGED)
═══════════════════════════════════════════════════════════════ */
function StepSuccess({ plan, onDone, onViewHistory }) {
  const meta = PLANS[plan] || {}
  return (
    <div style={{ textAlign: 'center', padding: '52px 36px' }}>
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 16 }}
        style={{
          width: 80, height: 80, margin: '0 auto 28px', borderRadius: '50%',
          border: '2px solid #bbf7d0',
          background: 'linear-gradient(135deg,#d1fae5,#a7f3d0)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
        <Check size={38} color="#16A34A" strokeWidth={3} />
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
        <h2 style={{ fontSize: 26, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em', margin: '0 0 8px' }}>Payment Successful!</h2>
        <p style={{ fontSize: 14, color: '#64748B', margin: '0 0 4px' }}>
          Your <span style={{ fontWeight: 700, color: meta.color }}>{meta.label}</span> plan is now active.
        </p>
        <p style={{ fontSize: 12, color: '#94A3B8', margin: '0 0 32px' }}>{meta.boes} · {meta.users}</p>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
        style={{
          background: '#f0fdf4', border: '1px solid #bbf7d0',
          borderRadius: 16, padding: 20, maxWidth: 320, margin: '0 auto 32px',
        }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 8 }}>
          <CheckCircle size={15} color="#16A34A" />
          <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Subscription Active</span>
        </div>
        <p style={{ fontSize: 13, color: '#16a34a', margin: 0, lineHeight: 1.5 }}>
          Your account has been upgraded. All plan features are now unlocked and ready to use.
        </p>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.42 }}
        style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button onClick={onViewHistory}
          style={{
            padding: '12px 20px', borderRadius: 12,
            border: '1.5px solid #E2E8F0', background: '#fff',
            fontSize: 13, fontWeight: 600, color: '#475569', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
          <Receipt size={14} />View Invoice
        </button>
        <motion.button onClick={onDone}
          whileHover={{ scale: 1.02, translateY: -1 }} whileTap={{ scale: 0.98 }}
          style={{
            padding: '12px 22px', borderRadius: 12, border: 'none',
            fontSize: 13, fontWeight: 700, color: '#fff', cursor: 'pointer',
            background: 'linear-gradient(135deg,#4F46E5,#7C3AED)',
            boxShadow: '0 8px 24px rgba(79,70,229,0.3)',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
          <Zap size={14} />Start Generating BOEs<ChevronRight size={14} />
        </motion.button>
      </motion.div>
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   STEP — Failed  (logic UNCHANGED)
═══════════════════════════════════════════════════════════════ */
function StepFailed({ reason, method, onRetry, onCancel, retrying, retryCount }) {
  const [retryPhone, setRetryPhone] = useState('')
  const needsPhone = ['ecocash', 'zipit'].includes(method)

  return (
    <div style={{ textAlign: 'center', padding: '52px 36px' }}>
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 16 }}
        style={{
          width: 80, height: 80, margin: '0 auto 28px', borderRadius: '50%',
          border: '2px solid #fecaca',
          background: 'linear-gradient(135deg,#fee2e2,#fecaca)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
        <X size={38} color="#DC2626" strokeWidth={3} />
      </motion.div>

      <h2 style={{ fontSize: 26, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em', margin: '0 0 10px' }}>Payment Failed</h2>
      <p style={{ fontSize: 14, color: '#64748B', maxWidth: 360, margin: '0 auto 24px', lineHeight: 1.5 }}>
        {reason || 'The payment could not be processed. Please try again.'}
      </p>

      <AlertCard type="warning" message="Check your EcoCash/bank balance and ensure sufficient funds before retrying." />

      {retryCount < 3 && needsPhone && (
        <div style={{ maxWidth: 360, margin: '0 auto 16px', textAlign: 'left' }}>
          <FloatingInput icon={Phone} label="Phone Number (optional)"
            value={retryPhone} onChange={e => setRetryPhone(e.target.value)}
            type="tel" placeholder="Update phone if needed"
            hint={`${3 - retryCount} retry attempt${3 - retryCount !== 1 ? 's' : ''} remaining`} />
        </div>
      )}

      <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <button onClick={onCancel}
          style={{
            padding: '12px 20px', borderRadius: 12,
            border: '1.5px solid #E2E8F0', background: '#fff',
            fontSize: 13, fontWeight: 600, color: '#475569', cursor: 'pointer',
          }}>Cancel</button>
        {retryCount < 3 && (
          <motion.button onClick={() => onRetry(retryPhone)} disabled={retrying}
            whileHover={!retrying ? { scale: 1.02, translateY: -1 } : {}}
            whileTap={!retrying  ? { scale: 0.98 } : {}}
            style={{
              padding: '12px 22px', borderRadius: 12, border: 'none',
              fontSize: 13, fontWeight: 700, color: '#fff',
              cursor: retrying ? 'not-allowed' : 'pointer',
              background: 'linear-gradient(135deg,#f97316,#dc2626)',
              boxShadow: '0 8px 24px rgba(220,38,38,0.25)',
              display: 'flex', alignItems: 'center', gap: 8,
            }}>
            {retrying ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
            {retrying ? 'Retrying…' : 'Retry Payment'}
          </motion.button>
        )}
      </div>
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════
   ROOT CHECKOUT  (state & ALL logic UNCHANGED)
═══════════════════════════════════════════════════════════════ */
export default function Checkout({ plan: initialPlan, onNavigate }) {
  const { user } = useAuth()

  const [step,       setStep]       = useState(initialPlan ? 1 : 0)
  const [plan,       setPlan]       = useState(initialPlan || null)
  const [invoice,    setInvoice]    = useState(null)
  const [payment,    setPayment]    = useState(null)
  const [failReason, setFailReason] = useState(null)
  const [retryCount, setRetryCount] = useState(0)
  const [loading,    setLoading]    = useState(false)
  const [retrying,   setRetrying]   = useState(false)
  const [error,      setError]      = useState(null)

  useEffect(() => { if (initialPlan && !invoice) createInvoice(initialPlan) }, [])

  async function createInvoice(selectedPlan) {
    setLoading(true); setError(null)
    try {
      const data = await api('/api/payments/invoice', { method: 'POST', body: JSON.stringify({ plan: selectedPlan }) })
      setInvoice(data.invoice); setPlan(selectedPlan); setStep(1)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }

  async function initiatePayment({ method, phone, email, name }) {
    setLoading(true); setError(null)
    try {
      const payload = { invoice_id: invoice.id, payment_method: method, phone, email, name }
      console.info('[Checkout] payment initiation payload', {
        invoice_id: payload.invoice_id, payment_method: payload.payment_method,
        has_phone: Boolean(payload.phone), has_email: Boolean(payload.email), has_name: Boolean(payload.name),
      })
      const data = await api('/api/payments/initiate', {
        method: 'POST', body: JSON.stringify(payload),
      })
      if (data.redirect_url && !data.mock_mode) {
        window.location.assign(data.redirect_url)
        return
      }
      setPayment({ id: data.payment_id, method, instructions: data.instructions, mockMode: data.mock_mode })
      setStep(2)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }

  async function retryPayment(newPhone) {
    setRetrying(true)
    try {
      const data = await api(`/api/payments/retry/${payment.id}`, { method: 'POST', body: JSON.stringify({ phone: newPhone || undefined }) })
      setRetryCount(data.retry_count)
      setPayment(p => ({ ...p, instructions: data.instructions }))
      setFailReason(null); setStep(2)
    } catch (e) { setError(e.message) }
    finally { setRetrying(false) }
  }

  const isCentered = step === 2 || step === 3 || step === 'failed'

  return (
    <div style={{
      minHeight: '100vh',
      paddingBottom: 80,
      fontFamily: "'Inter',sans-serif",
      background: 'linear-gradient(160deg, #f8faff 0%, #eef2ff 35%, #f5f3ff 60%, #fafbff 100%)',
    }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg) } }
        .animate-spin { animation: spin 0.9s linear infinite }
      `}</style>

      {/* ── Premium checkout header ── */}
      <div style={{
        borderBottom: '1px solid rgba(15,23,42,0.06)',
        background: 'rgba(255,255,255,0.82)',
        backdropFilter: 'blur(16px)',
      }}>
        <div style={{
          maxWidth: 1100, margin: '0 auto', padding: '0 24px',
          height: 62, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <button onClick={() => onNavigate('company')}
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#64748B', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 500, padding: 0, transition: 'color 0.15s' }}
            onMouseEnter={e => e.currentTarget.style.color = '#4F46E5'}
            onMouseLeave={e => e.currentTarget.style.color = '#64748B'}>
            <ArrowLeft size={15} />Back to Dashboard
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 32, height: 32, borderRadius: 10, background: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Lock size={14} color="#4F46E5" />
            </div>
            <div>
              <p style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', margin: 0, lineHeight: 1.2 }}>Secure Checkout</p>
              <p style={{ fontSize: 11, color: '#94A3B8', margin: 0 }}>Payments processed by Paynow</p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} color="#16A34A" />
            <span style={{ fontSize: 12, fontWeight: 600, color: '#16A34A' }}>SSL Secured</span>
          </div>
        </div>
      </div>

      {/* ── Main ── */}
      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '44px 24px 20px' }}>

        {/* Page title */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} style={{ marginBottom: 32 }}>
          <h1 style={{ fontSize: 32, fontWeight: 900, color: '#0F172A', letterSpacing: '-0.03em', margin: '0 0 6px' }}>
            {step === 0        ? 'Upgrade Your Plan'
              : step === 1     ? 'Complete Your Payment'
              : step === 3     ? 'All Done!'
              : step === 'failed' ? 'Payment Issue'
              : 'Processing…'}
          </h1>
          <p style={{ fontSize: 14, color: '#64748B', margin: 0 }}>
            {step === 1 && invoice
              ? `Invoice ${invoice.invoice_number} · ${PLANS[plan]?.label} Plan`
              : (user?.company_name || user?.full_name || 'Your account')}
          </p>
        </motion.div>

        <StepBar step={step} />

        {/* Step 0 — Plan selection */}
        {step === 0 && (
          <motion.div key="s0" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
            style={{
              maxWidth: 720, margin: '0 auto',
              background: '#ffffff', borderRadius: 24,
              border: '1px solid rgba(15,23,42,0.07)', padding: 40,
              boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 8px 32px rgba(15,23,42,0.08), 0 32px 64px rgba(15,23,42,0.04)',
            }}>
            <StepPlan selectedPlan={plan} onSelect={setPlan} onNext={() => createInvoice(plan)} loading={loading} />
            {error && <AlertCard type="error" message={error} />}
          </motion.div>
        )}

        {/* Step 1 — Payment (two-column, no outer wrapper) */}
        {step === 1 && invoice && (
          <motion.div key="s1" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
            <StepPayment invoice={invoice} plan={plan} onPay={initiatePayment}
              loading={loading} error={error} user={user} />
          </motion.div>
        )}

        {/* Steps 2 / 3 / failed — centred card */}
        {isCentered && (
          <motion.div key="sc" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
            style={{
              maxWidth: 520, margin: '0 auto',
              background: '#ffffff', borderRadius: 24,
              border: '1px solid rgba(15,23,42,0.07)',
              overflow: 'hidden',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 8px 32px rgba(15,23,42,0.08), 0 32px 64px rgba(15,23,42,0.04)',
            }}>
            {step === 2 && payment && (
              <StepProcessing paymentId={payment.id} method={payment.method}
                instructions={payment.instructions} mockMode={payment.mockMode}
                onSuccess={() => setStep(3)}
                onFailed={r => { setFailReason(r); setStep('failed') }} />
            )}
            {step === 3 && (
              <StepSuccess plan={plan} onDone={() => onNavigate('boe')} onViewHistory={() => onNavigate('payments')} />
            )}
            {step === 'failed' && payment && (
              <StepFailed reason={failReason} method={payment.method}
                onRetry={retryPayment} onCancel={() => onNavigate('payments')}
                retrying={retrying} retryCount={retryCount} />
            )}
          </motion.div>
        )}
      </div>

      {/* Footer */}
      <div style={{ textAlign: 'center', paddingTop: 24, borderTop: '1px solid rgba(15,23,42,0.05)', marginTop: 40 }}>
        <p style={{ fontSize: 12, color: '#94A3B8', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, margin: 0 }}>
          <ShieldCheck size={12} color="#94A3B8" />
          Payments powered by Paynow Zimbabwe · SSL encrypted · EcoCash · ZIPIT · Visa · Mastercard
        </p>
      </div>
    </div>
  )
}
