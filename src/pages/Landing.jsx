import { useState, useEffect } from 'react'
import Nav           from '../components/Nav.jsx'
import SectionReveal from '../components/SectionReveal.jsx'
import StatCounter   from '../components/NumberTicker.jsx'

/* ─── Icons ─────────────────────────────────────────────────────── */
const IUpload = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
  </svg>
)
const IShield = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
  </svg>
)
const IBolt = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
  </svg>
)
const IGlobe = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/>
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
  </svg>
)
const IUsers = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
    <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
  </svg>
)
const IClock = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
  </svg>
)
const IDatabase = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/>
    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>
  </svg>
)
const ICheck = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
)
const IArrow = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
    <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
  </svg>
)
const IStar = () => (
  <svg width={14} height={14} viewBox="0 0 24 24" fill="#F59E0B" stroke="none">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
  </svg>
)
const IFile = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
    <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>
  </svg>
)
const ICode = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    <polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>
  </svg>
)

/* ─── ProductMockup ──────────────────────────────────────────────── */
function ProductMockup() {
  const rows = [
    { name: 'iPhone 15 Pro × 3',     hs: '8517.13.90', duty: '40%', total: '$2,340', status: 'CLEAR',   sc: '#10B981', sb: 'rgba(16,185,129,0.09)' },
    { name: 'Cotton T-Shirts × 50',  hs: '6105.10.00', duty: '20%', total: '$380',   status: 'CBCA',    sc: '#D97706', sb: 'rgba(217,119,6,0.09)'  },
    { name: 'Li-Ion Batteries × 20', hs: '8507.60.00', duty: '25%', total: '$127',   status: 'LICENCE', sc: '#EA580C', sb: 'rgba(234,88,12,0.09)'  },
  ]
  return (
    <div style={{ background: '#FFFFFF', borderRadius: 16, border: '1px solid #E2E8F0', overflow: 'hidden', boxShadow: '0 32px 80px rgba(15,23,42,0.22), 0 8px 24px rgba(15,23,42,0.08)', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ background: '#F8FAFC', borderBottom: '1px solid #E8EAED', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', gap: 5 }}>
          {['#EF4444','#F59E0B','#10B981'].map(c => <div key={c} style={{ width: 9, height: 9, borderRadius: '50%', background: c }}/>)}
        </div>
        <div style={{ flex: 1, textAlign: 'center', fontSize: 10, color: '#94A3B8', fontWeight: 500 }}>Lunarae · BOE Generator</div>
      </div>
      <div style={{ padding: '12px 16px', borderBottom: '1px solid #F1F3F7', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A' }}>BOE-2024-11-042</div>
          <div style={{ fontSize: 10, color: '#94A3B8', marginTop: 2 }}>Beitbridge ZWBB · Road · RBZ Rate</div>
        </div>
        <div style={{ background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', borderRadius: 7, padding: '5px 12px', fontSize: 10, fontWeight: 700, color: '#fff' }}>Export XML</div>
      </div>
      <div style={{ padding: '7px 16px', background: '#F7F8FA', display: 'grid', gridTemplateColumns: '2fr 86px 46px 58px 68px', gap: 8 }}>
        {['Item','HS Code','Duty','Total','Status'].map(h => (
          <div key={h} style={{ fontSize: 9, fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em' }}>{h}</div>
        ))}
      </div>
      {rows.map(({ name, hs, duty, total, status, sc, sb }) => (
        <div key={name} style={{ padding: '11px 16px', borderBottom: '1px solid #F8FAFC', display: 'grid', gridTemplateColumns: '2fr 86px 46px 58px 68px', gap: 8, alignItems: 'center' }}>
          <div style={{ fontSize: 11.5, color: '#0F172A', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
          <div style={{ fontSize: 10, color: '#64748B', fontFamily: 'monospace' }}>{hs}</div>
          <div style={{ fontSize: 11.5, color: '#4F46E5', fontWeight: 600 }}>{duty}</div>
          <div style={{ fontSize: 11.5, color: '#0F172A', fontWeight: 600 }}>{total}</div>
          <div style={{ background: sb, color: sc, fontSize: 8.5, fontWeight: 700, borderRadius: 5, padding: '3px 7px', letterSpacing: '0.05em', textAlign: 'center', whiteSpace: 'nowrap' }}>{status}</div>
        </div>
      ))}
      <div style={{ padding: '11px 16px', background: '#F7F8FA', borderTop: '1px solid #E8EAED', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontSize: 10, color: '#94A3B8' }}>3 items · 2 compliance flags</div>
        <div>
          <span style={{ fontSize: 10, color: '#94A3B8', marginRight: 6 }}>Total Duties</span>
          <span style={{ fontSize: 13, fontWeight: 800, color: '#0F172A' }}>USD 2,847.50</span>
        </div>
      </div>
    </div>
  )
}

/* ─── Hero ───────────────────────────────────────────────────────── */
function Hero({ onNavigate, isGuest }) {
  const stats = [
    { value: 549,  suffix: '+',     label: 'HS Codes Trained' },
    { value: 27,   suffix: '',      label: 'Ports of Entry'   },
    { value: 14.5, suffix: '%',     label: 'VAT Rate'         },
    { value: 2,    suffix: ' Acts', label: 'Compliance Acts'  },
  ]
  const primaryBtn = {
    background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', border: 'none', borderRadius: 10,
    padding: '14px 28px', fontSize: 15, fontWeight: 700, color: '#fff', cursor: 'pointer',
    boxShadow: '0 4px 24px rgba(79,70,229,0.42)', transition: 'all 0.22s ease',
    letterSpacing: '-0.01em', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 8,
  }
  const ghostBtn = {
    background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 10,
    padding: '14px 28px', fontSize: 15, fontWeight: 600, color: 'rgba(255,255,255,0.82)',
    cursor: 'pointer', transition: 'all 0.22s ease', whiteSpace: 'nowrap',
    display: 'inline-flex', alignItems: 'center', gap: 8,
  }
  return (
    <section style={{ position: 'relative', background: '#06080F', minHeight: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
        <div style={{ position: 'absolute', top: '-20%', left: '-8%', width: 800, height: 800, borderRadius: '50%', background: 'radial-gradient(circle,rgba(79,70,229,0.34) 0%,transparent 65%)', filter: 'blur(56px)' }}/>
        <div style={{ position: 'absolute', bottom: '-15%', right: '-8%', width: 700, height: 700, borderRadius: '50%', background: 'radial-gradient(circle,rgba(124,58,237,0.24) 0%,transparent 65%)', filter: 'blur(56px)' }}/>
        <div style={{ position: 'absolute', top: '45%', left: '50%', transform: 'translate(-50%,-50%)', width: 1100, height: 520, borderRadius: '50%', background: 'radial-gradient(ellipse,rgba(99,102,241,0.07) 0%,transparent 65%)' }}/>
        <div style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(rgba(255,255,255,0.022) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.022) 1px,transparent 1px)', backgroundSize: '64px 64px' }}/>
      </div>
      <div className="hero-content" style={{ position: 'relative', zIndex: 1, flex: 1, display: 'flex', alignItems: 'center', paddingTop: 'clamp(88px,13vh,128px)', paddingBottom: 'clamp(40px,6vh,72px)', width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'clamp(32px,5vw,72px)', alignItems: 'center', width: '100%' }}>
          <div style={{ flex: '1 1 340px', minWidth: 0 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginBottom: 28, background: 'rgba(99,102,241,0.14)', border: '1px solid rgba(99,102,241,0.32)', borderRadius: 9999, padding: '6px 14px 6px 10px' }}>
              <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#818CF8', boxShadow: '0 0 10px rgba(129,140,248,0.8)', animation: 'pulse 2s ease-in-out infinite' }}/>
              <span style={{ fontSize: 11, fontWeight: 600, color: '#A5B4FC', letterSpacing: '0.08em', textTransform: 'uppercase' }}>Zimbabwe Customs AI Platform</span>
            </div>
            <h1 style={{ fontSize: 'clamp(38px,5.6vw,80px)', fontWeight: 800, lineHeight: 1.03, letterSpacing: '-0.03em', marginBottom: 24, color: '#FFFFFF' }}>
              Invoice to<br/>ZIMRA XML<br/>
              <span style={{ background: 'linear-gradient(90deg,#818CF8,#C4B5FD)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>in minutes.</span>
            </h1>
            <p style={{ fontSize: 'clamp(15px,1.5vw,18px)', color: 'rgba(255,255,255,0.56)', lineHeight: 1.78, marginBottom: 40, maxWidth: 460 }}>
              Upload any invoice. Lunarae AI classifies every line item against the Zimbabwe Tariff Book, checks CBCA &amp; licence compliance, and exports a complete ASYCUDA World XML — automatically.
            </p>
            <div className="hero-cta-group" style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {isGuest ? (
                <>
                  <button onClick={() => onNavigate('register')} style={primaryBtn}
                    onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 10px 40px rgba(79,70,229,0.58)' }}
                    onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)';    e.currentTarget.style.boxShadow = '0 4px 24px rgba(79,70,229,0.42)' }}>
                    Start Free Trial <IArrow/>
                  </button>
                  <button onClick={() => onNavigate('login')} style={ghostBtn}
                    onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.11)'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.36)' }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.18)' }}>
                    Sign In
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => onNavigate('boe')} style={primaryBtn}
                    onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 10px 40px rgba(79,70,229,0.58)' }}
                    onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)';    e.currentTarget.style.boxShadow = '0 4px 24px rgba(79,70,229,0.42)' }}>
                    Generate BOE <IArrow/>
                  </button>
                  <button onClick={() => onNavigate('viewer')} style={ghostBtn}
                    onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.11)'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.36)' }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.18)' }}>
                    View SAD Form
                  </button>
                </>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 24px', marginTop: 28 }}>
              {['No credit card required','ASYCUDA World compatible','SI 35/2024 compliant'].map(t => (
                <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ color: '#10B981' }}><ICheck size={11}/></span>
                  <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.36)' }}>{t}</span>
                </div>
              ))}
            </div>
          </div>
          <div style={{ flex: '1 1 360px', minWidth: 0, position: 'relative' }}>
            <div style={{ position: 'absolute', inset: -60, background: 'radial-gradient(ellipse,rgba(79,70,229,0.18) 0%,transparent 68%)', zIndex: 0, pointerEvents: 'none' }}/>
            <div style={{ position: 'relative', zIndex: 1 }}><ProductMockup/></div>
          </div>
        </div>
      </div>
      <div style={{ position: 'relative', zIndex: 1, background: 'rgba(255,255,255,0.04)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', borderTop: '1px solid rgba(255,255,255,0.08)', padding: '20px 0' }}>
        <div className="hero-content" style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
          <div className="stats-bar" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-around', gap: '20px 32px' }}>
            {stats.map(({ value, suffix, label }) => (
              <div key={label} className="stat-item" style={{ textAlign: 'center', minWidth: 80 }}>
                <div style={{ fontSize: 'clamp(22px,2.8vw,32px)', fontWeight: 700, color: '#C4B5FD', lineHeight: 1 }}>
                  <StatCounter value={value} suffix={suffix}/>
                </div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.38)', textTransform: 'uppercase', letterSpacing: '0.08em', marginTop: 4 }}>{label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

/* ─── Trust Strip ────────────────────────────────────────────────── */
function TrustStrip() {
  const items = ['ZIMRA ASYCUDA World','Zimbabwe Tariff Book','SI 35/2024 CBCA','SI 122/2017 Licences','Customs & Excise Act','VAT Act 14.5%','549+ HS Codes','27 Ports of Entry']
  return (
    <div style={{ background: '#FFFFFF', borderBottom: '1px solid #E8EAED', padding: '13px 0', overflow: 'hidden' }}>
      <div className="container" style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px 20px' }}>
          {items.map((item, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <div style={{ width: 4, height: 4, borderRadius: '50%', background: '#4F46E5', opacity: 0.35 }}/>
              <span style={{ fontSize: 'clamp(10px,1.1vw,11.5px)', color: '#64748B', fontWeight: 500, whiteSpace: 'nowrap', letterSpacing: '0.01em' }}>{item}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ─── Feature Split — dark section, big left+right ───────────────── */
function FeatureSplit({ onNavigate }) {
  return (
    <section style={{ background: '#060A14', padding: 'clamp(80px,10vw,128px) 0', overflow: 'hidden' }}>
      <div className="container" style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'clamp(40px,6vw,96px)', alignItems: 'center' }}>

          {/* Left: copy */}
          <div style={{ flex: '1 1 340px', minWidth: 0 }}>
            <SectionReveal>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, marginBottom: 20, background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.22)', borderRadius: 9999, padding: '5px 13px' }}>
                <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#818CF8' }}/>
                <span style={{ fontSize: 10, fontWeight: 700, color: '#818CF8', letterSpacing: '0.1em', textTransform: 'uppercase' }}>Platform</span>
              </div>
              <h2 style={{ fontSize: 'clamp(28px,4vw,56px)', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.03em', lineHeight: 1.08, marginBottom: 22 }}>
                The only AI that<br/>
                <span style={{ background: 'linear-gradient(90deg,#818CF8,#C4B5FD)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>
                  speaks Zimbabwe customs law.
                </span>
              </h2>
              <p style={{ fontSize: 16, color: 'rgba(255,255,255,0.48)', lineHeight: 1.8, marginBottom: 36, maxWidth: 440 }}>
                Trained on the full Zimbabwe Tariff Book, SI 35/2024 CBCA, and SI 122/2017 import licence rules. Not a generic AI — a specialist.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {[
                  { Icon: IDatabase, label: 'Zimbabwe Tariff Book — 549+ HS codes with live duty rates.' },
                  { Icon: IShield,   label: 'CBCA & licence compliance checked per line item, automatically.' },
                  { Icon: ICode,     label: 'ASYCUDA XML generated at live RBZ exchange rates.' },
                ].map(({ Icon, label }) => (
                  <div key={label} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ width: 34, height: 34, borderRadius: 9, background: 'rgba(79,70,229,0.15)', border: '1px solid rgba(79,70,229,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#818CF8', flexShrink: 0 }}>
                      <Icon size={15}/>
                    </div>
                    <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)', lineHeight: 1.65, marginTop: 6 }}>{label}</p>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 36 }}>
                <button
                  onClick={() => onNavigate('register')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', border: 'none', borderRadius: 10, padding: '13px 26px', fontSize: 14, fontWeight: 700, color: '#FFFFFF', cursor: 'pointer', boxShadow: '0 4px 24px rgba(79,70,229,0.4)', transition: 'all 0.2s' }}
                  onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 10px 40px rgba(79,70,229,0.55)' }}
                  onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)';    e.currentTarget.style.boxShadow = '0 4px 24px rgba(79,70,229,0.4)' }}>
                  Try it free <IArrow size={13}/>
                </button>
              </div>
            </SectionReveal>
          </div>

          {/* Right: mockup with glow */}
          <div style={{ flex: '1 1 360px', minWidth: 0, position: 'relative' }}>
            <SectionReveal delay={120}>
              <div style={{ position: 'absolute', inset: -80, background: 'radial-gradient(ellipse,rgba(79,70,229,0.2) 0%,transparent 65%)', pointerEvents: 'none', zIndex: 0 }}/>
              <div style={{ position: 'relative', zIndex: 1 }}><ProductMockup/></div>

              {/* Floating badge */}
              <div style={{ position: 'absolute', bottom: -18, left: -18, background: '#FFFFFF', borderRadius: 12, padding: '12px 16px', boxShadow: '0 8px 32px rgba(15,23,42,0.18)', display: 'flex', alignItems: 'center', gap: 10, zIndex: 2 }}>
                <div style={{ width: 36, height: 36, borderRadius: 9, background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10B981' }}>
                  <ICheck size={16}/>
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A' }}>XML Ready</div>
                  <div style={{ fontSize: 10, color: '#64748B' }}>ASYCUDA World compliant</div>
                </div>
              </div>
            </SectionReveal>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ─── Workflow Timeline ───────────────────────────────────────────── */
function WorkflowSection() {
  const [activeStep, setActiveStep] = useState(0)

  useEffect(() => {
    const t = setInterval(() => setActiveStep(s => (s + 1) % 7), 1800)
    return () => clearInterval(t)
  }, [])

  const steps = [
    { Icon: IUpload,   label: 'Upload Invoice',    desc: 'PDF, DOCX, CSV, XML — any format',  color: '#4F46E5' },
    { Icon: IFile,     label: 'Parse Line Items',  desc: 'Every product extracted by AI',       color: '#6366F1' },
    { Icon: IDatabase, label: 'HS Classification', desc: '549+ Zimbabwe Tariff Book codes',     color: '#7C3AED' },
    { Icon: IShield,   label: 'CBCA Check',        desc: 'SI 35/2024 applied per item',         color: '#8B5CF6' },
    { Icon: IClock,    label: 'Duty Calculation',  desc: 'Duties + VAT 14.5% + RBZ rate',       color: '#A78BFA' },
    { Icon: ICheck,    label: 'Compliance Review', desc: 'CLEAR, CBCA, LICENCE, or PROHIBITED', color: '#818CF8' },
    { Icon: ICode,     label: 'Export ASYCUDA XML',desc: 'ZIMRA-ready, one click',              color: '#C4B5FD' },
  ]

  return (
    <section style={{ background: '#060A14', padding: 'clamp(72px,9vw,112px) 0', overflow: 'hidden' }}>
      <div className="container" style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <SectionReveal>
          <div style={{ textAlign: 'center', marginBottom: 64 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#818CF8', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 14 }}>How It Works</div>
            <h2 style={{ fontSize: 'clamp(28px,3.8vw,52px)', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.025em', lineHeight: 1.1 }}>
              Seven steps.<br/>
              <span style={{ background: 'linear-gradient(90deg,#818CF8,#C4B5FD)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>
                Under five minutes.
              </span>
            </h2>
            <p style={{ fontSize: 15, color: 'rgba(255,255,255,0.4)', marginTop: 14, maxWidth: 380, margin: '14px auto 0' }}>
              From raw invoice to ZIMRA XML, fully automated.
            </p>
          </div>
        </SectionReveal>

        {/* Steps — horizontal scroll on mobile */}
        <div style={{ overflowX: 'auto', paddingBottom: 8, marginBottom: 48, WebkitOverflowScrolling: 'touch' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', minWidth: 760, gap: 0 }}>
            {steps.map(({ Icon, label, desc, color }, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'flex-start', flex: 1 }}>
                <div
                  style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '0 6px', cursor: 'default' }}
                  onMouseEnter={() => setActiveStep(i)}
                >
                  {/* Step circle */}
                  <div style={{
                    width: 52, height: 52, borderRadius: '50%', flexShrink: 0, marginBottom: 12,
                    background: activeStep === i ? 'linear-gradient(135deg,#4F46E5,#7C3AED)' : 'rgba(79,70,229,0.12)',
                    border: activeStep === i ? 'none' : '1px solid rgba(79,70,229,0.25)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: activeStep === i ? '#FFFFFF' : '#818CF8',
                    transition: 'all 0.35s ease',
                    boxShadow: activeStep === i ? '0 0 28px rgba(79,70,229,0.5)' : 'none',
                  }}>
                    <Icon size={20}/>
                  </div>
                  <div style={{ fontSize: 9, fontWeight: 700, color: '#4F46E5', letterSpacing: '0.08em', marginBottom: 5 }}>0{i + 1}</div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: activeStep === i ? '#FFFFFF' : 'rgba(255,255,255,0.6)', textAlign: 'center', lineHeight: 1.3, transition: 'color 0.25s', marginBottom: 4 }}>{label}</div>
                  <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.3)', textAlign: 'center', lineHeight: 1.4, maxWidth: 100 }}>{desc}</div>
                </div>
                {/* Connector */}
                {i < steps.length - 1 && (
                  <div style={{ width: 32, flexShrink: 0, marginTop: 25, display: 'flex', alignItems: 'center' }}>
                    <div style={{ flex: 1, height: 1, background: i < activeStep ? 'linear-gradient(90deg,#4F46E5,#7C3AED)' : 'rgba(255,255,255,0.08)', transition: 'background 0.35s' }}/>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Active step detail card */}
        <SectionReveal>
          <div style={{ background: 'rgba(79,70,229,0.08)', border: '1px solid rgba(79,70,229,0.2)', borderRadius: 16, padding: '24px 28px', display: 'flex', alignItems: 'center', gap: 16, transition: 'all 0.35s', flexWrap: 'wrap' }}>
            <div style={{ width: 44, height: 44, borderRadius: 11, background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', flexShrink: 0 }}>
              {(() => { const { Icon } = steps[activeStep]; return <Icon size={18}/> })()}
            </div>
            <div style={{ flex: 1, minWidth: 120 }}>
              <div style={{ fontSize: 9, fontWeight: 700, color: '#818CF8', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 3 }}>Step 0{activeStep + 1}</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF' }}>{steps[activeStep].label}</div>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.45)', marginTop: 2 }}>{steps[activeStep].desc}</div>
            </div>
            {/* Progress dots */}
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, flexShrink: 0 }}>
              {steps.map((_, i) => (
                <div key={i} onClick={() => setActiveStep(i)} style={{ width: i === activeStep ? 20 : 6, height: 6, borderRadius: 3, background: i === activeStep ? '#4F46E5' : 'rgba(255,255,255,0.12)', transition: 'all 0.3s', cursor: 'pointer' }}/>
              ))}
            </div>
          </div>
        </SectionReveal>
      </div>
    </section>
  )
}

/* ─── Feature Grid (8 cards, 4×2, premium hover) ────────────────── */
function FeatureGrid() {
  const features = [
    { Icon: IDatabase, accent: '#4F46E5', title: 'AI BOE Analysis',         desc: 'Upload any invoice. Every line extracted, classified, and priced against the Zimbabwe Tariff Book.' },
    { Icon: ICode,     accent: '#7C3AED', title: 'ASYCUDA XML Export',      desc: 'ZIMRA-ready XML generated instantly. All required declaration fields populated.' },
    { Icon: IGlobe,    accent: '#0EA5E9', title: 'Offline Capability',       desc: 'BOE drafts and HS codes cached locally. Works without internet, syncs when back online.' },
    { Icon: IShield,   accent: '#10B981', title: 'Zimbabwe HS Intelligence', desc: '549+ trained HS codes covering the full Tariff Book with automatic duty rate lookup.' },
    { Icon: IBolt,     accent: '#F59E0B', title: 'Instant Compliance Flags', desc: 'CBCA and import licence flags per line — no manual cross-referencing of SI 35/2024.' },
    { Icon: ICheck,    accent: '#EF4444', title: 'CBCA Validation',          desc: 'Every item gets CLEAR, CBCA, LICENCE, or PROHIBITED — automatically.' },
    { Icon: IUsers,    accent: '#8B5CF6', title: 'Multi-user Accounts',      desc: 'Invite clearing agents and clerks. Manage roles, permissions, and access per company.' },
    { Icon: IClock,    accent: '#64748B', title: 'Full Audit Trails',        desc: 'Every BOE action logged with timestamps. Complete history for compliance reviews.' },
  ]
  return (
    <section style={{ background: '#F7F8FA', padding: 'clamp(72px,9vw,112px) 0' }}>
      <div className="container" style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <SectionReveal>
          <div style={{ textAlign: 'center', marginBottom: 56 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#4F46E5', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 14 }}>Everything Included</div>
            <h2 style={{ fontSize: 'clamp(26px,3.8vw,48px)', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.025em', lineHeight: 1.1 }}>
              Built for clearing agents.<br/>Designed to clear faster.
            </h2>
          </div>
        </SectionReveal>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(260px,100%),1fr))', border: '1px solid #E8EAED', borderRadius: 24, overflow: 'hidden' }}>
          {features.map(({ Icon, accent, title, desc }, i) => (
            <SectionReveal key={title} delay={i * 40}>
              <div
                style={{ padding: '30px 26px', background: '#FFFFFF', borderRight: '1px solid #E8EAED', borderBottom: '1px solid #E8EAED', transition: 'background 0.18s, transform 0.18s', height: '100%', cursor: 'default' }}
                onMouseEnter={e => { e.currentTarget.style.background = '#FAFAFF' }}
                onMouseLeave={e => { e.currentTarget.style.background = '#FFFFFF' }}
              >
                <div style={{ width: 44, height: 44, borderRadius: 12, background: `${accent}12`, border: `1px solid ${accent}22`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: accent, marginBottom: 16, transition: 'all 0.2s' }}>
                  <Icon size={19}/>
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A', marginBottom: 8, letterSpacing: '-0.01em', lineHeight: 1.3 }}>{title}</div>
                <div style={{ fontSize: 13, color: '#64748B', lineHeight: 1.68 }}>{desc}</div>
              </div>
            </SectionReveal>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ─── Stats Section — dark gradient, animated counters ───────────── */
function StatsSection() {
  const stats = [
    { value: 549,  suffix: '+',  label: 'HS Codes Trained',    desc: 'Full Zimbabwe Tariff Book coverage',    Icon: IDatabase, color: '#818CF8' },
    { value: 27,   suffix: '',   label: 'Ports of Entry',       desc: 'Every Zimbabwe customs office',         Icon: IGlobe,    color: '#A78BFA' },
    { value: 99,   suffix: '%',  label: 'First-pass Accuracy',  desc: 'ZIMRA XML submissions accepted',        Icon: ICheck,    color: '#C4B5FD' },
    { value: 5,    suffix: 'min',label: 'Average BOE Time',     desc: 'From invoice upload to XML export',     Icon: IClock,    color: '#818CF8' },
  ]
  return (
    <section style={{ background: 'linear-gradient(135deg,#06080F 0%,#130B2E 50%,#06080F 100%)', padding: 'clamp(72px,9vw,112px) 0', position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(rgba(255,255,255,0.018) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.018) 1px,transparent 1px)', backgroundSize: '52px 52px', pointerEvents: 'none' }}/>
      <div style={{ position: 'absolute', top: '-30%', left: '50%', transform: 'translateX(-50%)', width: 900, height: 600, background: 'radial-gradient(ellipse,rgba(79,70,229,0.14) 0%,transparent 65%)', pointerEvents: 'none' }}/>
      <div className="container" style={{ position: 'relative', zIndex: 1, width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <SectionReveal>
          <div style={{ textAlign: 'center', marginBottom: 60 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#818CF8', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 14 }}>By The Numbers</div>
            <h2 style={{ fontSize: 'clamp(28px,3.8vw,52px)', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.025em', lineHeight: 1.1 }}>
              Precision that clears faster.
            </h2>
          </div>
        </SectionReveal>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(240px,100%),1fr))', gap: 16 }}>
          {stats.map(({ value, suffix, label, desc, Icon, color }, i) => (
            <SectionReveal key={label} delay={i * 80}>
              <div
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 20, padding: '32px 26px', transition: 'border-color 0.2s, background 0.2s', height: '100%' }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(79,70,229,0.3)'; e.currentTarget.style.background = 'rgba(79,70,229,0.07)' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.07)'; e.currentTarget.style.background = 'rgba(255,255,255,0.04)' }}
              >
                <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(79,70,229,0.15)', border: '1px solid rgba(79,70,229,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', color, marginBottom: 20 }}>
                  <Icon size={17}/>
                </div>
                <div style={{ fontSize: 'clamp(32px,4vw,48px)', fontWeight: 800, color: '#FFFFFF', lineHeight: 1, letterSpacing: '-0.03em', marginBottom: 6 }}>
                  <StatCounter value={value} suffix={suffix}/>
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'rgba(255,255,255,0.85)', marginBottom: 6 }}>{label}</div>
                <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.35)', lineHeight: 1.55 }}>{desc}</div>
              </div>
            </SectionReveal>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ─── Compliance Panel — interactive status badges ────────────────── */
function CompliancePanel() {
  const [active, setActive] = useState(null)
  const statuses = [
    { id: 'CLEAR',      dot: '#10B981', bg: 'rgba(16,185,129,0.07)',  border: 'rgba(16,185,129,0.18)', hbg: 'rgba(16,185,129,0.13)', color: '#059669', title: 'Clear for Entry',        desc: 'All requirements met. No CBCA declaration, import licence, or additional permits required. Item may proceed to assessment.' },
    { id: 'CBCA',       dot: '#F59E0B', bg: 'rgba(245,158,11,0.07)', border: 'rgba(245,158,11,0.18)', hbg: 'rgba(245,158,11,0.13)', color: '#B45309', title: 'CBCA Declaration',        desc: 'Cross Border Currency Act (SI 35/2024) required. Applies to consumer goods — cosmetics, electronics, clothing, food items.' },
    { id: 'LICENCE',    dot: '#F97316', bg: 'rgba(249,115,22,0.07)', border: 'rgba(249,115,22,0.18)', hbg: 'rgba(249,115,22,0.13)', color: '#C2410C', title: 'Import Licence Only',     desc: 'Specific import licence required (SI 122/2017). No CBCA triggered. MCAZ for pharmaceuticals, OPC for batteries and detergents.' },
    { id: 'PROHIBITED', dot: '#EF4444', bg: 'rgba(239,68,68,0.07)',  border: 'rgba(239,68,68,0.18)',  hbg: 'rgba(239,68,68,0.12)',  color: '#B91C1C', title: 'CBCA + Import Licence',   desc: 'Both CBCA declaration and import licence required. Applies to batteries, surface-active agents, and certain medical devices.' },
  ]
  return (
    <section style={{ background: '#FFFFFF', padding: 'clamp(72px,9vw,112px) 0' }}>
      <div className="container" style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'clamp(40px,6vw,96px)', alignItems: 'flex-start' }}>

          {/* Left */}
          <div style={{ flex: '1 1 320px', minWidth: 0 }}>
            <SectionReveal>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#4F46E5', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 16 }}>Compliance Intelligence</div>
              <h2 style={{ fontSize: 'clamp(26px,3.8vw,48px)', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.025em', lineHeight: 1.1, marginBottom: 18 }}>
                Every item checked.<br/>Every flag surfaced.
              </h2>
              <p style={{ fontSize: 16, color: '#64748B', lineHeight: 1.78, marginBottom: 32, maxWidth: 400 }}>
                Lunarae applies SI 35/2024 CBCA and SI 122/2017 import licence rules per line item. No manual cross-referencing. No missed flags.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {['CBCA (SI 35/2024)','Import Licences (SI 122/2017)','MCAZ Pharmaceutical licences','Battery import controls','Surface-active agent licences'].map(r => (
                  <div key={r} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ color: '#4F46E5', flexShrink: 0 }}><ICheck size={12}/></span>
                    <span style={{ fontSize: 13.5, color: '#475569' }}>{r}</span>
                  </div>
                ))}
              </div>
            </SectionReveal>
          </div>

          {/* Right — interactive panel */}
          <div style={{ flex: '1 1 340px', minWidth: 0 }}>
            <SectionReveal delay={100}>
              <div style={{ fontSize: 10, fontWeight: 700, color: '#94A3B8', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 14 }}>Hover to explore each status</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {statuses.map(({ id, dot, bg, border, hbg, color, title, desc }) => {
                  const isActive = active === id
                  return (
                    <div
                      key={id}
                      style={{ background: isActive ? hbg : bg, border: `1px solid ${border}`, borderRadius: 14, padding: isActive ? '18px 20px' : '14px 18px', cursor: 'default', transition: 'all 0.25s ease' }}
                      onMouseEnter={() => setActive(id)}
                      onMouseLeave={() => setActive(null)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
                        <div style={{ width: 8, height: 8, borderRadius: '50%', background: dot, boxShadow: isActive ? `0 0 10px ${dot}` : 'none', flexShrink: 0, transition: 'box-shadow 0.25s' }}/>
                        <span style={{ fontSize: 10, fontWeight: 800, color, letterSpacing: '0.07em' }}>{id}</span>
                        <span style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginLeft: 4 }}>{title}</span>
                      </div>
                      {isActive && (
                        <p style={{ fontSize: 13, color: '#475569', lineHeight: 1.65, marginTop: 10, marginLeft: 17 }}>{desc}</p>
                      )}
                    </div>
                  )
                })}
              </div>
              <div style={{ marginTop: 18, background: 'rgba(79,70,229,0.04)', border: '1px solid rgba(79,70,229,0.1)', borderRadius: 12, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 28, height: 28, borderRadius: 7, background: 'rgba(79,70,229,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#4F46E5', flexShrink: 0 }}>
                  <IBolt size={13}/>
                </div>
                <span style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>Lunarae assigns these statuses automatically — no manual lookup needed.</span>
              </div>
            </SectionReveal>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ─── Zimbabwe Map ───────────────────────────────────────────────── */
function CoverageSection() {
  const [hovered, setHovered] = useState(null)
  const ports = [
    { code: 'ZWKZ', name: 'Kazungula',     type: 'Road · River', x: 38,  y: 68,  primary: false },
    { code: 'ZWVF', name: 'Victoria Falls', type: 'Road · Air',  x: 64,  y: 55,  primary: true  },
    { code: 'ZWKB', name: 'Kariba',         type: 'Lake Port',   x: 102, y: 98,  primary: false },
    { code: 'ZWCH', name: 'Chirundu',       type: 'Road · Rail', x: 130, y: 55,  primary: true  },
    { code: 'ZWNY', name: 'Nyamapanda',     type: 'Road',        x: 268, y: 50,  primary: false },
    { code: 'ZWHA', name: 'Harare Airport', type: 'Air · Road',  x: 248, y: 128, primary: true  },
    { code: 'ZWFB', name: 'Forbes / Mutare',type: 'Road · Rail', x: 382, y: 118, primary: true  },
    { code: 'ZWBA', name: 'Bulawayo',       type: 'Road · Air',  x: 135, y: 205, primary: false },
    { code: 'ZWPT', name: 'Plumtree',       type: 'Road',        x: 84,  y: 228, primary: false },
    { code: 'ZWBB', name: 'Beitbridge',     type: 'Road · Rail', x: 208, y: 278, primary: true  },
  ]
  return (
    <section style={{ background: '#060A14', padding: 'clamp(72px,9vw,112px) 0', overflow: 'hidden', position: 'relative' }}>
      <div style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(rgba(255,255,255,0.018) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.018) 1px,transparent 1px)', backgroundSize: '52px 52px', pointerEvents: 'none' }}/>
      <div className="container" style={{ position: 'relative', zIndex: 1, width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'clamp(40px,6vw,96px)', alignItems: 'center' }}>

          {/* Left */}
          <div style={{ flex: '1 1 280px', minWidth: 0 }}>
            <SectionReveal>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#818CF8', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 16 }}>National Coverage</div>
              <h2 style={{ fontSize: 'clamp(28px,4vw,52px)', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.025em', lineHeight: 1.1, marginBottom: 20 }}>
                Every border.<br/>Every port.<br/>
                <span style={{ background: 'linear-gradient(90deg,#818CF8,#C4B5FD)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>All Zimbabwe.</span>
              </h2>
              <p style={{ fontSize: 15, color: 'rgba(255,255,255,0.44)', lineHeight: 1.78, marginBottom: 36, maxWidth: 340 }}>
                Road, air, rail, and river. From Beitbridge to Victoria Falls, Chirundu to Forbes — every port of entry supported.
              </p>
              <div style={{ display: 'flex', gap: 32, flexWrap: 'wrap' }}>
                {[['27','Ports'],['4','Modes'],['549+','HS Codes']].map(([v, l]) => (
                  <div key={l}>
                    <div style={{ fontSize: 30, fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.03em', lineHeight: 1 }}>{v}</div>
                    <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', marginTop: 4, letterSpacing: '0.04em' }}>{l}</div>
                  </div>
                ))}
              </div>
              {hovered && (
                <div style={{ marginTop: 28, background: 'rgba(79,70,229,0.1)', border: '1px solid rgba(79,70,229,0.25)', borderRadius: 12, padding: '14px 18px', transition: 'all 0.2s' }}>
                  <div style={{ fontSize: 10, color: '#818CF8', letterSpacing: '0.07em', fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>{hovered.code}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF', marginBottom: 3 }}>{hovered.name}</div>
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)' }}>{hovered.type}</div>
                </div>
              )}
            </SectionReveal>
          </div>

          {/* Right — SVG Map */}
          <div style={{ flex: '1 1 380px', minWidth: 0 }}>
            <SectionReveal delay={100}>
              <svg viewBox="0 0 430 310" style={{ width: '100%', height: 'auto', display: 'block' }}>
                <defs>
                  <radialGradient id="mapGlow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.18"/>
                    <stop offset="100%" stopColor="#4F46E5" stopOpacity="0"/>
                  </radialGradient>
                  <filter id="dotGlow" x="-100%" y="-100%" width="300%" height="300%">
                    <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="blur"/>
                    <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
                  </filter>
                </defs>
                {/* Glow background */}
                <ellipse cx="215" cy="160" rx="200" ry="145" fill="url(#mapGlow)"/>
                {/* Zimbabwe outline — approximate polygon */}
                <path
                  d="M 32,60 L 58,24 L 118,10 L 188,22 L 256,12 L 316,34 L 386,80 L 406,124 L 390,178 L 362,220 L 316,268 L 252,290 L 190,280 L 136,256 L 82,232 L 44,190 L 18,140 L 16,90 Z"
                  fill="rgba(79,70,229,0.07)"
                  stroke="rgba(99,102,241,0.3)"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                {/* Subtle grid over map */}
                {[80,130,180,230,280].map(y => (
                  <line key={`h${y}`} x1="0" y1={y} x2="430" y2={y} stroke="rgba(255,255,255,0.02)" strokeWidth="1"/>
                ))}
                {[80,130,180,230,280,330,380].map(x => (
                  <line key={`v${x}`} x1={x} y1="0" x2={x} y2="310" stroke="rgba(255,255,255,0.02)" strokeWidth="1"/>
                ))}
                {/* Ports */}
                {ports.map(({ code, name, type, x, y, primary }) => {
                  const isHovered = hovered?.code === code
                  return (
                    <g key={code} style={{ cursor: 'pointer' }}
                       onMouseEnter={() => setHovered({ code, name, type })}
                       onMouseLeave={() => setHovered(null)}>
                      {/* Outer pulse ring */}
                      <circle cx={x} cy={y} r={primary ? 14 : 9} fill={isHovered ? 'rgba(129,140,248,0.2)' : (primary ? 'rgba(79,70,229,0.15)' : 'rgba(79,70,229,0.08)')} style={{ transition: 'all 0.2s' }}/>
                      {/* Core dot */}
                      <circle cx={x} cy={y} r={primary ? 5 : 3.5} fill={isHovered ? '#C4B5FD' : (primary ? '#818CF8' : '#4F46E5')} filter={primary ? 'url(#dotGlow)' : undefined} style={{ transition: 'all 0.2s' }}/>
                      {/* Primary port labels */}
                      {primary && (
                        <text x={x} y={y - 18} textAnchor="middle" fill={isHovered ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.55)'} fontSize="9" fontWeight="600" fontFamily="Inter, sans-serif" style={{ transition: 'fill 0.2s' }}>
                          {name}
                        </text>
                      )}
                    </g>
                  )
                })}
              </svg>
            </SectionReveal>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ─── Testimonials ───────────────────────────────────────────────── */
function SocialProof() {
  const [active, setActive] = useState(0)
  const testimonials = [
    { quote: 'We cut our BOE preparation time from 3 hours to under 20 minutes. The AI catches HS code errors that used to cost us penalty fees at Beitbridge.', name: 'Takudzwa M.', role: 'Senior Clearing Agent', company: 'Harare', initials: 'TM' },
    { quote: 'The CBCA compliance flags are the best part. We no longer cross-reference SI 35/2024 manually for every shipment. Lunarae does it per line item.', name: 'Nomsa D.', role: 'Company Owner', company: 'Bulawayo', initials: 'ND' },
    { quote: 'ASYCUDA XML export is accurate. First-time submissions to ZIMRA every time — zero rejections since we switched. The duty calculations are always correct.', name: 'Farai K.', role: 'Customs Clearing Manager', company: 'Beitbridge', initials: 'FK' },
  ]

  useEffect(() => {
    const t = setInterval(() => setActive(a => (a + 1) % testimonials.length), 4500)
    return () => clearInterval(t)
  }, [])

  return (
    <section style={{ background: '#F7F8FA', padding: 'clamp(72px,9vw,112px) 0' }}>
      <div className="container" style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <SectionReveal>
          <div style={{ textAlign: 'center', marginBottom: 56 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#4F46E5', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 14 }}>Trusted By</div>
            <h2 style={{ fontSize: 'clamp(26px,3.8vw,48px)', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.025em', lineHeight: 1.1 }}>
              Clearing agents across Zimbabwe
            </h2>
          </div>
        </SectionReveal>

        {/* Featured testimonial */}
        <SectionReveal delay={80}>
          <div style={{ background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 24, padding: 'clamp(32px,5vw,52px)', marginBottom: 24, boxShadow: '0 4px 32px rgba(15,23,42,0.06)', position: 'relative', overflow: 'hidden' }}>
            <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: 'linear-gradient(90deg,#4F46E5,#7C3AED)' }}/>
            <div style={{ display: 'flex', gap: 4, marginBottom: 24 }}>
              {[...Array(5)].map((_,j) => <IStar key={j}/>)}
            </div>
            <p style={{ fontSize: 'clamp(17px,2.2vw,22px)', color: '#0F172A', lineHeight: 1.65, fontStyle: 'italic', fontWeight: 400, marginBottom: 32, maxWidth: 760 }}>
              "{testimonials[active].quote}"
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <div style={{ width: 48, height: 48, borderRadius: '50%', background: 'linear-gradient(135deg,#4F46E5,#7C3AED)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 800, color: '#FFFFFF', flexShrink: 0 }}>
                {testimonials[active].initials}
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}>{testimonials[active].name}</div>
                <div style={{ fontSize: 13, color: '#64748B' }}>{testimonials[active].role} · {testimonials[active].company}</div>
              </div>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                {testimonials.map((_, i) => (
                  <button key={i} onClick={() => setActive(i)}
                    style={{ width: i === active ? 24 : 8, height: 8, borderRadius: 4, background: i === active ? 'linear-gradient(135deg,#4F46E5,#7C3AED)' : '#E8EAED', border: 'none', cursor: 'pointer', transition: 'all 0.3s', padding: 0 }}/>
                ))}
              </div>
            </div>
          </div>
        </SectionReveal>

        {/* Three mini cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(260px,100%),1fr))', gap: 16 }}>
          {testimonials.map(({ quote, name, role, company, initials }, i) => (
            <SectionReveal key={name} delay={i * 80 + 120}>
              <div
                style={{ padding: '24px', background: '#FFFFFF', border: i === active ? '1px solid rgba(79,70,229,0.3)' : '1px solid #E8EAED', borderRadius: 18, cursor: 'pointer', transition: 'border-color 0.2s, transform 0.2s, box-shadow 0.2s', display: 'flex', flexDirection: 'column', gap: 14, height: '100%' }}
                onClick={() => setActive(i)}
                onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = '0 12px 40px rgba(15,23,42,0.08)' }}
                onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)';    e.currentTarget.style.boxShadow = 'none' }}
              >
                <div style={{ display: 'flex', gap: 3 }}>{[...Array(5)].map((_,j) => <IStar key={j}/>)}</div>
                <p style={{ fontSize: 13.5, color: '#475569', lineHeight: 1.68, fontStyle: 'italic', flex: 1 }}>"{quote.substring(0, 90)}…"</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(79,70,229,0.08)', border: '1px solid rgba(79,70,229,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800, color: '#4F46E5', flexShrink: 0 }}>{initials}</div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>{name}</div>
                    <div style={{ fontSize: 11, color: '#94A3B8' }}>{role} · {company}</div>
                  </div>
                </div>
              </div>
            </SectionReveal>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ─── Pricing ────────────────────────────────────────────────────── */
function PricingSection({ onNavigate, isGuest }) {
  const plans = [
    {
      name: 'Starter', price: 'Free', period: '',
      desc: 'For individual clearing agents getting started.',
      features: ['5 BOEs per month','AI HS Classification','ASYCUDA XML Export','CBCA Compliance Flags','Email Support'],
      cta: 'Start Free', ctaDest: isGuest ? 'register' : 'boe', dark: false,
    },
    {
      name: 'Professional', price: 'USD 49', period: '/month',
      desc: 'For active clearing agents and small agencies.',
      features: ['Unlimited BOEs','Everything in Starter','Import Cost Simulator','BOE History & Audit Trail','Priority Support'],
      cta: 'Start Free Trial', ctaDest: isGuest ? 'register' : 'checkout', dark: true,
    },
    {
      name: 'Enterprise', price: 'Custom', period: '',
      desc: 'For clearing houses and large freight forwarders.',
      features: ['Everything in Professional','Multi-user Company Accounts','Team Role Management','Dedicated Onboarding','SLA & Custom Integration'],
      cta: 'Contact Sales', ctaDest: isGuest ? 'register' : 'checkout', dark: false,
    },
  ]
  return (
    <section style={{ background: '#F7F8FA', padding: 'clamp(72px,9vw,112px) 0' }}>
      <div className="container" style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <SectionReveal>
          <div style={{ textAlign: 'center', marginBottom: 56 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#4F46E5', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 14 }}>Pricing</div>
            <h2 style={{ fontSize: 'clamp(26px,3.8vw,48px)', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.025em', lineHeight: 1.1, marginBottom: 12 }}>
              Simple. Transparent. No surprises.
            </h2>
            <p style={{ fontSize: 15, color: '#64748B', maxWidth: 400, margin: '0 auto', lineHeight: 1.72 }}>
              Start free. Scale as your business grows. No contracts.
            </p>
          </div>
        </SectionReveal>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(280px,100%),1fr))', gap: 20, alignItems: 'stretch' }}>
          {plans.map(({ name, price, period, desc, features, cta, ctaDest, dark }, i) => (
            <SectionReveal key={name} delay={i * 80}>
              <div
                style={{
                  padding: '36px 30px',
                  background: dark ? 'linear-gradient(145deg,#4338CA,#7C3AED)' : '#FFFFFF',
                  border: dark ? 'none' : '1px solid #E8EAED',
                  borderRadius: 24, position: 'relative',
                  transition: 'transform 0.22s, box-shadow 0.22s',
                  boxShadow: dark ? '0 20px 60px rgba(79,70,229,0.3)' : 'none',
                  height: '100%', display: 'flex', flexDirection: 'column',
                }}
                onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-5px)'; if(!dark) e.currentTarget.style.boxShadow = '0 20px 60px rgba(15,23,42,0.1)'; else e.currentTarget.style.boxShadow = '0 28px 80px rgba(79,70,229,0.42)' }}
                onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; if(!dark) e.currentTarget.style.boxShadow = 'none'; else e.currentTarget.style.boxShadow = '0 20px 60px rgba(79,70,229,0.3)' }}
              >
                {dark && (
                  <>
                    <div style={{ position: 'absolute', inset: 0, borderRadius: 24, backgroundImage: 'linear-gradient(rgba(255,255,255,0.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.04) 1px,transparent 1px)', backgroundSize: '36px 36px', pointerEvents: 'none' }}/>
                    <div style={{ position: 'absolute', top: 16, right: 20, background: 'rgba(255,255,255,0.2)', borderRadius: 20, padding: '4px 12px', fontSize: 9, fontWeight: 800, color: '#FFFFFF', letterSpacing: '0.09em', textTransform: 'uppercase' }}>Most Popular</div>
                  </>
                )}
                <div style={{ position: 'relative', zIndex: 1, flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: dark ? 'rgba(255,255,255,0.6)' : '#94A3B8', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 12 }}>{name}</div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginBottom: 8 }}>
                    <span style={{ fontSize: 42, fontWeight: 800, color: dark ? '#FFFFFF' : '#0F172A', letterSpacing: '-0.03em', lineHeight: 1 }}>{price}</span>
                    {period && <span style={{ fontSize: 14, color: dark ? 'rgba(255,255,255,0.55)' : '#64748B' }}>{period}</span>}
                  </div>
                  <p style={{ fontSize: 13.5, color: dark ? 'rgba(255,255,255,0.6)' : '#64748B', lineHeight: 1.6, marginBottom: 26 }}>{desc}</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 11, marginBottom: 28, flex: 1 }}>
                    {features.map(f => (
                      <div key={f} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ color: dark ? '#C4B5FD' : '#4F46E5', flexShrink: 0 }}><ICheck size={13}/></span>
                        <span style={{ fontSize: 13.5, color: dark ? 'rgba(255,255,255,0.85)' : '#475569' }}>{f}</span>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => onNavigate(ctaDest)}
                    style={{ width: '100%', background: dark ? 'rgba(255,255,255,0.18)' : 'rgba(79,70,229,0.06)', border: dark ? '1px solid rgba(255,255,255,0.3)' : '1px solid rgba(79,70,229,0.18)', borderRadius: 12, padding: '14px', fontSize: 14, fontWeight: 700, color: dark ? '#FFFFFF' : '#4F46E5', cursor: 'pointer', transition: 'all 0.18s' }}
                    onMouseEnter={e => { e.currentTarget.style.background = dark ? 'rgba(255,255,255,0.28)' : 'rgba(79,70,229,0.11)' }}
                    onMouseLeave={e => { e.currentTarget.style.background = dark ? 'rgba(255,255,255,0.18)' : 'rgba(79,70,229,0.06)' }}
                  >
                    {cta} →
                  </button>
                </div>
              </div>
            </SectionReveal>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ─── CTA Section ────────────────────────────────────────────────── */
function CTASection({ onNavigate, isGuest }) {
  const wBtn = { background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.45)', borderRadius: 12, padding: '16px 34px', fontSize: 16, fontWeight: 700, color: '#FFFFFF', cursor: 'pointer', transition: 'all 0.22s', display: 'inline-flex', alignItems: 'center', gap: 8 }
  const gBtn = { background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 12, padding: '16px 34px', fontSize: 16, fontWeight: 600, color: 'rgba(255,255,255,0.85)', cursor: 'pointer', transition: 'all 0.22s', display: 'inline-flex', alignItems: 'center', gap: 8 }
  return (
    <section style={{ position: 'relative', padding: 'clamp(88px,12vw,140px) 0', overflow: 'hidden', background: 'linear-gradient(135deg,#4338CA 0%,#7C3AED 100%)' }}>
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: 'radial-gradient(ellipse at 50% 60%,rgba(255,255,255,0.09) 0%,transparent 65%)' }}/>
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', backgroundImage: 'linear-gradient(rgba(255,255,255,0.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.035) 1px,transparent 1px)', backgroundSize: '44px 44px' }}/>
      <div className="container" style={{ textAlign: 'center', position: 'relative', zIndex: 1, width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <SectionReveal>
          <h2 style={{ fontSize: 'clamp(30px,5vw,68px)', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.03em', lineHeight: 1.05, marginBottom: 20 }}>
            Ready to clear<br/>
            <span style={{ background: 'linear-gradient(90deg,#C4B5FD,#E0D9FF)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>
              customs faster?
            </span>
          </h2>
          <p style={{ fontSize: 17, color: 'rgba(255,255,255,0.65)', maxWidth: 440, margin: '0 auto 48px', lineHeight: 1.75 }}>
            {isGuest
              ? 'Join clearing agents across Zimbabwe who prepare accurate Bills of Entry faster with fewer penalties.'
              : 'Automate ZIMRA customs declarations. Generate your first BOE in under five minutes.'}
          </p>
          <div className="hero-cta-group" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}>
            {isGuest ? (
              <>
                <button onClick={() => onNavigate('register')} style={wBtn}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.24)'; e.currentTarget.style.transform = 'translateY(-2px)' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.14)'; e.currentTarget.style.transform = 'translateY(0)' }}>
                  Start Free Trial <IArrow/>
                </button>
                <button onClick={() => onNavigate('login')} style={gBtn}
                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.12)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.06)'}>
                  Sign In
                </button>
              </>
            ) : (
              <>
                <button onClick={() => onNavigate('boe')} style={wBtn}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.24)'; e.currentTarget.style.transform = 'translateY(-2px)' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.14)'; e.currentTarget.style.transform = 'translateY(0)' }}>
                  Generate BOE <IArrow/>
                </button>
                <button onClick={() => onNavigate('viewer')} style={gBtn}
                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.12)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.06)'}>
                  View SAD Form
                </button>
              </>
            )}
          </div>
          <div style={{ marginTop: 40, fontSize: 12, color: 'rgba(255,255,255,0.38)', letterSpacing: '0.02em' }}>
            No credit card required · ASYCUDA World compatible · SI 35/2024 compliant
          </div>
        </SectionReveal>
      </div>
    </section>
  )
}

/* ─── Dark Footer ────────────────────────────────────────────────── */
function DarkFooter({ onNavigate }) {
  const go = (id) => { onNavigate(id); window.scrollTo(0, 0) }
  const col = (label, id) => (
    <button key={id} onClick={() => go(id)} style={{ background: 'none', border: 'none', padding: '0 0 10px', fontSize: 13, color: 'rgba(255,255,255,0.38)', cursor: 'pointer', transition: 'color 0.15s', fontFamily: 'inherit', display: 'block', textAlign: 'left' }}
      onMouseEnter={e => e.currentTarget.style.color = 'rgba(255,255,255,0.72)'}
      onMouseLeave={e => e.currentTarget.style.color = 'rgba(255,255,255,0.38)'}>
      {label}
    </button>
  )
  const hdr = (t) => <div style={{ fontSize: 10, fontWeight: 700, color: 'rgba(255,255,255,0.2)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 16 }}>{t}</div>
  return (
    <footer style={{ background: '#06080F', borderTop: '1px solid rgba(255,255,255,0.06)', padding: 'clamp(48px,7vw,72px) 0 clamp(28px,4vw,40px)' }}>
      <div className="container" style={{ width: '100%', maxWidth: '1280px', margin: '0 auto', paddingLeft: 'clamp(20px,5vw,48px)', paddingRight: 'clamp(20px,5vw,48px)' }}>
        <div className="footer-top" style={{ display: 'flex', flexWrap: 'wrap', gap: '40px 60px' }}>
          {/* Brand */}
          <div style={{ maxWidth: 300, flexShrink: 0, minWidth: 0 }}>
            <button onClick={() => go('home')} style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: 0, marginBottom: 16 }}>
              
              {/* Updated Logo Wrapper with Image */}
              <div style={{ 
                width: 34, 
                height: 34, 
                borderRadius: 9, 
                background: '#ffffff',
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center', 
                boxShadow: '0 0 20px rgba(0,0,0,0.05)',
                overflow: 'hidden'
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

              <span style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF', letterSpacing: '0.02em' }}>Lunarae</span>
            </button>
            <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.35)', lineHeight: 1.75, maxWidth: 260 }}>
              Zimbabwe's AI-powered customs intelligence platform. Invoice to ASYCUDA XML in minutes.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginTop: 20 }}>
              {['SI 35/2024','SI 122/2017','ASYCUDA World'].map(b => (
                <span key={b} style={{ background: 'rgba(79,70,229,0.12)', border: '1px solid rgba(79,70,229,0.22)', borderRadius: 6, padding: '3px 9px', fontSize: 9.5, fontWeight: 700, color: '#818CF8', letterSpacing: '0.04em' }}>{b}</span>
              ))}
            </div>
          </div>

          {/* Links */}
          <div className="footer-links-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '40px 60px' }}>
            <div>
              {hdr('Product')}
              {col('BOE Generator','boe')}
              {col('SAD Viewer','viewer')}
              {col('Cost Simulator','simulator')}
              {col('Customs Intel','customs')}
            </div>
            <div>
              {hdr('Compliance')}
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.28)', lineHeight: 1.8, paddingBottom: 10 }}>SI 35/2024 CBCA</div>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.28)', lineHeight: 1.8, paddingBottom: 10 }}>SI 122/2017 Licences</div>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.28)', lineHeight: 1.8, paddingBottom: 10 }}>Zimbabwe Tariff Book</div>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.28)', lineHeight: 1.8, paddingBottom: 10 }}>ZIMRA ASYCUDA World</div>
            </div>
            <div>
              {hdr('Coverage')}
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.28)', lineHeight: 1.8, paddingBottom: 10 }}>549+ HS Codes</div>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.28)', lineHeight: 1.8, paddingBottom: 10 }}>27 Ports of Entry</div>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.28)', lineHeight: 1.8, paddingBottom: 10 }}>Road · Air · Rail · Sea</div>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.28)', lineHeight: 1.8, paddingBottom: 10 }}>All Zimbabwe Borders</div>
            </div>
          </div>
        </div>

        <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', marginTop: 40, paddingTop: 24, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.2)' }}>© 2026 Lunarae — Zimbabwe Customs Intelligence Platform</div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.18)', lineHeight: 1.6, textAlign: 'right' }}>
            For use by licensed clearing agents · Not affiliated with or endorsed by ZIMRA
          </div>
        </div>
      </div>
    </footer>
  )
}

/* ─── Page Root ──────────────────────────────────────────────────── */
export default function Landing({ onNavigate, page, isGuest = false }) {
  return (
    <div style={{ background: '#F7F8FA', minHeight: '100vh' }}>
      <Nav page={page} onNavigate={onNavigate} />
      <Hero           onNavigate={onNavigate} isGuest={isGuest} />
      <TrustStrip />
      <FeatureSplit   onNavigate={onNavigate} />
      <WorkflowSection />
      <FeatureGrid />
      <StatsSection />
      <CompliancePanel />
      <CoverageSection />
      <SocialProof />
      <PricingSection onNavigate={onNavigate} isGuest={isGuest} />
      <CTASection     onNavigate={onNavigate} isGuest={isGuest} />
      <DarkFooter     onNavigate={onNavigate} />
    </div>
  )
}