import { useState, useEffect, useCallback } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import OnboardingWizard from '../components/OnboardingWizard.jsx'
import {
  LayoutDashboard, FilePlus, FileSearch, Clock,
  Globe, Calculator, Building2, CreditCard,
  ShieldCheck, Users, LogOut, Plus, Bell, Menu, X,
  ChevronLeft, ChevronRight, Activity, Layers,
  Sparkles, ClipboardCheck, BarChart2, FileBarChart,
  Settings, Search, ChevronDown, FileSpreadsheet, MessageCircle, Truck, Briefcase, Route, Container, Receipt, CalendarClock,
} from 'lucide-react'

/* ── Page titles ────────────────────────────────────────── */
const PAGE_TITLES = {
  home:      'Dashboard',
  boe:       'Bills of Entry',
  viewer:    'SAD Viewer',
  profile:   'My Profile',
  company:   'Company',
  users:     'Team',
  history:   'BOE History',
  checkout:  'Upgrade Plan',
  payments:  'Billing',
  customs:   'Customs Intelligence',
  simulator: 'Cost Simulator',
  activity:  'Activity',
  analytics: 'Analytics',
  worksheet: 'Worksheets',
  duties:    'Duty Tracker',
  communications: 'Communications',
  shipments: 'Shipments',
  clients:   'Clients',
  trips:     'Trips',
  invoices:  'Invoices',
  fleet:     'Fleet',
  admin:     'Administration',
}

const ROLE_LABELS = {
  super_admin:    'Super Admin',
  company_owner:  'Company Owner',
  clearing_agent: 'Clearing Agent',
  clerk:          'Clerk',
}

/* ── Nav structure ──────────────────────────────────────── */
const WORKSPACE_NAV = [
  { id: 'home',      label: 'Dashboard',   Icon: LayoutDashboard },
  { id: 'boe',       label: 'Bills of Entry', Icon: FilePlus     },
  { id: 'viewer',    label: 'SAD Viewer',  Icon: FileSearch      },
  { id: 'history',   label: 'History',     Icon: Clock           },
  { id: 'worksheet', label: 'Worksheets',  Icon: FileSpreadsheet },
  { id: 'duties',    label: 'Duty Tracker', Icon: CalendarClock  },
  { id: 'shipments', label: 'Shipments',   Icon: Truck           },
  { id: 'clients',   label: 'Clients',     Icon: Briefcase       },
  { id: 'invoices',  label: 'Invoices',    Icon: Receipt         },
  { id: 'communications', label: 'Communications', Icon: MessageCircle },
]
const TRANSPORT_NAV = [
  { id: 'trips',     label: 'Trips',       Icon: Route           },
  { id: 'fleet',     label: 'Fleet',       Icon: Container       },
]
const INTELLIGENCE_NAV = [
  { id: 'analytics', label: 'Invoice Intelligence', Icon: Layers       },
  { id: 'customs',   label: 'Customs Intelligence', Icon: Globe        },
  { id: 'simulator', label: 'Cost Simulator',       Icon: Calculator   },
]
const MGMT_NAV = [
  { id: 'activity',  label: 'Activity',   Icon: Activity    },
  { id: 'company',   label: 'Company',    Icon: Building2   },
  { id: 'users',     label: 'Team',       Icon: Users       },
  { id: 'payments',  label: 'Billing',    Icon: CreditCard  },
]
const ADMIN_NAV = [
  { id: 'admin',     label: 'Admin Center', Icon: ShieldCheck },
]

/* ── Colors ─────────────────────────────────────────────── */
const C = {
  bg:          '#F7F8FA',
  surface:     '#FFFFFF',
  border:      '#E8EAED',
  text:        '#0F172A',
  sub:         '#64748B',
  muted:       '#94A3B8',
  accent:      '#4F46E5',
  accentEnd:   '#7C3AED',
  accentBg:    'rgba(79,70,229,0.07)',
  hover:       '#F7F8FA',
  activeBg:    'rgba(79,70,229,0.07)',
  activeText:  '#4F46E5',
}

const W_EXP = 260
const W_COL = 72

/* Map URL pathname to nav id so the sidebar highlights correctly */
const PATH_TO_PAGE = {
  '/dashboard': 'home',
  '/boe':       'boe',
  '/viewer':    'viewer',
  '/history':   'history',
  '/analytics': 'analytics',
  '/customs':   'customs',
  '/simulator': 'simulator',
  '/activity':   'activity',
  '/worksheet':  'worksheet',
  '/duties':     'duties',
  '/communications': 'communications',
  '/shipments': 'shipments',
  '/clients':   'clients',
  '/trips':     'trips',
  '/invoices':  'invoices',
  '/fleet':     'fleet',
  '/company':    'company',
  '/users':     'users',
  '/payments':  'payments',
  '/admin':     'admin',
  '/profile':   'profile',
  '/checkout':  'checkout',
}

export default function AppShell({ children, onNavigate, page: pageProp }) {
  const { user, logout } = useAuth()
  const location = useLocation()
  /* Derive active page from URL; fall back to prop for pages not in map */
  const page = PATH_TO_PAGE[location.pathname] || pageProp || 'home'

  const [isMobile,   setIsMobile]   = useState(() => window.innerWidth < 1024)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [expanded,   setExpanded]   = useState(() => {
    const s = localStorage.getItem('ln_sidebar')
    return s ? s === 'true' : window.innerWidth >= 1280
  })

  useEffect(() => {
    const onResize = () => {
      const mobile = window.innerWidth < 1024
      setIsMobile(mobile)
      if (!mobile && mobileOpen) setMobileOpen(false)
    }
    window.addEventListener('resize', onResize, { passive: true })
    return () => window.removeEventListener('resize', onResize)
  }, [mobileOpen])

  useEffect(() => {
    if (isMobile) setMobileOpen(false)
  }, [page, isMobile])

  useEffect(() => {
    document.body.style.overflow = (isMobile && mobileOpen) ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [isMobile, mobileOpen])

  const toggleExpanded = () => {
    const next = !expanded
    setExpanded(next)
    localStorage.setItem('ln_sidebar', String(next))
  }

  const isOwner = user?.role === 'company_owner' || user?.role === 'super_admin'
  const isTransporterOnly = user?.company_type === 'transporter'
  const isAdmin = user?.role === 'super_admin'

  const go = useCallback((id) => {
    onNavigate(id)
    if (isMobile) setMobileOpen(false)
  }, [onNavigate, isMobile])

  const handleLogout = () => { logout(); setMobileOpen(false) }

  const initials   = (user?.full_name || 'U')[0].toUpperCase()
  const firstName  = user?.full_name?.split(' ')[0] || user?.email?.split('@')[0] || 'User'
  const role       = ROLE_LABELS[user?.role] || user?.role || ''

  const sidebarW   = isMobile ? W_EXP : (expanded ? W_EXP : W_COL)
  const showLabel  = expanded || isMobile

  /* ── Nav section renderer ─────────────────────────────── */
  const NavSection = ({ label, items }) => (
    <div>
      {showLabel && (
        <div style={{
          fontSize: 10, fontWeight: 700, color: C.muted,
          letterSpacing: '0.09em', textTransform: 'uppercase',
          padding: '14px 14px 5px',
        }}>{label}</div>
      )}
      {items.map(({ id, label: lbl, Icon }) => {
        const isActive = page === id
        return (
          <button
            key={id}
            onClick={() => go(id)}
            data-tour={`nav-${id}`}
            title={!showLabel ? lbl : undefined}
            style={{
              display: 'flex', alignItems: 'center',
              gap: showLabel ? 10 : 0,
              justifyContent: showLabel ? 'flex-start' : 'center',
              width: '100%', padding: showLabel ? '8px 10px' : '10px 0',
              borderRadius: 10, border: 'none', cursor: 'pointer',
              background: isActive ? C.activeBg : 'transparent',
              color: isActive ? C.accent : C.sub,
              fontWeight: isActive ? 600 : 500,
              fontSize: 13.5, fontFamily: 'inherit',
              transition: 'all 0.14s ease', minHeight: 38,
              position: 'relative',
            }}
            onMouseEnter={e => { if (!isActive) { e.currentTarget.style.background = C.hover; e.currentTarget.style.color = C.text } }}
            onMouseLeave={e => { if (!isActive) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = C.sub } }}
          >
            {/* Active indicator */}
            {isActive && (
              <div style={{
                position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)',
                width: 3, height: 20, borderRadius: '0 3px 3px 0',
                background: 'linear-gradient(180deg,#4F46E5,#7C3AED)',
              }} />
            )}
            <Icon size={16} style={{ flexShrink: 0 }} />
            {showLabel && (
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {lbl}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: C.bg, fontFamily: "'Inter',-apple-system,sans-serif" }}>

      {/* Mobile overlay */}
      {isMobile && mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.35)',
            backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)', zIndex: 40,
          }}
        />
      )}

      {/* ── Sidebar ──────────────────────────────────────── */}
      <aside style={{
        position: 'fixed', top: 0, left: 0, bottom: 0,
        width: sidebarW,
        background: C.surface,
        borderRight: `1px solid ${C.border}`,
        display: 'flex', flexDirection: 'column',
        transition: 'width 0.25s cubic-bezier(0.4,0,0.2,1), transform 0.25s cubic-bezier(0.4,0,0.2,1)',
        transform: isMobile ? (mobileOpen ? 'translateX(0)' : `translateX(-${W_EXP}px)`) : 'translateX(0)',
        zIndex: 50, flexShrink: 0, overflow: 'hidden',
      }}>

        {/* Logo */}
        <div
          onClick={() => go('home')}
          style={{
            height: 60, padding: '0 14px',
            display: 'flex', alignItems: 'center', gap: 10,
            borderBottom: `1px solid ${C.border}`,
            cursor: 'pointer', flexShrink: 0, userSelect: 'none',
          }}
        >
          
          {/* Mark */}
          <div style={{
            width: 34, height: 34, borderRadius: 10, flexShrink: 0,
            background: 'linear-gradient(135deg,#4F46E5,#7C3AED)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 4px 14px rgba(79,70,229,0.3)',
            overflow: 'hidden', // Added to ensure the image doesn't bleed outside the rounded corners
          }}>
            {/* 1. Remove the old <span> containing 'L' */}
            {/* <span style={{ fontSize: 16, fontWeight: 800, color: '#fff', letterSpacing: '-0.03em' }}>L</span> */}

            {/* 2. Add your new <img> element here */}
            <img 
              src="/media/lunaraeai_logo.png" 
              alt="Custom Logo" 
              style={{ 
                width: '100%', 
                height: '100%', 
                objectFit: 'cover' // Adjust this (contain, fill) if the aspect ratio isn't perfect
              }} 
            />
          </div> 
          {showLabel && (
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.text, letterSpacing: '-0.02em', lineHeight: 1.2 }}>Lunarae AI</div>
              <div style={{ fontSize: 10, color: C.muted, marginTop: 1, letterSpacing: '0.03em' }}>Customs Intelligence</div>
            </div>
          )}
          {isMobile && (
            <button
              onClick={e => { e.stopPropagation(); setMobileOpen(false) }}
              style={{ marginLeft: 'auto', background: 'none', border: 'none', color: C.muted, padding: 4, borderRadius: 6, display: 'flex' }}
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Nav */}
        <nav style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '8px 8px' }}>
          {/* Transporter-only organisations see transport tools, not the customs workspace */}
          {!isTransporterOnly && <NavSection label="Workspace"     items={WORKSPACE_NAV} />}
          <div style={{ height: 4 }} />
          <NavSection label="Transport"     items={TRANSPORT_NAV} />
          {!isTransporterOnly && <>
            <div style={{ height: 4 }} />
            <NavSection label="Intelligence"  items={INTELLIGENCE_NAV} />
          </>}
          {isOwner && (
            <>
              <div style={{ height: 4 }} />
              <NavSection label="Management" items={MGMT_NAV} />
            </>
          )}
          {isAdmin && (
            <>
              <div style={{ height: 4 }} />
              <NavSection label="System" items={ADMIN_NAV} />
            </>
          )}
        </nav>

        {/* Collapse toggle — desktop */}
        {!isMobile && (
          <div style={{ padding: '8px 8px 4px', borderTop: `1px solid ${C.border}` }}>
            <button
              onClick={toggleExpanded}
              title={expanded ? 'Collapse' : 'Expand'}
              style={{
                width: '100%', padding: showLabel ? '7px 10px' : '7px 0',
                justifyContent: showLabel ? 'flex-start' : 'center',
                display: 'flex', alignItems: 'center', gap: 8,
                background: 'none', border: `1px solid ${C.border}`,
                borderRadius: 8, color: C.muted, fontSize: 12,
                cursor: 'pointer', fontFamily: 'inherit',
                transition: 'all 0.15s',
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = C.accent; e.currentTarget.style.color = C.accent }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.color = C.muted }}
            >
              {expanded
                ? <><ChevronLeft size={14} />{showLabel && <span>Collapse</span>}</>
                : <ChevronRight size={14} />}
            </button>
          </div>
        )}

        {/* User card */}
        <div style={{ padding: '10px 8px', borderTop: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            onClick={() => go('profile')}
            style={{
              flex: 1, display: 'flex', alignItems: 'center',
              gap: showLabel ? 9 : 0,
              justifyContent: showLabel ? 'flex-start' : 'center',
              padding: '7px 8px', borderRadius: 10,
              border: 'none', background: C.hover,
              cursor: 'pointer', overflow: 'hidden', minWidth: 0,
              fontFamily: 'inherit', transition: 'background 0.15s',
            }}
            onMouseEnter={e => e.currentTarget.style.background = '#EDE9FE'}
            onMouseLeave={e => e.currentTarget.style.background = C.hover}
          >
            {/* Avatar */}
            <div style={{
              width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
              background: 'linear-gradient(135deg,#4F46E5,#7C3AED)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 12, fontWeight: 700, color: '#fff',
            }}>{initials}</div>
            {showLabel && (
              <div style={{ minWidth: 0, textAlign: 'left' }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{firstName}</div>
                <div style={{ fontSize: 10.5, color: C.muted, whiteSpace: 'nowrap' }}>{role}</div>
              </div>
            )}
          </button>
          {showLabel && (
            <button
              onClick={handleLogout}
              title="Sign out"
              style={{
                width: 32, height: 32, borderRadius: 8, flexShrink: 0,
                border: `1px solid ${C.border}`, background: 'none',
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: C.muted, transition: 'all 0.15s',
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = '#EF4444'; e.currentTarget.style.color = '#EF4444'; e.currentTarget.style.background = 'rgba(239,68,68,0.06)' }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.color = C.muted; e.currentTarget.style.background = 'none' }}
            >
              <LogOut size={14} />
            </button>
          )}
        </div>
      </aside>

      {/* ── Main column ──────────────────────────────────── */}
      <div style={{ marginLeft: isMobile ? 0 : sidebarW, flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, transition: 'margin-left 0.25s cubic-bezier(0.4,0,0.2,1)' }}>

        {/* Topbar */}
        <header style={{
          height: 60, flexShrink: 0,
          background: 'rgba(255,255,255,0.9)',
          backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)',
          borderBottom: `1px solid ${C.border}`,
          display: 'flex', alignItems: 'center', gap: 12, padding: '0 24px',
          position: 'sticky', top: 0, zIndex: 30,
        }}>
          {/* Mobile hamburger */}
          {isMobile && (
            <button
              onClick={() => setMobileOpen(s => !s)}
              data-tour="menu-button"
              style={{ background: 'none', border: 'none', color: C.sub, padding: 4, borderRadius: 8, display: 'flex', flexShrink: 0 }}
            >
              <Menu size={20} />
            </button>
          )}

          {/* Page title */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 15, fontWeight: 600, color: C.text, flexShrink: 0 }}>
              {PAGE_TITLES[page] || 'Lunarae AI'}
            </span>
          </div>

          <div style={{ flex: 1 }} />

          {/* New BOE */}
          <button
            onClick={() => go('boe')}
            data-tour="new-boe"
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              background: 'linear-gradient(135deg,#4F46E5,#7C3AED)',
              border: 'none', borderRadius: 10,
              padding: '8px 16px', fontSize: 13, fontWeight: 600, color: '#fff',
              cursor: 'pointer', flexShrink: 0, whiteSpace: 'nowrap',
              boxShadow: '0 2px 12px rgba(79,70,229,0.25)',
              transition: 'all 0.15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.opacity = '0.9'; e.currentTarget.style.transform = 'translateY(-1px)' }}
            onMouseLeave={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.transform = 'translateY(0)' }}
          >
            <Plus size={14} />
            <span>New BOE</span>
          </button>

          {/* Bell */}
          <button
            style={{
              background: 'none', border: `1px solid ${C.border}`,
              borderRadius: 10, width: 38, height: 38,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer', color: C.sub, flexShrink: 0, transition: 'all 0.15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = C.accent; e.currentTarget.style.color = C.accent }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.color = C.sub }}
            title="Notifications"
          >
            <Bell size={16} />
          </button>

          {/* User pill */}
          <button
            onClick={() => go('profile')}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: C.hover, border: `1px solid ${C.border}`,
              borderRadius: 10, padding: '5px 12px 5px 5px',
              cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit',
              transition: 'all 0.15s',
            }}
            onMouseEnter={e => e.currentTarget.style.borderColor = C.accent}
            onMouseLeave={e => e.currentTarget.style.borderColor = C.border}
          >
            <div style={{
              width: 28, height: 28, borderRadius: '50%',
              background: 'linear-gradient(135deg,#4F46E5,#7C3AED)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 11, fontWeight: 700, color: '#fff',
            }}>{initials}</div>
            <span style={{ fontSize: 13, fontWeight: 500, color: C.text }}>{firstName}</span>
            <ChevronDown size={12} style={{ color: C.muted }} />
          </button>
        </header>

        {/* Content */}
        <main style={{ flex: 1 }}>{children}</main>
      </div>

      <OnboardingWizard onNavigate={onNavigate} />
    </div>
  )
}
