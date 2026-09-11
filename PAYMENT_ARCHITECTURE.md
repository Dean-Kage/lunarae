# Payment Architecture — Lunarae Customs Intel
**Documented: Sprint 2 · 2026-08-24**

---

## Overview

Three payment stacks exist in the codebase, each built at different stages of the product.
This document maps every stack, its routes, its database impact, and its current status.

---

## Stack 1 — Subscription Checkout (LIVE / PRODUCTION PATH)

**Status: ACTIVE — Used by Checkout.jsx**

```
Checkout.jsx
  └── POST /api/payments/invoice       → creates invoices row
  └── POST /api/payments/initiate      → starts Paynow payment
  └── GET  /api/payments/status/:id    → polls payment status
  └── POST /api/payments/webhook       → Paynow result callback
  └── POST /api/payments/retry/:id     → retry failed payment
  └── GET  /api/payments/history       → company payment history
  └── GET  /api/payments/invoices      → list invoices
  └── GET  /api/payments/invoices/:id  → single invoice + payments
```

**Files:**
- `server/routes/payments.js` — Route definitions
- `server/services/paymentGateway.js` — Paynow integration

**Paynow endpoint used:**
```
POST https://www.paynow.co.zw/interface/remotetransaction
```
This is the **remote transaction** endpoint, which supports both:
- Mobile money (EcoCash via USSD, ZIPIT via interbank)
- Hosted card checkout (Visa/Mastercard via redirect)

**Database tables:**
- `invoices` — subscription invoice records
- `payments` — payment attempt records
- `subscriptions` — activated subscriptions after payment

**Payment flow:**
```
1. User selects plan → POST /api/payments/invoice → invoice created
2. User selects method → POST /api/payments/initiate
3.   → paymentGateway.initiate() → Paynow remotetransaction POST
4.   → Paynow sends USSD push (EcoCash) or returns browserurl (card)
5.   → payment row created with status='processing', poll_url stored
6. Frontend polls GET /api/payments/status/:id every 3s
7.   → paymentGateway.checkStatus() → polls Paynow poll URL
8.   → On 'paid': completePayment() runs
9.   → invoices.status = 'paid', subscriptions row inserted
10. Paynow also calls POST /api/payments/webhook (result URL)
    → paymentGateway.verifyWebhook() verifies hash
    → completePayment() if status=paid
```

**Hash implementation:**
- Uses `Object.entries()` insertion order (not a fixed field array) — this is correct
- Response hash mismatch on EcoCash is logged as warning, not hard failure
  (EcoCash USSD push proves request was accepted)

---

## Stack 2 — Billing v2 (MOUNTED, FRONTEND USAGE UNKNOWN)

**Status: MOUNTED but no confirmed frontend caller**

```
POST /api/payments/create           → create hosted checkout payment
POST /api/payments/verify           → poll and activate subscription
POST /api/payments/paynow/webhook   → Paynow result callback
GET  /api/payments/paynow/return/:invoiceId → browser redirect after payment
GET  /api/payments/paynow/invoice/:invoiceId → invoice metadata
POST /api/payments/paynow/mock-confirm/:ref → sandbox simulation
GET  /api/payments/paynow/mock-poll/:ref    → sandbox poll endpoint
GET  /api/payments/admin/billing-metrics    → admin dashboard stats
```

**Files:**
- `server/payments/billingRoutes.js` — Route definitions
- `server/payments/paynowService.js` — Business logic
- `server/payments/providers/paynowProvider.js` — Paynow client

**Paynow endpoint used:**
```
POST https://www.paynow.co.zw/interface/initiatetransaction
```
This is the **initiate transaction** endpoint (hosted checkout page).

**Key difference from Stack 1:**
- Stack 1 = remote transaction (mobile money + card, stays in your app)
- Stack 2 = initiate transaction (redirects to Paynow's hosted page)

**Database tables:**
- `invoices` — with `plan_id` and `billing_cycle` columns
- `payments` — with `paynow_reference` and `poll_url` columns
- `subscription_plans` — formal plan records (auto-created)
- `subscriptions` — with `plan_id` FK

**Admin dashboard:**
- `GET /api/payments/admin/billing-metrics` is used by SuperAdmin.jsx → Payments tab

---

## Stack 3 — General-Purpose Paynow (MOUNTED, ADMIN USE)

**Status: MOUNTED — admin stats wired to SuperAdmin**

```
POST /api/payments/paynow/initiate  → initiate general payment
POST /api/payments/paynow/result    → webhook
GET  /api/payments/paynow/status/:ref → status by reference
```

**Files:**
- `server/payments/paynowRoutes.js` — Route definitions
- `server/payments/paynowController.js` — Business logic
- `server/payments/providers/paynowProvider.js` — shared with Stack 2

**Database tables:**
- `paynow_transactions` — auto-created general transaction log
- `payment_logs` — event log

---

## Route Collision Risk

Routes are mounted in this order in `server/index.js`:
```javascript
app.use('/api/payments/paynow', paynowRoutes)  // Stack 3 — prefix match
app.use('/api/payments',    billingRoutes)   // Stack 2 — catches /create, /verify, /paynow/*
app.use('/api/payments',    paymentRoutes)   // Stack 1 — catches /invoice, /initiate, etc.
```

**Risk**: If Stack 2 and Stack 3 define overlapping sub-paths, Express serves the first match.
Currently there is no confirmed overlap, but this must be reviewed during consolidation.

---

## Consolidation Plan (Sprint 3)

### Target architecture
```
Frontend
  └── PaymentService (single interface)
        ├── initiateSubscription()   → Stack 1 route (retained)
        └── PaynowProvider (paynowProvider.js, already shared by Stacks 2/3)
              └── createPayment() / pollStatus() / verifyWebhook()
```

### Step-by-step (do NOT rush)
1. Confirm whether any frontend page calls `/api/payments/create` (Stack 2)
   - Search: `grep -r "payments/create" src/`
   - If nothing found: Stack 2 is dead code — safe to remove routes after audit
2. Migrate `paymentGateway.js` to delegate to `paynowProvider.js`
   - `paymentGateway.initiate()` → calls `paynowProvider.createPayment()`
   - `paymentGateway.checkStatus()` → calls `paynowProvider.pollStatus()`
   - `paymentGateway.verifyWebhook()` → calls `paynowProvider.verifyWebhook()`
3. Run full payment test cycle (sandbox) against Stack 1 after migration
4. Deprecate `paymentGateway.js` only after Step 3 passes
5. Remove Stack 2 routes if confirmed unused (Step 1)

### Do NOT touch yet
- `paymentGateway.js` (Stack 1 — working in production)
- `routes/payments.js` (Stack 1 — working in production)
- Any webhook URLs already registered with Paynow live integration

---

## Environment Variables

| Variable | Purpose | Stack |
|---|---|---|
| `PAYNOW_INTEGRATION_ID` | Merchant ID | All |
| `PAYNOW_INTEGRATION_KEY` | Hash secret | All |
| `PAYNOW_SANDBOX` | `'false'` for live | All |
| `PAYNOW_RETURN_URL` | Browser return URL | Stack 1 |
| `PAYNOW_RESULT_URL` | Webhook URL (result) | Stack 1 |
| `APP_URL` | Base URL for sandbox mock URLs | Stack 2/3 |

---

## Files Retained (Sprint 2 — no changes to payment code)

| File | Status | Notes |
|---|---|---|
| `server/routes/payments.js` | Kept as-is | Stack 1 — live production path |
| `server/services/paymentGateway.js` | Kept as-is | Stack 1 — working |
| `server/payments/billingRoutes.js` | Kept as-is | Stack 2 — frontend usage unclear |
| `server/payments/paynowRoutes.js` | Kept as-is | Stack 3 — admin stats |
| `server/payments/paynowController.js` | Kept as-is | Stack 3 |
| `server/payments/paynowService.js` | Kept as-is | Stack 2 |
| `server/payments/providers/paynowProvider.js` | Kept as-is | Shared Stack 2/3 |

**Sprint 2 payment changes:** Only `paymentLimiter` was added to `POST /api/payments/initiate`.
No payment logic was changed.
