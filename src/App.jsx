import { useState, lazy, Suspense } from 'react'
import { AuthProvider, useAuth } from './context/AuthContext.jsx'
import Landing          from './pages/Landing.jsx'
import ZimraBOEViewer   from './pages/ZimraBOEViewer.jsx'
import Dashboard        from './pages/Dashboard.jsx'
const LunaraeBOE       = lazy(() => import('./pages/LunaraeBOE.jsx'))
const SuperAdmin        = lazy(() => import('./pages/SuperAdmin.jsx'))
const InvoiceAnalytics  = lazy(() => import('./pages/InvoiceAnalytics.jsx'))
import Profile          from './pages/Profile.jsx'
import CompanyDashboard from './pages/CompanyDashboard.jsx'
import UserManagement   from './pages/UserManagement.jsx'
import BoeHistory         from './pages/BoeHistory.jsx'
import CustomsIntelligence  from './pages/CustomsIntelligence.jsx'
import ImportCostSimulator  from './pages/ImportCostSimulator.jsx'
import Checkout           from './pages/Checkout.jsx'
import PaymentHistory     from './pages/PaymentHistory.jsx'
import PaymentSuccess     from './pages/PaymentSuccess.jsx'
import PaymentFailed      from './pages/PaymentFailed.jsx'
import PaymentPending     from './pages/PaymentPending.jsx'
import ActivityCenter    from './pages/ActivityCenter.jsx'
import SubscriptionGate    from './components/SubscriptionGate.jsx'
import OnboardingWizard   from './components/OnboardingWizard.jsx'
import Login            from './pages/Login.jsx'
import Register         from './pages/Register.jsx'
import ForgotPassword   from './pages/ForgotPassword.jsx'
import AcceptInvite     from './pages/AcceptInvite.jsx'
import AppShell         from './layouts/AppShell.jsx'

function LazySpinner() {
  return (
    <div style={{ minHeight: '100vh', background: '#F7F8FA', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter', sans-serif" }}>
      <div style={{ textAlign: 'center' }}>
        
        {/* Updated Logo Badge (48x48) */}
        <div style={{ 
          width: 48, 
          height: 48, 
          borderRadius: 14, 
          background: '#ffffff', // Swapped purple gradient to white to frame your logo asset perfectly
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center', 
          margin: '0 auto 16px', 
          boxShadow: '0 8px 32px rgba(0,0,0,0.05)', // Softened shadow to blend seamlessly with the light theme background
          overflow: 'hidden' // Masks the square logo asset edges cleanly within the 14px rounded corners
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

        <div style={{ fontSize: 13, color: '#94A3B8' }}>Loading Lunarae AI…</div>
      </div>
    </div>
  )
}

/* ── Check URL for invite code on load ──────────────────── */
function getInviteCode() {
  const params = new URLSearchParams(window.location.search)
  return params.get('invite') || null
}

/* ── Detect payment status landing page from URL path ───── */
function getPaymentStatusPage() {
  const p = window.location.pathname
  if (p.includes('/payment/success')) return 'payment-success'
  if (p.includes('/payment/failed'))  return 'payment-failed'
  if (p.includes('/payment/pending')) return 'payment-pending'
  return null
}

/* ── Inner app — rendered inside AuthProvider ───────────── */
function AppInner() {
  const { user, loading } = useAuth()
  const [page,         setPage]         = useState(() => getPaymentStatusPage() || 'home')
  const [checkoutPlan, setCheckoutPlan] = useState(null)
  const [authPage,     setAuthPage]     = useState(null) // null = show landing, 'login'|'register'|'forgot'

  const inviteCode = getInviteCode()

  const navigate = (dest, param = null) => {
    const resolved = dest === 'zimra' ? 'viewer' : dest
    if (resolved === 'checkout') setCheckoutPlan(param)
    setPage(resolved)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  /* ── Initial token verification ── */
  if (loading) return (
    <div style={{
      minHeight: '100vh', background: '#F7F8FA',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Inter', sans-serif",
    }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{
          width: 48, height: 48, borderRadius: 14,
          background: '#ffffff', // Changed from purple gradient to white to match your logo asset
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 16px',
          boxShadow: '0 8px 32px rgba(0,0,0,0.05)', // Softened shadow to fit a clean white badge background
          overflow: 'hidden', // Masks the square logo asset edges within the 14px rounded corners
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
        <div style={{ fontSize: 13, color: '#94A3B8' }}>Verifying session…</div>
      </div>
    </div>
  )

  /* ── Invite link — always shown, even when logged out ── */
  if (inviteCode && !user) {
    return <AcceptInvite inviteCode={inviteCode} />
  }

  /* ── Guest: marketing landing → login / register ── */
  if (!user) {
    if (authPage === 'register') return <Register onNavigate={setAuthPage} />
    if (authPage === 'forgot')   return <ForgotPassword onNavigate={setAuthPage} />
    if (authPage === 'login')    return <Login onNavigate={setAuthPage} />
    // Default: show marketing landing page with guest CTAs
    const guestNavigate = (dest) => {
      if (dest === 'register') setAuthPage('register')
      else setAuthPage('login')
    }
    return <Landing page="home" onNavigate={guestNavigate} isGuest />
  }

  /* ── Authenticated: show app ── */
  /* BOE and Viewer have their own full-screen nav shells — no AppShell wrapper */
  if (page === 'boe') return (
    <SubscriptionGate onNavigate={navigate}>
      <Suspense fallback={<LazySpinner />}>
        <LunaraeBOE onNavigate={navigate} />
      </Suspense>
    </SubscriptionGate>
  )

  if (page === 'viewer') return <ZimraBOEViewer />

  if (page === 'profile') return (
    <AppShell onNavigate={navigate} page={page}>
      <Profile onNavigate={navigate} />
    </AppShell>
  )

  if (page === 'company') return (
    <AppShell onNavigate={navigate} page={page}>
      <CompanyDashboard onNavigate={navigate} />
    </AppShell>
  )

  if (page === 'users') return (
    <AppShell onNavigate={navigate} page={page}>
      <UserManagement onNavigate={navigate} />
    </AppShell>
  )

  if (page === 'history') return (
    <AppShell onNavigate={navigate} page={page}>
      <BoeHistory onNavigate={navigate} />
    </AppShell>
  )

  if (page === 'admin') return (
    <Suspense fallback={<LazySpinner />}>
      <SuperAdmin onNavigate={navigate} />
    </Suspense>
  )

  if (page === 'analytics') return (
    <AppShell onNavigate={navigate} page={page}>
      <Suspense fallback={<LazySpinner />}>
        <InvoiceAnalytics onNavigate={navigate} />
      </Suspense>
    </AppShell>
  )
  if (page === 'customs')  return (
    <AppShell onNavigate={navigate} page={page}>
      <CustomsIntelligence onNavigate={navigate} />
    </AppShell>
  )
  if (page === 'simulator') return (
    <AppShell onNavigate={navigate} page={page}>
      <ImportCostSimulator onNavigate={navigate} />
    </AppShell>
  )

  if (page === 'checkout') return (
    <AppShell onNavigate={navigate} page={page}>
      <Checkout plan={checkoutPlan} onNavigate={navigate} />
    </AppShell>
  )

  if (page === 'payments') return (
    <AppShell onNavigate={navigate} page={page}>
      <PaymentHistory onNavigate={navigate} />
    </AppShell>
  )

  if (page === 'activity') return (
    <AppShell onNavigate={navigate} page={page}>
      <ActivityCenter onNavigate={navigate} />
    </AppShell>
  )

  /* ── Payment status pages (no shell — full-screen standalone) ── */
  if (page === 'payment-success') return <PaymentSuccess onNavigate={navigate} />
  if (page === 'payment-failed')  return <PaymentFailed  onNavigate={navigate} />
  if (page === 'payment-pending') return <PaymentPending onNavigate={navigate} />

  /* ── Default: home dashboard ── */
  return (
    <AppShell onNavigate={navigate} page="home">
      <Dashboard onNavigate={navigate} />
    </AppShell>
  )
}

/* ── Root: wrap with AuthProvider ───────────────────────── */
export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  )
}
