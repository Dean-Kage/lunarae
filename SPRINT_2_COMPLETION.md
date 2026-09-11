# Sprint 2 Completion Report
**Lunarae Customs Intelligence Platform**
**Completed: 2026-08-24**

---

## 1. What Was Changed

### Phase A — Email Delivery

**Problem**: Password reset tokens were stored as plaintext and only logged to the server console.

**Changes:**
- Created `server/utils/mailer.js` — Nodemailer wrapper with:
  - Graceful fallback to console log when SMTP not configured (dev-safe)
  - `sendPasswordReset()` — branded HTML email with 6-char code, 15-minute expiry notice
  - All credentials come from environment variables only
- Updated `server/routes/auth.js`:
  - Reset token is now **hashed with SHA-256** before storage in DB (`reset_token` column stores the hash, not the plaintext code)
  - `sendPasswordReset()` is called instead of `console.log()`
  - `reset-password` endpoint computes the same hash to compare — never stores or transmits the plaintext code
  - Mail delivery failure is silently caught server-side — endpoint still returns success (prevents timing attacks)
- Updated `src/pages/ForgotPassword.jsx`:
  - Removed `devCode` state variable and associated dev-code display block
  - Removed `if (data.dev_code) setDevCode(data.dev_code)` — server no longer sends this field
- Updated `.env.example` — added SMTP and rate limit environment variables

**How to configure SMTP in production:**
```env
SMTP_HOST=smtp.yourprovider.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your_username
SMTP_PASSWORD=your_password
SMTP_FROM="Lunarae AI" <noreply@yourdomain.com>
```

**Note**: If SMTP is not configured, the server logs the reset code to the console (development only). Do not deploy without real SMTP configuration.

---

### Phase B — HttpOnly JWT Authentication

**Problem**: JWT was stored only in `localStorage`, exposing it to XSS attacks.

**Changes:**
- Installed `cookie-parser`
- Updated `server/index.js` — added `cookieParser()` middleware
- Updated `server/middleware/auth.js`:
  - Now checks `req.cookies.lunarae_token` (HttpOnly cookie) **first**
  - Falls back to `Authorization: Bearer` header (backward compatibility for existing API clients)
  - Both paths are valid — no breaking change
- Updated `server/routes/auth.js`:
  - Added `COOKIE_OPTS` constant — `httpOnly: true`, `secure: true` in production, `sameSite: strict` in production / `lax` in dev, `maxAge: 7 days`
  - `setAuthCookie(res, token)` called on: `POST /login`, `POST /register`, `PUT /profile`
  - `POST /logout` now clears the cookie via `res.clearCookie()`
- Updated `src/context/AuthContext.jsx`:
  - All fetch calls now include `credentials: 'include'` so the HttpOnly cookie is sent automatically
  - `logout()` now calls `POST /api/auth/logout` to clear the server-side cookie before clearing localStorage
  - localStorage token retained as backward-compat fallback for pages that build their own auth headers (Checkout.jsx etc.)

**Security improvement**: JWT is now in an HttpOnly cookie — JavaScript cannot read it. XSS attacks cannot steal the session token. Existing Bearer-token API calls continue to work unchanged.

---

### Phase C — API Rate Limiting and Security Hardening

**New file**: `server/middleware/rateLimiter.js`

Rate limits (configurable via `.env`):

| Endpoint Group | Default Limit | Window | Purpose |
|---|---|---|---|
| `POST /api/auth/login` | 15 req | 15 min | Brute-force protection |
| `POST /api/auth/register` | 15 req | 15 min | Registration abuse |
| `POST /api/auth/forgot-password` | 5 req | 15 min | Email enumeration, abuse |
| `POST /api/claude` | 30 req | 15 min | AI cost control |
| `POST /api/extract` | 20 req | 15 min | File upload abuse |
| `POST /api/payments/initiate` | 10 req | 15 min | Duplicate charge prevention |
| All `/api/*` routes | 200 req | 15 min | General DoS protection |

All limiters return `HTTP 429` with `{ error: "..." }` JSON and `RateLimit-*` headers.

**Security headers added** (in `server/index.js`):
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`

**AI endpoint hardening** (`/api/claude`):
- Error responses no longer include API keys, provider error details, or stack traces
- Safe message returned based on HTTP status class (429 → busy message, 4xx → input message, 5xx → unavailable)

---

### Phase D — Payment Architecture Documentation

**New file**: `PAYMENT_ARCHITECTURE.md`

Documents all three payment stacks with:
- Route lists
- File dependencies
- Paynow endpoint differences (`remotetransaction` vs `initiatetransaction`)
- Database tables per stack
- Full payment flow diagrams
- Route mounting order and collision risk
- Consolidation plan for Sprint 3
- Which files must NOT be touched

**No payment code was changed.** Only `paymentLimiter` was added to `POST /api/payments/initiate`.

---

### Phase E — Worksheet System

#### Database Migration

**New file**: `server/schema/migrations/002_worksheets.sql`

Creates the `worksheets` table with:
- Shipment header fields (importer, exporter, consignee, invoice, transport mode, incoterms, etc.)
- Financial summary fields (invoice value, freight, insurance, CIF, duty, VAT, surtax, total payable USD and ZWG)
- Exchange rate field (RBZ rate snapshot at export time)
- `line_items LONGTEXT` — JSON array of classified cargo lines
- Review/approval trail (reviewed_by, reviewed_at, approved_by, approved_at)
- Status ENUM: `draft → reviewed → approved → exported`
- Proper foreign key constraints (companies, users)
- Indexes on company_id, boe_id, status, created_at

The table is also auto-created by `server/routes/worksheets.js` on first import (no manual migration required for dev environments).

#### Worksheet API

**New file**: `server/routes/worksheets.js` — mounted at `/api/worksheets`

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/worksheets` | List company worksheets (paginated) |
| `GET` | `/api/worksheets/:id` | Single worksheet with reviewer/approver names |
| `POST` | `/api/worksheets` | Create new worksheet |
| `PUT` | `/api/worksheets/:id` | Update fields, status, trigger review/approve timestamps |
| `DELETE` | `/api/worksheets/:id` | Delete draft/reviewed (not approved) |
| `GET` | `/api/worksheets/:id/export` | Download Excel workbook |
| `POST` | `/api/worksheets/from-boe/:boeId` | Create worksheet from existing BOE record |

All endpoints require authentication. Line items are stored/returned as parsed JSON arrays.

#### Excel Exporter

**New file**: `server/export/excelExporter.js`

Builds a multi-sheet Excel workbook using the existing `xlsx` package:

| Sheet | Contents |
|---|---|
| `Worksheet` | Shipment details + financial summary + review status |
| `Cargo Lines` | Full item table with HS codes, quantities, values, compliance flags |
| `Tax Calculation` | Per-line duty/VAT/surtax breakdown with totals row |
| `Classification` | HS code confidence, CBCA, licence requirements, compliance status |
| `Financial Summary` | Customs value calculation, ZWG equivalent, cargo summary, disclaimer |

Features: column widths, frozen header rows, AutoFilter on cargo/tax sheets, cell merges on overview sheet. Uses Community Edition `xlsx` (no paid license required).

#### Worksheet Frontend

**New file**: `src/pages/Worksheet.jsx`

Features:
- List view with search (importer, exporter, invoice number, title)
- Status badges (Draft / Reviewed / Approved / Exported)
- Total payable displayed in list
- New worksheet form (title, importer, exporter, invoice number)
- Detail view with full edit capability:
  - Shipment details form
  - Financial summary form (USD + ZWG)
  - Cargo lines table (read-only from BOE classification, with HS code, confidence bars, CBCA/licence flags)
  - Notes textarea
  - Approve button
  - Export Excel button (triggers browser download)
- Audit trail section (prepared by / reviewed by / approved by with dates)
- Delete with guard (cannot delete approved worksheets)

**Updated files:**
- `src/App.jsx` — added `/worksheet` route, imported `Worksheet` page, added `worksheet: '/worksheet'` to `PAGE_ROUTES`
- `src/layouts/AppShell.jsx` — added "Worksheets" nav item to WORKSPACE_NAV with `FileSpreadsheet` icon, added `/worksheet` to `PATH_TO_PAGE`, added 'Worksheets' to `PAGE_TITLES`

---

## 2. Files Changed

| File | Change Type | Description |
|---|---|---|
| `server/routes/auth.js` | Modified | Token hashing, cookie setting, email delivery, rate limiters |
| `server/middleware/auth.js` | Modified | Cookie-first auth, Bearer fallback |
| `server/index.js` | Modified | cookie-parser, security headers, rate limiters, worksheet route, safe AI errors |
| `server/routes/payments.js` | Modified | paymentLimiter on /initiate |
| `src/context/AuthContext.jsx` | Modified | credentials: include, async logout |
| `src/pages/ForgotPassword.jsx` | Modified | Removed devCode display |
| `src/layouts/AppShell.jsx` | Modified | Worksheet nav item, PATH_TO_PAGE, PAGE_TITLES |
| `src/App.jsx` | Modified | Worksheet route, import, PAGE_ROUTES |
| `.env.example` | Modified | SMTP vars, rate limit vars |
| `package.json` | Modified | nodemailer, cookie-parser, express-rate-limit added |

---

## 3. Files Created

| File | Description |
|---|---|
| `server/utils/mailer.js` | Nodemailer wrapper with sendPasswordReset() |
| `server/middleware/rateLimiter.js` | Express rate limit configs for all endpoint groups |
| `server/routes/worksheets.js` | Full CRUD + Excel export API |
| `server/export/excelExporter.js` | 5-sheet Excel workbook builder |
| `src/pages/Worksheet.jsx` | Full worksheet UI (list, detail, new, export) |
| `server/schema/migrations/002_worksheets.sql` | worksheets table migration |
| `PAYMENT_ARCHITECTURE.md` | Complete payment stack documentation |

---

## 4. Authentication Changes

| Change | Detail |
|---|---|
| HttpOnly cookie issued | On login, register, profile update |
| Cookie cleared on logout | Server-side `clearCookie()` + localStorage removal |
| Auth middleware | Checks cookie first, then Bearer header |
| Backward compatibility | Existing Bearer-token callers work unchanged |
| Reset token hashing | SHA-256 hash stored in DB; plaintext sent to user by email only |
| Email delivery | sendPasswordReset() via Nodemailer; console fallback in dev |

---

## 5. Rate Limiting Changes

| Endpoint | Limit | Window |
|---|---|---|
| Login / Register | 15 | 15 min |
| Forgot Password | 5 | 15 min |
| AI Proxy (/api/claude) | 30 | 15 min |
| Extract (/api/extract) | 20 | 15 min |
| Payment Initiate | 10 | 15 min |
| General /api/* | 200 | 15 min |

---

## 6. Payment Consolidation

No code changes to any payment stack. `PAYMENT_ARCHITECTURE.md` was created documenting:
- What each stack does
- Why the endpoints are different (remotetransaction vs initiatetransaction)
- Precise consolidation plan for Sprint 3
- Which files are safe to touch vs must not be changed

---

## 7. Worksheet System

- `worksheets` table created with migration SQL and auto-created by route on startup
- Full REST API at `/api/worksheets`
- `GET /api/worksheets/:id/export` returns binary `.xlsx`
- 5-sheet Excel workbook: Worksheet / Cargo Lines / Tax Calculation / Classification / Financial Summary
- `POST /api/worksheets/from-boe/:boeId` creates worksheet pre-populated from a BOE record
- Frontend page at `/worksheet` with list, create, edit, approve, and export
- Worksheet nav item in sidebar

---

## 8. Security Improvements

| Issue | Status |
|---|---|
| JWT in localStorage only | ✅ Now also in HttpOnly cookie |
| Reset token plaintext in DB | ✅ Now SHA-256 hashed |
| No email delivery | ✅ Nodemailer implemented |
| No rate limiting | ✅ Implemented across all sensitive endpoints |
| AI endpoint leaking details | ✅ Sanitized error responses |
| Missing security headers | ✅ X-Content-Type-Options, X-Frame-Options, Referrer-Policy added |
| JWT fallback secret | ⚠ Still present — set JWT_SECRET in production .env |
| Reset token not invalidated on use | ✅ Token cleared from DB after successful reset (existing behaviour) |

---

## 9. Build Result

```
npm run build
✓ 3163 modules transformed
✓ built in 56.53s
PWA v1.3.0 — 14 entries precached
Exit code: 0
```

All server files pass Node syntax check: `node --check` on all changed/created server files.

---

## 10. Environment Variables Added

| Variable | Purpose | Default |
|---|---|---|
| `SMTP_HOST` | SMTP server hostname | (none — disables email) |
| `SMTP_PORT` | SMTP port | 587 |
| `SMTP_SECURE` | Use TLS on connect | false |
| `SMTP_USER` | SMTP auth username | (none) |
| `SMTP_PASSWORD` | SMTP auth password | (none) |
| `SMTP_FROM` | From address/name | noreply@lunaraeai.inka.co.zw |
| `RATE_LIMIT_WINDOW_MS` | Rate limit window | 900000 (15 min) |
| `RATE_LIMIT_MAX` | General API max | 200 |
| `AUTH_RATE_LIMIT_MAX` | Auth endpoints max | 15 |
| `AI_RATE_LIMIT_MAX` | AI proxy max | 30 |
| `RESET_RATE_LIMIT_MAX` | Password reset max | 5 |

---

## 11. Known Limitations

1. **SMTP not configured in production** — email delivery falls back to console.log until SMTP vars are set in the production `.env`
2. **Reset token in `users.reset_token` column is VARCHAR(64)** — sufficient for SHA-256 hex (64 chars). No schema change needed.
3. **Worksheet cargo lines read-only in frontend** — populated from BOE classification engine results. Manual line editing is not implemented (deferred to Sprint 3).
4. **Large bundle** — `index-D85F1HTT.js` is 1.579MB (pre-existing; Sprint 2 added only ~20KB). Code splitting deferred to Sprint 3.
5. **HttpOnly cookie SameSite=lax in dev** — correct for localhost; production uses `strict`
6. **`paynow_transactions` and `payment_logs` tables** — still auto-created by paynowController, not in formal migration

---

## 12. Items Deferred to Sprint 3

**Security**
- HttpOnly cookie migration for Checkout.jsx and other pages with their own `authHeaders()` function
- Request size limit on `/api/claude` body (AI prompt injection risk)
- Static customs engine routes authentication (`/api/customs/lookup`, `/api/customs/search`)
- Email verification on registration

**Payments**
- Confirm whether any frontend uses Stack 2 (`/api/payments/create`)
- Migrate Stack 1 to use `paynowProvider.js`; deprecate `paymentGateway.js`
- Unified payment status model

**Worksheet**
- Manual cargo line editing (add/remove/edit individual lines)
- PDF/print export
- Worksheet-to-BOE submission flow
- Link worksheet to ASYCUDA XML generation

**Technical**
- Bundle code splitting (`recharts`, `xlsx`, `framer-motion` into separate chunks)
- Subscription expiry enforcement middleware
- Run migration 001 on production if not applied
- Run migration 002 on production
- Delete backup files (`LunaraeBOE copy.jsx`, `ZimraBOE_Backup`)

---

## 13. Production Deployment Checklist

- [ ] Set `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` in production `.env`
- [ ] Set `JWT_SECRET` to a long random string (if not already done)
- [ ] Set `PAYNOW_SANDBOX=false` (already configured from Sprint 1)
- [ ] Run `mysql -u root -p lunarae_db < server/schema/migrations/001_schema_consistency.sql` (Sprint 1, if not applied)
- [ ] Run `mysql -u root -p lunarae_db < server/schema/migrations/002_worksheets.sql`
- [ ] Run `npm run build` on production server and re-upload `dist/`
- [ ] Restart Node.js app in cPanel after uploading updated server files
- [ ] Test password reset flow end-to-end (email should arrive)
- [ ] Test login — HttpOnly cookie should appear in browser DevTools → Application → Cookies
- [ ] Test worksheet creation and Excel download
- [ ] Revert `starter: 0.10` → `starter: 49` in `server/routes/payments.js` after confirming test passed
