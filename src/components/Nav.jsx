import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext.jsx'

const BASE_LINKS = [
  { id: 'home',    label: 'Home' },
  { id: 'boe',     label: 'Generator BOE' },
  { id: 'viewer',  label: 'Frame Entry' },
  { id: 'history', label: 'History' },
  { id: 'customs',    label: 'Customs Intel' },
  { id: 'simulator',  label: 'Cost Simulator' },
]

export default function Nav({ page, onNavigate }) {
  const { user, logout } = useAuth()

  const isOwner  = user?.role === 'company_owner' || user?.role === 'super_admin'
  const isAdmin  = user?.role === 'super_admin'
  const LINKS    = [
    ...BASE_LINKS,
    ...(isOwner ? [{ id: 'company', label: 'Company' }] : []),
    ...(isAdmin  ? [{ id: 'admin',   label: 'Admin' }]   : []),
  ]
  const [scrolled,  setScrolled]  = useState(false)
  const [menuOpen,  setMenuOpen]  = useState(false)

  useEffect(() => {
    const handler = () => setScrolled(window.scrollY > 24)
    window.addEventListener('scroll', handler, { passive: true })
    return () => window.removeEventListener('scroll', handler)
  }, [])

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [menuOpen])

  const go = (id) => { onNavigate(id); setMenuOpen(false) }

  /* On the landing page hero the bg is dark video — keep nav transparent.
     On all other pages, or once the user scrolls, switch to solid light surface. */
  const isHome  = page === 'home'
  const isLight = !isHome || scrolled

  /* ── Styles ── */
  const navStyle = {
    position: 'fixed', top: 0, left: 0, right: 0, zIndex: 1000,
    height: 64,
    background: isLight
      ? 'rgba(255,255,255,0.96)'
      : 'transparent',
    backdropFilter: isLight ? 'blur(20px) saturate(1.8)' : 'none',
    WebkitBackdropFilter: isLight ? 'blur(20px) saturate(1.8)' : 'none',
    borderBottom: isLight
      ? '1px solid #E8EAED'
      : '1px solid transparent',
    display: 'flex', alignItems: 'center',
    padding: '0 clamp(16px,4vw,40px)',
    transition: 'background 0.35s ease, backdrop-filter 0.35s ease, border-color 0.35s ease',
  }

  const logoMarkStyle = {
    width: 34, height: 34, borderRadius: 9,
    background: 'linear-gradient(135deg, #4F46E5, #7C3AED)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 17, fontWeight: 800, color: '#FFFFFF',
    boxShadow: '0 0 20px rgba(79,70,229,0.22)',
    flexShrink: 0,
    userSelect: 'none',
  }

  const linkStyle = (id) => ({
    background: 'none', border: 'none', padding: '8px 15px',
    fontSize: 14, fontWeight: page === id ? 600 : 500,
    color: page === id
      ? (isLight ? '#4F46E5' : '#FFFFFF')
      : (isLight ? '#64748B' : 'rgba(255,255,255,0.65)'),
    borderRadius: 8, cursor: 'pointer',
    transition: 'color 0.15s ease',
    letterSpacing: '0.01em',
  })

  const ctaStyle = {
    background: 'linear-gradient(135deg, #4F46E5, #7C3AED)',
    border: 'none', borderRadius: 9,
    padding: '9px 20px', fontSize: 13, fontWeight: 700,
    color: '#FFFFFF', cursor: 'pointer',
    boxShadow: '0 2px 16px rgba(79,70,229,0.25)',
    transition: 'all 0.18s ease',
    letterSpacing: '-0.01em',
    flexShrink: 0,
  }

  const linkHoverColor = isLight ? '#0F172A' : '#FFFFFF'
  const linkLeaveColor = (id) => page === id
    ? (isLight ? '#4F46E5' : '#FFFFFF')
    : (isLight ? '#64748B' : 'rgba(255,255,255,0.65)')

  return (
    <>
      {/* ── Desktop nav ── */}
      <nav className="nav-bar" style={navStyle}>
        {/* Logo */}
        <button
          onClick={() => go('home')}
          style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: 0, flexShrink: 0 }}
        >
          {/* Updated Logo Wrapper with Image */}
          <div style={{ ...logoMarkStyle, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#ffffff' }}>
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
          
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: isLight ? '#4F46E5' : '#FFFFFF', letterSpacing: '0.03em', lineHeight: 1.1 }}>
              Lunarae
            </div>
            <div style={{ fontSize: 9, color: isLight ? '#94A3B8' : 'rgba(255,255,255,0.45)', letterSpacing: '0.14em', textTransform: 'uppercase', lineHeight: 1.2 }}>
              Customs Intel
            </div>
          </div>
        </button>

        {/* Centre links — desktop only */}
        <div className="nav-desktop" style={{ flex: 1, justifyContent: 'center', gap: 2, display: 'flex', alignItems: 'center' }}>
          {LINKS.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => go(id)}
              style={linkStyle(id)}
              onMouseEnter={e => { if (page !== id) e.currentTarget.style.color = linkHoverColor }}
              onMouseLeave={e => { if (page !== id) e.currentTarget.style.color = linkLeaveColor(id) }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Right — user pill / guest CTAs + hamburger */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          {user ? (
            <>
              <button
                className="nav-desktop"
                onClick={() => go('profile')}
                style={{
                  background: isLight ? 'rgba(79,70,229,0.06)' : 'rgba(255,255,255,0.08)',
                  border: isLight ? '1px solid rgba(79,70,229,0.15)' : '1px solid rgba(255,255,255,0.2)',
                  borderRadius: 20, padding: '6px 14px',
                  display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer',
                  transition: 'border-color 0.15s',
                }}
                onMouseEnter={e => e.currentTarget.style.borderColor = isLight ? 'rgba(79,70,229,0.35)' : 'rgba(255,255,255,0.4)'}
                onMouseLeave={e => e.currentTarget.style.borderColor = isLight ? 'rgba(79,70,229,0.15)' : 'rgba(255,255,255,0.2)'}
              >
                <div style={{
                  width: 24, height: 24, borderRadius: '50%',
                  background: 'rgba(79,70,229,0.1)',
                  border: '1px solid rgba(79,70,229,0.2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 11, fontWeight: 700, color: '#4F46E5',
                }}>
                  {(user.full_name || 'U')[0].toUpperCase()}
                </div>
                <span style={{ fontSize: 13, color: isLight ? '#4F46E5' : '#FFFFFF', fontWeight: 600 }}>
                  {user.full_name?.split(' ')[0]}
                </span>
              </button>
              <button
                className="nav-desktop"
                onClick={() => go('boe')}
                style={ctaStyle}
                onMouseEnter={e => { e.currentTarget.style.filter = 'brightness(1.08)'; e.currentTarget.style.transform = 'translateY(-1px)' }}
                onMouseLeave={e => { e.currentTarget.style.filter = 'brightness(1)';   e.currentTarget.style.transform = 'translateY(0)' }}
              >
                Generate BOE
              </button>
            </>
          ) : (
            <>
              <button
                className="nav-desktop"
                onClick={() => go('login')}
                style={{
                  background: 'none',
                  border: isLight ? '1px solid rgba(79,70,229,0.25)' : '1px solid rgba(255,255,255,0.25)',
                  borderRadius: 9, padding: '9px 18px', fontSize: 13, fontWeight: 600,
                  color: isLight ? '#4F46E5' : '#FFFFFF',
                  cursor: 'pointer', transition: 'all 0.18s ease',
                  whiteSpace: 'nowrap',
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.background = isLight ? 'rgba(79,70,229,0.06)' : 'rgba(255,255,255,0.08)'
                  e.currentTarget.style.borderColor = isLight ? 'rgba(79,70,229,0.45)' : 'rgba(255,255,255,0.5)'
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.background = 'none'
                  e.currentTarget.style.borderColor = isLight ? 'rgba(79,70,229,0.25)' : 'rgba(255,255,255,0.25)'
                }}
              >
                Sign In
              </button>
              <button
                className="nav-desktop"
                onClick={() => go('register')}
                style={ctaStyle}
                onMouseEnter={e => { e.currentTarget.style.filter = 'brightness(1.08)'; e.currentTarget.style.transform = 'translateY(-1px)' }}
                onMouseLeave={e => { e.currentTarget.style.filter = 'brightness(1)';   e.currentTarget.style.transform = 'translateY(0)' }}
              >
                Start Free Trial
              </button>
            </>
          )}

          {/* Hamburger */}
          <button
            className="nav-hamburger"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            style={{
              background: 'none', border: 'none',
              color: isLight ? '#64748B' : 'rgba(255,255,255,0.8)',
              fontSize: 24, padding: '4px 6px',
              display: 'none',
              cursor: 'pointer',
            }}
          >
            ☰
          </button>
        </div>
      </nav>

      {/* ── Mobile full-screen menu ── */}
      {menuOpen && (
        <div 
          className="mobile-menu" 
          role="dialog" 
          aria-modal="true" 
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: '#FFFFFF',
            zIndex: 2000,
            padding: 'clamp(24px,5vh,48px) clamp(20px,5vw,40px)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'auto',
            animation: 'slideIn 0.3s ease-out',
          }}
        >
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              
              {/* Updated Logo Wrapper with Image */}
              <div style={{ ...logoMarkStyle, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#ffffff' }}>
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

              <span style={{ fontSize: 16, fontWeight: 700, color: '#4F46E5' }}>Lunarae</span>
            </div>
            <button
              onClick={() => setMenuOpen(false)}
              aria-label="Close menu"
              style={{ background: 'none', border: 'none', color: '#94A3B8', fontSize: 28, lineHeight: 1, padding: 4, cursor: 'pointer' }}
            >
              ✕
            </button>
          </div>

          {/* Nav links */}
          <div style={{ flex: 1 }}>
            {LINKS.map(({ id, label }) => (
              <button
                key={id}
                onClick={() => go(id)}
                style={{
                  display: 'block', width: '100%', background: 'none', border: 'none',
                  textAlign: 'left', padding: '20px 0',
                  fontSize: 'clamp(24px,5vw,32px)', fontWeight: 700, letterSpacing: '-0.02em',
                  color: page === id ? '#4F46E5' : '#0F172A',
                  borderBottom: '1px solid #E8EAED',
                  cursor: 'pointer',
                  transition: 'color 0.15s',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Mobile CTA */}
          {user ? (
            <>
              <button
                onClick={() => go('boe')}
                style={{
                  marginTop: 36, width: '100%',
                  background: 'linear-gradient(135deg, #4F46E5, #7C3AED)',
                  border: 'none', borderRadius: 12,
                  padding: '18px', fontSize: 17, fontWeight: 700,
                  color: '#FFFFFF', cursor: 'pointer', letterSpacing: '-0.01em',
                }}
              >
                Generate BOE →
              </button>
              <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                <button onClick={() => go('profile')}
                  style={{ flex: 1, background: 'rgba(79,70,229,0.06)', border: '1px solid rgba(79,70,229,0.15)', borderRadius: 12, padding: '14px', fontSize: 14, fontWeight: 600, color: '#4F46E5', cursor: 'pointer' }}>
                  {user.full_name?.split(' ')[0]}
                </button>
                <button onClick={() => { logout(); setMenuOpen(false) }}
                  style={{ flex: 1, background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 12, padding: '14px', fontSize: 14, fontWeight: 600, color: '#EF4444', cursor: 'pointer' }}>
                  Sign Out
                </button>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 36 }}>
              <button onClick={() => go('register')}
                style={{ width: '100%', background: 'linear-gradient(135deg, #4F46E5, #7C3AED)', border: 'none', borderRadius: 12, padding: '18px', fontSize: 17, fontWeight: 700, color: '#FFFFFF', cursor: 'pointer' }}>
                Start Free Trial →
              </button>
              <button onClick={() => go('login')}
                style={{ width: '100%', background: 'none', border: '1px solid rgba(79,70,229,0.25)', borderRadius: 12, padding: '16px', fontSize: 16, fontWeight: 600, color: '#4F46E5', cursor: 'pointer' }}>
                Sign In
              </button>
            </div>
          )}

          {/* Disclaimer */}
          <div style={{ marginTop: 20, fontSize: 11, color: '#94A3B8', textAlign: 'center', lineHeight: 1.6 }}>
            Zimbabwe Customs Intelligence Platform<br />
            SI 35/2024 · SI 122/2017 · Lunarae World
          </div>
        </div>
      )}

      {/* ── Mobile styles ── */}
      <style>{`
        @media (max-width: 1024px) {
          .nav-desktop {
            display: none !important;
          }
          .nav-hamburger {
            display: block !important;
          }
        }
        @media (min-width: 1025px) {
          .nav-hamburger {
            display: none !important;
          }
        }
        @keyframes slideIn {
          from {
            transform: translateX(100%);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }
        .mobile-menu {
          animation: slideIn 0.3s ease-out;
        }
      `}</style>
    </>
  )
}