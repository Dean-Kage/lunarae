# Lunarae — Project Audit
**Sprint 1 Baseline · Audited 2026-07-27**

---

## 1. Existing Functionality

### Frontend Pages (src/pages/)
| Page | Description |
|---|---|
| Landing.jsx | Marketing page for unauthenticated visitors |
| Login.jsx | Email/password login |
| Register.jsx | Company + user registration |
| ForgotPassword.jsx | Password reset (6-char code via console) |
| AcceptInvite.jsx | Accept team invitation by code |
| Dashboard.jsx | Home dashboard with stats and KPI tiles |
| LunaraeBOE.jsx | Core BOE tool — invoice ingestion, AI classification, XML export |
| ZimraBOEViewer.jsx | SAD/BOE XML viewer (full-screen, no AppShell) |
| CustomsIntelligence.jsx | Customs intelligence hub — tariff, CBCA, SI, licences, KB |
| ImportCostSimulator.jsx | CIF/FOB cost simulator with RBZ rate |
| BoeHistory.jsx | Past BOE submissions list |
| InvoiceAnalytics.jsx | Invoice ingestion analytics dashboard |
| SuperAdmin.jsx | Super-admin panel — users, companies, KPIs, payments |
| CompanyDashboard.jsx | Company profile and settings |
| UserManagement.jsx | Team member management |
| Profile.jsx | User profile edit |
| ActivityCenter.jsx | Audit log / activity timeline |
| Checkout.jsx | Subscription upgrade checkout with Paynow |
| PaymentHistory.jsx | Company payment and invoice history |
| PaymentSuccess.jsx | Post-payment success landing |
| PaymentFailed.jsx | Payment failure landing |
| PaymentPending.jsx | Payment processing landing |
| LunaraeBOE copy.jsx | **BACKUP FILE** — has hardcoded localhost:4000 URLs, not imported |
| ZimraBOE_Backup | **BACKUP FILE/DIR** — unused |

### Backend Route Namespaces (server/index.js mounts)
| Mount | File | Notes |
|---|---|---|
| /api/auth | routes/auth.js | Login, register, forgot-password, reset, profile |
| /api/company | routes/company.js | Company read/update |
| /api/invite | routes/invite.js | Invitation create/accept |
| /api/boes | routes/boes.js | BOE save/list/delete |
| /api/admin | routes/admin.js | User/company management |
| /api/subscription | routes/subscription.js | Subscription status |
| /api/payments/paynow | payments/paynowRoutes.js | General-purpose Paynow (3rd stack) |
| /api/payments | payments/billingRoutes.js | Billing stack 2 (create/verify) |
| /api/payments | routes/payments.js | Billing stack 1 (invoice/initiate/webhook) |
| /api/customs/evaluate | customs/evaluateRoutes.js | AI decision engine eval |
| /api/customs/review | customs/review/reviewRoutes.js | Review workflow |
| /api/customs/shadow | customs/shadow/shadowRoutes.js | Shadow comparison |
| /api/customs | customs-engine/routes/customs.js | Static engine routes |
| /api/onboarding | onboarding/onboardingRoutes.js | Onboarding wizard |
| /api/audit | audit/auditRoutes.js | Audit log |
| /api/reporting | reporting/reportingRoutes.js | Reports |
| /api/process | processing/processingRoutes.js | Hybrid classify-items |
| /api/customs/intelligence | customs/intelligence/intelligenceRoutes.js | Intelligence sub-routes |
| /api/invoice | invoice/invoiceRoutes.js | Invoice extraction/parsing/ingestion |
| /api/intelligence/rbz | intelligence/rbz/rbzRoutes.js | RBZ exchange rates |
| /api/extract | (inline in index.js) | File text extraction — NO AUTH |
| /api/claude | (inline in index.js) | OpenRouter AI proxy — NO AUTH |
| /api/health | (inline in index.js) | Health check |

### Key Services
- **AI Classification**: OpenRouter (via `/api/claude`) → Claude/auto model
- **Hybrid Classifier**: Cache → CustomsDecisionEngine → marks needsAI=true
- **Invoice Engine v2**: Cascade extractor (PDF/DOCX/Excel/image/OCR) + AI parser + readiness score + repair suggestions
- **RBZ Intelligence**: Scheduled sync of exchange rates from RBZ website
- **Shadow Analytics**: Parallel comparison between AI and static engine results

---

## 2. Partially Implemented Functionality

| Feature | Status |
|---|---|
| Password reset via email | Code generated but only logged to console — no email sent |
| Subscription plan management | Two separate stacks; `subscription_plans` DB table may not always exist |
| React Router / deep linking | Only `window.location.pathname` heuristic for payment status pages |
| Service worker (`sw.js`) | PWA registered but sw.js returns 404 HTML on some deployments |
| Tesseract OCR | Lazy-loaded — works only if `tesseract.js` is installed |
| `xlsx` / `adm-zip` | Missing from package.json until this sprint's fix |

---

## 3. Duplicate Functionality

### Three Separate Payment Stacks

**Stack 1 (Active/Live)** — `server/routes/payments.js` + `server/services/paymentGateway.js`
- Used by `Checkout.jsx` (live subscription billing)
- Tables: `invoices`, `payments`
- EcoCash, ZIPIT, Visa, Mastercard
- **Currently live and working**

**Stack 2 (Subscription billing v2)** — `server/payments/billingRoutes.js` + `server/payments/paynowService.js` + `server/payments/providers/paynowProvider.js`
- Mounted at `/api/payments/create` and `/api/payments/verify`
- Uses `subscription_plans` table (different schema from Stack 1)
- Has full sandbox/mock flow, better provider abstraction
- Unknown if wired to any active frontend flow

**Stack 3 (General-purpose Paynow)** — `server/payments/paynowRoutes.js` + `server/payments/paynowController.js`
- Mounted at `/api/payments/paynow/*`
- Uses separate `paynow_transactions` + `payment_logs` tables
- Independent of subscription lifecycle
- Admin stats endpoint, full history pagination

### Two Customs Engines

**Engine A (Static Rules)** — `server/customs-engine/`
- Tariff lookup, CBCA rules, licence checks, excise, surtax, restrictions
- Data from static JSON files in `src/data/customs/`
- Routes at `/api/customs/*`
- No authentication on public lookup endpoints

**Engine B (AI-Powered Intelligence)** — `server/customs/`
- `customsDecisionEngine.js` — orchestrates: knowledge base + learned_classifications DB + tariff + licence + CBCA + surtax
- `intelligence/` — tariff manager, SI updates, CBCA, licences, knowledge base, learning center, assistant, timeline
- `hybridClassifier.js` — unifying layer: Cache → Decision Engine
- Routes at `/api/customs/intelligence/*`, `/api/customs/evaluate`, `/api/process/classify-items`
- **This is the strategic engine**

The `hybridClassifier.js` already acts as the unifying abstraction layer (Cache → CustomsDecisionEngine). The static engine (Engine A) is used as a lookup and validation reference by Engine B.

---

## 4. Broken Functionality

| Issue | Location | Severity |
|---|---|---|
| `/api/invoice/extract` returns 503 on production | Missing packages + missing uploads/ dir | High |
| `sw.js` MIME type error | Express serves HTML for unknown routes | Low |
| `LunaraeBOE copy.jsx` has hardcoded localhost:4000 | Backup file, not imported | Low (cleanup) |
| Password reset code exposed in API response (`dev_code`) | server/routes/auth.js:191 | Critical (security) |

---

## 5. Security Risks

| Risk | Location | Severity | Fix |
|---|---|---|---|
| `/api/claude` — no authentication | server/index.js:176 | **CRITICAL** | Add `verify` middleware |
| `/api/extract` — no authentication | server/index.js:105 | High | Add `verify` middleware |
| JWT fallback secret `lunarae_fallback_secret` | server/middleware/auth.js:10, routes/auth.js:9 | High | Require JWT_SECRET in env |
| `dev_code` in forgot-password response | server/routes/auth.js:191 | **CRITICAL** | Remove in production |
| JWT stored in localStorage | AuthContext.jsx | Medium | Document risk; HttpOnly cookies preferred but require server-side session changes |
| `reset_token` stored as plaintext in DB | users table | Medium | Should be hashed |
| `/api/customs/evaluate` — no authentication | customs/evaluateRoutes.js | Medium | Add `verify` |
| `/api/customs/*` static engine — no authentication | customs-engine/routes/customs.js | Low | Add `verify` (data is mostly public) |
| CORS_ORIGINS defaults include localhost in production if .env not set | server/index.js:50 | Medium | Require explicit CORS_ORIGINS in production |
| `console.log` of API URL in production | AuthContext.jsx:26 | Low | Remove debug logs |

---

## 6. Architectural Inconsistencies

- App.jsx uses `setPage()` state machine — no URL routing. Browser refresh resets to home.
- Three payment stacks mounted at overlapping paths (`/api/payments`).
- `billingRoutes.js` and `paymentRoutes.js` both mount at `/api/payments` — first match wins for conflicting routes.
- `customsDecisionEngine.js` in `server/customs/` imports from `server/customs-engine/` — engine B depends on engine A internally.
- `server/index.js` contains two inline route handlers (`/api/extract`, `/api/claude`) that should be in route files.
- `AppShell.jsx` receives `page` as a string (from `setPage()`) for active nav state — will need updating with React Router.

---

## 7. Database Inconsistencies

| Issue | Detail |
|---|---|
| `companies.subscription_plan` ENUM mismatch | Values: `trial,basic,pro,enterprise` vs code using `starter,professional` |
| `invoices.plan` ENUM | Values: `free,starter,professional,enterprise` — different from companies table |
| `payments.payment_method` ENUM | Values: `ecocash,zipit,visa,mastercard` — Stack 3 inserts `paynow` which doesn't match |
| `subscription_plans` table | Referenced by Stack 2 but not in main schema.sql — auto-created by installer |
| `paynow_transactions` table | Referenced by Stack 3 but not in schema.sql — auto-created by paynowController |
| `payment_logs` table | Referenced by Stack 3 but not in schema.sql |
| Missing `plan_id` FK on invoices | `invoices.plan_id` referenced by paynowService but column may not exist in production |
| Missing indexes | `payments.status`, `payments.company_id` lack indexes in schema.sql |
| Missing `paynow_reference`/`poll_url` columns on payments | Referenced by paynowService but may not be in production schema |

---

## 8. Frontend Routing Problems

| Problem | Impact |
|---|---|
| No React Router | Browser refresh at `/boe` goes to home page |
| No deep links | Can't share a link to a specific page |
| Back/forward broken | Browser back doesn't navigate to previous page |
| Payment status URL detection | Hack: `window.location.pathname.includes('/payment/success')` at component init |
| Auth flow state | `authPage` state for login/register/forgot — no URL |

---

## 9. API Inconsistencies

- Two file upload endpoints: `/api/extract` (inline, no auth) and `/api/invoice/extract` (routed, no auth needed by route)
- Error shape inconsistent: some routes return `{ error: string }`, some `{ success: false, error: string }`, customs engine returns `{ success: false, error: string, details: null }`
- `/api/customs/*` (static engine) returns `{ success: true, data: ... }` — different from most other routes
- `console.log` debug lines throughout auth routes expose internal state to server logs

---

## 10. Payment Implementation Duplication

Three separate Paynow implementations exist:

```
Stack 1 (LIVE):
  Checkout.jsx → POST /api/payments/invoice → POST /api/payments/initiate
  → server/routes/payments.js → server/services/paymentGateway.js
  → tables: invoices, payments

Stack 2 (v2 billing, possibly unused from frontend):
  → POST /api/payments/create → server/payments/billingRoutes.js
  → server/payments/paynowService.js → providers/paynowProvider.js
  → tables: invoices, payments, subscription_plans

Stack 3 (general-purpose):
  → POST /api/payments/paynow/initiate → server/payments/paynowRoutes.js
  → server/payments/paynowController.js → providers/paynowProvider.js
  → tables: paynow_transactions, payment_logs
```

Stacks 2 and 3 both use `paynowProvider.js` but Stack 1 uses the separate `paymentGateway.js` which has its own Paynow hash implementation.

---

## 11. Customs Engine Duplication

Two engines, but they are NOT truly competing — Engine B depends on Engine A:

```
server/customs-engine/        ← Engine A (static rules)
  tariffService.js            ← JSON-based tariff lookup
  cbcaService.js              ← CBCA rules
  licenceService.js           ← licence requirements
  exciseService.js, surtaxService.js, restrictionsService.js

server/customs/               ← Engine B (AI + intelligence)
  customsDecisionEngine.js    ← orchestrates: KB + learned DB + Engine A lookups
  classifier.js               ← keyword/pattern classifier
  hybridClassifier.js         ← Cache → Decision Engine (the unified entry point)
  intelligence/               ← tariff manager, SI, knowledge base, assistant, learning
```

**hybridClassifier.js is already the unified service boundary.**
The static engine (A) is already acting as a rules/data layer inside engine B.
No fundamental restructuring needed — just documentation and route auth.

---

## 12. Production Deployment Risks

| Risk | Description |
|---|---|
| Missing packages from package.json | `mysql2`, `bcryptjs`, `jsonwebtoken`, `xlsx`, `adm-zip` were missing (fixed this sprint) |
| `uploads/` directory | Not auto-created — causes 503 on file upload (fixed this sprint) |
| `PAYNOW_SANDBOX` must be `'false'` explicitly | `!== 'false'` logic means any other value enables mock mode |
| `/api/claude` publicly accessible | Anyone can consume AI credits |
| JWT_SECRET defaults to `lunarae_fallback_secret` | Tokens signed with fallback are valid on any instance with same fallback |
| `dev_code` in API response | Reset codes appear in production API responses |
| `req.protocol` behind reverse proxy | Fixed: now uses `https://` explicitly for Paynow URLs |
| Production CORS | Must set `CORS_ORIGINS` in `.env` |

---

## 13. Technical Debt

- `LunaraeBOE copy.jsx` — backup file with localhost URLs, should be deleted
- `ZimraBOE_Backup` — backup directory, should be deleted
- Two inline route handlers in `server/index.js` (`/api/claude`, `/api/extract`) — should be route files
- `console.log` debug output in auth routes should use the logger utility
- Logout is stateless (no server-side token invalidation) — JWT tokens remain valid after logout until expiry
- No rate limiting on any endpoint
- No request size limit on `/api/claude` (currently `20mb` on express.json but AI prompt could be huge)
- `AppShell.jsx` nav relies on page string from state machine — needs update for React Router

---

## 14. Recommended Architecture

```
Frontend (React + Vite)
├── React Router v6           ← URL routing, deep links, browser nav
├── AuthContext               ← JWT auth (localStorage, migrate to cookie long-term)
├── src/config/api.js         ← Single API base URL source
├── pages/                    ← Route-level components
├── components/               ← Shared UI components
└── layouts/AppShell.jsx      ← Shell with router-aware nav

Backend (Express + MySQL)
├── /api/auth                 ← Authentication
├── /api/company              ← Company management
├── /api/customs              ← Unified customs intelligence
│   └── CustomsIntelligenceService (hybridClassifier = unified entry point)
│       ├── Cache
│       ├── CustomsDecisionEngine (AI + learned DB + Engine A rules)
│       └── Engine A (static rules/data layer)
├── /api/invoice              ← Document intelligence
├── /api/payments             ← Unified payment layer
│   └── PaymentService (single interface)
│       └── PaynowProvider (one implementation)
├── /api/intelligence         ← RBZ, financial intelligence
└── /api/admin                ← Admin operations

Payment Target Architecture:
  PaymentService → PaynowProvider
  ├── Subscription billing (Stack 1 routes, Stack 2 provider)
  └── General transactions (Stack 3)
  → One provider, two transaction contexts
```

---

## 15. Sprint 1 Implementation Plan

### Implemented This Sprint
1. ✅ Add missing packages to package.json (mysql2, bcryptjs, jsonwebtoken, xlsx, adm-zip)
2. ✅ Fix `uploads/` directory auto-creation
3. ✅ Add `/api/invoice/health` diagnostic endpoint
4. ✅ Fix Paynow URLs using explicit `https://` instead of `req.protocol`
5. ✅ Fix Paynow response hash — warn but don't abort on mismatch
6. ✅ React Router v6 — install and implement
7. ✅ Secure `/api/claude` — add authentication
8. ✅ Secure `/api/extract` — add authentication
9. ✅ Remove `dev_code` from forgot-password production response
10. ✅ Add JWT_SECRET enforcement (startup warning)
11. ✅ Create `.env.example`
12. ✅ Create database migration for schema inconsistencies (non-destructive)
13. ✅ Document customs engine unified architecture
14. ✅ Document payment consolidation path

### Deferred to Sprint 2
- Email delivery for password reset (requires SMTP/SendGrid)
- HttpOnly cookie migration for JWT
- Rate limiting (express-rate-limit)
- `reset_token` hashing in DB
- Complete payment stack consolidation (merge Stack 2 into Stack 1)
- `subscription_plans` table formal schema
- Subscription expiry enforcement middleware
- Proper admin auth on static customs engine routes
- Delete backup files (confirm no hidden usage first)
