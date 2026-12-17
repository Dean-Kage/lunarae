import { useState, useEffect, lazy, Suspense } from 'react'
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext.jsx'
import Landing          from './pages/Landing.jsx'
import ZimraBOEViewer   from './pages/ZimraBOEViewer.jsx'
import Dashboard        from './pages/Dashboard.jsx'
const LunaraeBOE       = lazy(() => import('./pages/LunaraeBOE.jsx'))
const BoeWorkspace     = lazy(() => import('./pages/BoeWorkspace.jsx'))   // preview of the new BOE workspace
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
import Worksheet         from './pages/Worksheet.jsx'
const Communications   = lazy(() => import('./pages/Communications.jsx'))
const Shipments        = lazy(() => import('./pages/Shipments.jsx'))
const Clients          = lazy(() => import('./pages/Clients.jsx'))
const DutyTracker      = lazy(() => import('./pages/DutyTracker.jsx'))
const Trips            = lazy(() => import('./pages/Trips.jsx'))
const Fleet            = lazy(() => import('./pages/Fleet.jsx'))
const DriverTrip       = lazy(() => import('./pages/DriverTrip.jsx'))
const Invoices         = lazy(() => import('./pages/Invoices.jsx'))
const InvoicePrint     = lazy(() => import('./pages/InvoicePrint.jsx'))
const TrackShipment    = lazy(() => import('./pages/TrackShipment.jsx'))
const Privacy          = lazy(() => import('./pages/Privacy.jsx'))
const Terms            = lazy(() => import('./pages/Terms.jsx'))
import TermsGate        from './components/TermsGate.jsx'
import AnnouncementBanner from './components/AnnouncementBanner.jsx'
import SubscriptionGate    from './components/SubscriptionGate.jsx'
import Login            from './pages/Login.jsx'
import Register         from './pages/Register.jsx'
import ForgotPassword   from './pages/ForgotPassword.jsx'
import AcceptInvite     from './pages/AcceptInvite.jsx'
import AppShell         from './layouts/AppShell.jsx'
import OnboardingFlow   from './pages/OnboardingFlow.jsx'
import { TourManager }  from './components/tour/GuidedTour.jsx'

/* ── Page name → URL path mapping (used by onNavigate callers) ── */
const PAGE_ROUTES = {
  home:            '/dashboard',
  dashboard:       '/dashboard',
  boe:             '/boe',
  boe_workspace:   '/boe/workspace',
  zimra:           '/viewer',
  viewer:          '/viewer',
  profile:         '/profile',
  company:         '/company',
  users:           '/users',
  history:         '/history',
  admin:           '/admin',
  analytics:       '/analytics',
  customs:         '/customs',
  simulator:       '/simulator',
  checkout:        '/checkout',
  payments:        '/payments',
  activity:        '/activity',
  worksheet:       '/worksheet',
  communications:  '/communications',
  shipments:       '/shipments',
  clients:         '/clients',
  duties:          '/duties',
  trips:           '/trips',
  invoices:        '/invoices',
  fleet:           '/fleet',
  'payment-success': '/payment/success',
  'payment-failed':  '/payment/failed',
  'payment-pending': '/payment/pending',
}

function LazySpinner() {
  return (
    <div style={{ minHeight: '100vh', background: '#F7F8FA', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter', sans-serif" }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{
          width: 48, height: 48, borderRadius: 14, background: '#ffffff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 16px', boxShadow: '0 8px 32px rgba(0,0,0,0.05)', overflow: 'hidden'
        }}>
          <img src="/media/lunaraeai_logo.png" alt="Lunarae AI" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <div style={{ fontSize: 13, color: '#94A3B8' }}>Loading Lunarae AI…</div>
      </div>
    </div>
  )
}

/* ── Protected route wrapper ────────────────────────────────── */
function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <LazySpinner />
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />
  return children
}

/* ── Admin-only route wrapper ───────────────────────────────── */
function AdminRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <LazySpinner />
  if (!user) return <Navigate to="/login" replace />
  if (user.role !== 'super_admin') return <Navigate to="/dashboard" replace />
  return children
}

/* ── Guest-only route (redirect if logged in) ───────────────── */
function GuestRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <LazySpinner />
  if (user) return <Navigate to="/dashboard" replace />
  return children
}

/* ── Inner app with router-aware navigation ─────────────────── */
function AppInner() {
  const { user, loading } = useAuth()
  const rnav = useNavigate()
  const location = useLocation()
  const [checkoutPlan, setCheckoutPlan] = useState(null)

  // ── Onboarding flow — show full-page flow for new users ──────────────────
  const ONBOARDING_KEY = 'lunarae_onboarding_v2_done'
  const [showOnboarding, setShowOnboarding] = useState(false)

  useEffect(() => {
    if (!user) return
    if (localStorage.getItem(ONBOARDING_KEY)) return
    // Show onboarding for new accounts (created within the last 7 days)
    const created = user.created_at ? new Date(user.created_at) : null
    const isNew   = created && (Date.now() - created.getTime()) < 7 * 24 * 60 * 60 * 1000
    if (isNew) setShowOnboarding(true)
  }, [user])

  /* navigate() keeps backward-compatible string-based API used by all pages */
  const navigate = (dest, param = null) => {
    if (dest === 'checkout' && param) setCheckoutPlan(param)
    const path = PAGE_ROUTES[dest] || '/dashboard'
    rnav(path)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  /* Invite code detection — check URL params */
  const inviteCode = new URLSearchParams(location.search).get('invite')

  if (loading) return (
    <div style={{
      minHeight: '100vh', background: '#F7F8FA',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Inter', sans-serif",
    }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{
          width: 48, height: 48, borderRadius: 14, background: '#ffffff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 16px', boxShadow: '0 8px 32px rgba(0,0,0,0.05)', overflow: 'hidden',
        }}>
          <img src="/media/lunaraeai_logo.png" alt="Lunarae AI" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <div style={{ fontSize: 13, color: '#94A3B8' }}>Verifying session…</div>
      </div>
    </div>
  )

  /* Invite link always shown, even when logged out */
  if (inviteCode && !user) {
    return <AcceptInvite inviteCode={inviteCode} />
  }

  return (
    <>
    <Routes>
      {/* ── Public / guest routes ──────────────────────────── */}
      <Route path="/" element={
        user ? <Navigate to="/dashboard" replace /> : <Landing page="home" onNavigate={(dest) => rnav(dest === 'register' ? '/register' : '/login')} isGuest />
      } />

      <Route path="/login" element={
        <GuestRoute><Login onNavigate={(dest) => rnav(dest === 'register' ? '/register' : dest === 'forgot' ? '/forgot-password' : '/login')} /></GuestRoute>
      } />

      <Route path="/register" element={
        <GuestRoute><Register onNavigate={(dest) => rnav(dest === 'login' ? '/login' : '/register')} /></GuestRoute>
      } />

      <Route path="/forgot-password" element={
        <GuestRoute><ForgotPassword onNavigate={(dest) => rnav(dest === 'login' ? '/login' : '/forgot-password')} /></GuestRoute>
      } />

      {/* ── Payment status pages (standalone, no shell) ────── */}
      <Route path="/payment/success" element={<PaymentSuccess onNavigate={navigate} />} />
      <Route path="/track/:token" element={<Suspense fallback={<LazySpinner />}><TrackShipment /></Suspense>} />
      {/* Public driver trip link (no login) */}
      <Route path="/drive/:token" element={<Suspense fallback={<LazySpinner />}><DriverTrip /></Suspense>} />
      {/* Public privacy policy (required by Meta for the WhatsApp app); open to everyone */}
      <Route path="/privacy" element={<Suspense fallback={<LazySpinner />}><Privacy onNavigate={() => rnav(user ? '/dashboard' : '/')} /></Suspense>} />
      {/* Public Terms and Conditions (agreed to at sign-up / first sign-in) */}
      <Route path="/terms" element={<Suspense fallback={<LazySpinner />}><Terms onNavigate={() => rnav(user ? '/dashboard' : '/')} /></Suspense>} />
      <Route path="/payment/failed"  element={<PaymentFailed  onNavigate={navigate} />} />
      <Route path="/payment/pending" element={<PaymentPending onNavigate={navigate} />} />

      {/* ── BOE — subscription-gated, no AppShell ─────────── */}
      <Route path="/boe" element={
        <ProtectedRoute>
          <SubscriptionGate onNavigate={navigate}>
            <Suspense fallback={<LazySpinner />}>
              <LunaraeBOE onNavigate={navigate} />
            </Suspense>
          </SubscriptionGate>
        </ProtectedRoute>
      } />

      {/* ── BOE workspace (preview, alongside /boe) — same gate as /boe ── */}
      <Route path="/boe/workspace" element={
        <ProtectedRoute>
          <SubscriptionGate onNavigate={navigate}>
            <Suspense fallback={<LazySpinner />}>
              <BoeWorkspace onNavigate={navigate} />
            </Suspense>
          </SubscriptionGate>
        </ProtectedRoute>
      } />

      {/* ── SAD Viewer — no AppShell ───────────────────────── */}
      <Route path="/viewer" element={
        <ProtectedRoute><ZimraBOEViewer onNavigate={navigate} /></ProtectedRoute>
      } />

      {/* ── Admin — no AppShell ───────────────────────────── */}
      <Route path="/admin" element={
        <AdminRoute>
          <Suspense fallback={<LazySpinner />}>
            <SuperAdmin onNavigate={navigate} />
          </Suspense>
        </AdminRoute>
      } />

      {/* ── Authenticated pages with AppShell ─────────────── */}
      <Route path="/dashboard" element={
        <ProtectedRoute>
          {user && user.company_type === 'transporter' ? <Navigate to="/trips" replace /> :
          <AppShell onNavigate={navigate} page="home">
            <Dashboard onNavigate={navigate} />
          </AppShell>}
        </ProtectedRoute>
      } />

      <Route path="/profile" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="profile">
            <Profile onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/company" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="company">
            <CompanyDashboard onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/users" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="users">
            <UserManagement onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/history" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="history">
            <BoeHistory onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/analytics" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="analytics">
            <Suspense fallback={<LazySpinner />}>
              <InvoiceAnalytics onNavigate={navigate} />
            </Suspense>
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/customs" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="customs">
            <CustomsIntelligence onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/simulator" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="simulator">
            <ImportCostSimulator onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/checkout" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="checkout">
            <Checkout plan={checkoutPlan} onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/payments" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="payments">
            <PaymentHistory onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/activity" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="activity">
            <ActivityCenter onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      <Route path="/worksheet" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="worksheet">
            <Worksheet onNavigate={navigate} />
          </AppShell>
        </ProtectedRoute>
      } />

      {/* ── Catch-all ──────────────────────────────────────── */}
      <Route path="/shipments" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="shipments">
            <Suspense fallback={<LazySpinner />}>
              <Shipments />
            </Suspense>
          </AppShell>
        </ProtectedRoute>
      } />
      <Route path="/invoices" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="invoices">
            <Suspense fallback={<LazySpinner />}><Invoices /></Suspense>
          </AppShell>
        </ProtectedRoute>
      } />
      <Route path="/invoices/:id/print" element={
        <ProtectedRoute>
          <Suspense fallback={<LazySpinner />}><InvoicePrint /></Suspense>
        </ProtectedRoute>
      } />
      <Route path="/trips" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="trips">
            <Suspense fallback={<LazySpinner />}><Trips /></Suspense>
          </AppShell>
        </ProtectedRoute>
      } />
      <Route path="/fleet" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="fleet">
            <Suspense fallback={<LazySpinner />}><Fleet /></Suspense>
          </AppShell>
        </ProtectedRoute>
      } />
      <Route path="/duties" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="duties">
            <Suspense fallback={<LazySpinner />}>
              <DutyTracker />
            </Suspense>
          </AppShell>
        </ProtectedRoute>
      } />
      <Route path="/clients" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="clients">
            <Suspense fallback={<LazySpinner />}>
              <Clients onNavigate={p => rnav(p)} />
            </Suspense>
          </AppShell>
        </ProtectedRoute>
      } />
      <Route path="/communications" element={
        <ProtectedRoute>
          <AppShell onNavigate={navigate} page="communications">
            <Suspense fallback={<LazySpinner />}>
              <Communications onNavigate={navigate} />
            </Suspense>
          </AppShell>
        </ProtectedRoute>
      } />
      <Route path="*" element={
        user ? <Navigate to="/dashboard" replace /> : <Navigate to="/" replace />
      } />
    </Routes>

    {/* ── Admin announcement (System Settings); not on public customer pages ── */}
    {user && !location.pathname.startsWith('/track/') && !location.pathname.startsWith('/drive/') && !location.pathname.endsWith('/print') && <AnnouncementBanner />}

    {/* ── Terms and Conditions: signed-in users who haven't agreed to the current version must agree first ── */}
    {user && user.terms_accepted === false && !['/terms', '/privacy'].includes(location.pathname) && !location.pathname.startsWith('/track/') && !location.pathname.startsWith('/drive/') && (
      <TermsGate />
    )}

    {/* ── Full-page onboarding overlay for new users ──────── */}
    {/* Never over public customer pages such as /track/:token */}
    {showOnboarding && user && user.terms_accepted !== false && user.company_type !== 'transporter' && !location.pathname.startsWith('/track/') && !location.pathname.startsWith('/drive/') && !location.pathname.endsWith('/print') && location.pathname !== '/privacy' && (
      <OnboardingFlow
        onNavigate={(dest) => {
          setShowOnboarding(false)
          navigate(dest)
        }}
        onComplete={() => setShowOnboarding(false)}
      />
    )}

    {/* ── Guided tour: starts once per page for first-time users; "?" button replays it ── */}
    <TourManager user={user} suspended={user?.terms_accepted === false || (showOnboarding && user?.company_type !== 'transporter')} navigate={rnav} />
    </>
  )
}

/* ── Root: AuthProvider wraps router-aware inner app ──────── */
export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  )
}
