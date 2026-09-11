# Lunarae — Target Architecture
**Sprint 1 · 2026-07-27**

---

## System Overview

```
Browser (React 18 + React Router v6)
        │
        │ HTTPS
        ▼
   Express.js Server (Node.js 20)
        │
        ├── /api/auth              Authentication
        ├── /api/customs           Customs Intelligence
        ├── /api/invoice           Document Intelligence
        ├── /api/payments          Payment Processing
        ├── /api/intelligence      Financial Intelligence
        └── /api/admin             Administration
        │
        ├── MySQL (lunarae_db)
        ├── OpenRouter AI (via server-side proxy only)
        └── Paynow Zimbabwe
```

---

## Frontend Architecture

```
src/
├── main.jsx                    BrowserRouter wraps the entire app
├── App.jsx                     Route definitions + auth guards
│   ├── ProtectedRoute          Redirects to /login if not authenticated
│   ├── AdminRoute              Redirects if not super_admin
│   └── GuestRoute              Redirects to /dashboard if logged in
│
├── context/AuthContext.jsx     JWT auth state (localStorage → migrate to cookie)
├── config/api.js               Single API base URL (DEV: http://localhost:4000, PROD: '')
├── layouts/AppShell.jsx        Sidebar + header shell, router-aware active nav
└── pages/                      Route-level page components
```

### URL Structure (Sprint 1)

| URL | Component | Auth |
|---|---|---|
| / | Landing | Guest only |
| /login | Login | Guest only |
| /register | Register | Guest only |
| /forgot-password | ForgotPassword | Guest only |
| /dashboard | Dashboard | Required |
| /boe | LunaraeBOE | Required + Subscription |
| /viewer | ZimraBOEViewer | Required |
| /customs | CustomsIntelligence | Required |
| /simulator | ImportCostSimulator | Required |
| /history | BoeHistory | Required |
| /analytics | InvoiceAnalytics | Required |
| /checkout | Checkout | Required |
| /payments | PaymentHistory | Required |
| /activity | ActivityCenter | Required |
| /profile | Profile | Required |
| /company | CompanyDashboard | Required |
| /users | UserManagement | Required |
| /admin | SuperAdmin | Required + super_admin |
| /worksheet | Worksheet | Required |
| /payment/success | PaymentSuccess | None |
| /payment/failed | PaymentFailed | None |
| /payment/pending | PaymentPending | None |

---

## Backend Architecture

### Authentication Flow
```
POST /api/auth/login
    → bcrypt.compare(password, hash)
    → jwt.sign({ id, email, role, company_id })  [JWT_SECRET from .env]
    → localStorage: lunarae_auth_token            [Sprint 2: migrate to HttpOnly cookie]
    
All protected requests:
    Authorization: Bearer <token>
    → middleware/auth.js → jwt.verify()
    → req.user = { id, email, role, company_id }
```

### Customs Intelligence Architecture
```
Request
    │
    ▼
POST /api/process/classify-items   (hybridClassifier — unified entry point)
    │
    ├── 1. Cache (classificationCache.js)
    │       Hit → return cached result
    │
    └── 2. CustomsDecisionEngine (customsDecisionEngine.js)
            │
            ├── KB query (knowledge base, learned_classifications table)
            ├── classifier.js (keyword/pattern matching)
            ├── tariffEngine.js (static tariff lookup)
            ├── licenceEngine.js (licence requirements)
            ├── cbcaEngine.js (CBCA rules)
            ├── surtaxEngine.js (surtax)
            └── reviewWorkflow.js (learned human corrections)
            │
            └── Returns: { hsCode, confidence, needsAI, tariff, ... }

POST /api/customs/intelligence/assistant  (AI knowledge assistant)
POST /api/claude  (AI proxy — authenticated, server-side key only)
```

### Payment Architecture (Current — 3 Stacks)
```
Stack 1 (LIVE — used by Checkout.jsx):
  POST /api/payments/invoice → create invoice
  POST /api/payments/initiate → initiate Paynow remote transaction
  POST /api/payments/webhook → Paynow result callback
  GET  /api/payments/status/:id → poll payment status
  → paymentGateway.js (independent Paynow impl)
  → Tables: invoices, payments

Stack 2 (subscription billing v2 — billingRoutes.js):
  POST /api/payments/create → create subscription payment
  POST /api/payments/verify → verify and activate
  POST /api/payments/paynow/webhook → webhook handler
  → paynowService.js → paynowProvider.js
  → Tables: invoices, payments, subscription_plans

Stack 3 (general-purpose Paynow — paynowRoutes.js):
  POST /api/payments/paynow/initiate → create payment
  POST /api/payments/paynow/result → webhook
  GET  /api/payments/paynow/status/:ref → status
  → paynowController.js → paynowProvider.js
  → Tables: paynow_transactions, payment_logs
```

### Target Payment Architecture (Sprint 2)
```
PaymentService
    │
    ├── initiateSubscription()   → uses Stack 1 or 2 routes
    ├── initiateTransaction()    → uses Stack 3 routes
    └── verifyStatus()
    │
    └── PaynowProvider (single implementation)
            → paynowProvider.js (already shared by Stacks 2 & 3)
```

### Document Intelligence Architecture
```
POST /api/invoice/extract  (file → text)
    → extractor.js: PDF | DOCX | Excel | CSV | OCR (Tesseract)

POST /api/invoice/parse  (text → structured rows)
    → parsers.js → aiParser.js (OpenRouter) or deterministic parsers

POST /api/invoice/ingest  (full pipeline)
    → extract + parse + security check + readiness score
    → repair suggestions + upload timeline + supplier learning
```

---

## Security Architecture

### Current State (Sprint 2)
- JWT now issued as HttpOnly cookie (Sprint 2) AND Bearer header (backward compat)
- Auth middleware accepts cookie first, then Bearer — both valid
- `/api/claude` — auth + rate-limited (30/15min)
- `/api/extract` — auth + rate-limited (20/15min)
- JWT_SECRET — startup warning if not set in .env
- `dev_code` removed from forgot-password response (Sprint 1)
- Password reset token hashed (SHA-256) before DB storage (Sprint 2)
- Email delivery via Nodemailer (falls back to console in dev) (Sprint 2)
- Rate limiting on all auth, AI, payment, and general endpoints (Sprint 2)
- Security headers: X-Content-Type-Options, X-Frame-Options, Referrer-Policy (Sprint 2)
- AI error responses sanitized — no API keys or stack traces leaked (Sprint 2)

### Remaining Security Work (Sprint 3)
- Full migration of Checkout.jsx and other pages to cookie-only (remove localStorage token dependency)
- Static customs engine routes authentication
- Request size limit on /api/claude
- Email verification on registration

---

## Database Schema

### Core Tables
```
companies       id, company_name, contact_email, subscription_plan, max_users
users           id, company_id, full_name, email, password_hash, role, status
                reset_token, reset_token_expires, last_login
invitations     id, company_id, email, role, invite_code, expires_at
boes            id, company_id, user_id, importer, exporter, xml_data, result_json
```

### Billing Tables
```
invoices        id, company_id, user_id, invoice_number, plan, plan_id,
                billing_cycle, amount, currency, status, due_date, paid_at
payments        id, invoice_id, company_id, payment_method, amount, currency,
                status, phone_number, gateway_reference, paynow_reference,
                poll_url, retry_count, failure_reason
subscription_plans  id, name, monthly_price, annual_price, active
subscriptions   id, company_id, plan, plan_id, start_date, expires_at, status
```

### Auto-Created Tables (Stack 3)
```
paynow_transactions  id, reference, amount, email, name, status, ...
payment_logs         id, payment_id, event, payload, created_at
```

### Customs Intelligence Tables (auto-created by installer)
```
knowledge_base          hs_code entries with descriptions
learned_classifications reviewed/promoted classifications
customs_reviews         human review queue
shadow_runs             AI vs static comparison results
```

---

## Environment Variables (Required for Production)

| Variable | Purpose | Risk if Missing |
|---|---|---|
| JWT_SECRET | Sign/verify tokens | Tokens use insecure fallback — all tokens interchangeable |
| DB_PASS | Database access | Server won't start |
| OPENROUTER_API_KEY | AI features | All AI classification fails |
| PAYNOW_INTEGRATION_ID | Payments | Mock mode active |
| PAYNOW_INTEGRATION_KEY | Payment hash | Mock mode active |
| PAYNOW_SANDBOX=false | Enable live payments | Sandbox always on |
| CORS_ORIGINS | CORS whitelist | All origins allowed (localhost defaults) |
| APP_URL | Paynow callback URLs | Uses localhost in callbacks |
| PAYNOW_RESULT_URL | Webhook URL | Uses http:// from req.protocol |
| PAYNOW_RETURN_URL | Return URL | Uses http:// from req.protocol |
