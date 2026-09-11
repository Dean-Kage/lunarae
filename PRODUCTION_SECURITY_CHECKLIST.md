# Production Security Checklist
**Lunarae Customs Intelligence Platform**
**Sprint 2.1 — Updated 2026-08-24**

Complete every item before deploying to production. Items marked BLOCKER will cause
silent failures or security vulnerabilities if skipped.

---

## Environment Variables

| Variable | Required | Severity | Notes |
|---|---|---|---|
| `JWT_SECRET` | YES | **BLOCKER** | Min 64 random chars. Generate: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`. Missing → server refuses to start in production |
| `DB_PASS` | YES | **BLOCKER** | Database password |
| `SMTP_HOST` | YES | HIGH | Without this, password reset emails go to server console only |
| `SMTP_PORT` | YES | HIGH | Typically 587 (STARTTLS) or 465 (SSL) |
| `SMTP_USER` | YES | HIGH | SMTP authentication username |
| `SMTP_PASSWORD` | YES | HIGH | SMTP authentication password |
| `SMTP_FROM` | YES | HIGH | `"Lunarae AI" <noreply@yourdomain.com>` |
| `CORS_ORIGINS` | YES | HIGH | `https://lunaraeai.inka.co.zw` — without this, all origins allowed |
| `OPENROUTER_API_KEY` | YES | MEDIUM | AI classification fails without it |
| `PAYNOW_INTEGRATION_ID` | YES | MEDIUM | Mock mode without it |
| `PAYNOW_INTEGRATION_KEY` | YES | MEDIUM | Mock mode without it |
| `PAYNOW_SANDBOX` | YES | MEDIUM | Set `false` for live payments |
| `PAYNOW_RETURN_URL` | YES | MEDIUM | `https://yourdomain.com/payment/success` |
| `PAYNOW_RESULT_URL` | YES | MEDIUM | `https://yourdomain.com/api/payments/webhook` |
| `APP_URL` | YES | LOW | Used for Paynow callback URLs |
| `MAX_UPLOAD_SIZE_MB` | NO | LOW | Defaults to 20 MB. Increase if large PDFs are expected. |
| `NODE_ENV` | YES | MEDIUM | Set to `production` — enables secure cookies, fatal JWT check |

---

## Database Migrations

Run these before restarting the server for the first time after any sprint:

```bash
mysql -u root -p lunarae_db < server/schema/migrations/001_schema_consistency.sql
mysql -u root -p lunarae_db < server/schema/migrations/002_worksheets.sql
```

Both migrations use `IF NOT EXISTS` / `MODIFY COLUMN` — safe to re-run if already applied.

**NEVER use DROP TABLE or DELETE on production data.**

---

## Deployment Steps

1. Upload all server files (`server/`, `package.json`, `.env`)
2. `npm install --production` on the server (if dependencies changed)
3. Run database migrations (above)
4. `npm run build` → upload `dist/` to cPanel public directory
5. Restart Node.js app in cPanel
6. Verify with smoke tests below

---

## Smoke Tests

Run these after every production deployment:

### Authentication
- [ ] Login with valid credentials → `lunarae_token` HttpOnly cookie appears in DevTools → Application → Cookies
- [ ] Cookie has `Secure`, `HttpOnly`, `SameSite=Strict` flags
- [ ] Login with wrong password → error message, no cookie set
- [ ] After logout, cookie is cleared; navigating to protected route redirects to login
- [ ] Password reset: enter email → check inbox → 6-char code → reset succeeds

### File Upload
- [ ] Upload a valid PDF → text extracted successfully
- [ ] Upload a 25 MB file → HTTP 413 response (file too large)
- [ ] Upload an `.exe` or `.jpg` (not in allowed list) → HTTP 400 response (rejected type)

### Payments
- [ ] `/checkout` loads for authenticated subscriber
- [ ] Payment initiation with valid EcoCash number → processing starts
- [ ] `PLAN_PRICES.starter` confirmed as 49 (not 0.10)
- [ ] Check `/api/payments/webhook` URL is reachable from Paynow servers

### JWT Secret
- [ ] Server started with `JWT_SECRET` set → no warning in logs
- [ ] If you remove `JWT_SECRET` from `.env` and restart with `NODE_ENV=production` → server exits immediately with `FATAL` error

### Rate Limiting
- [ ] Hit `/api/auth/login` 16 times in 15 minutes → 16th request returns HTTP 429
- [ ] Hit `/api/auth/forgot-password` 6 times → 6th returns HTTP 429

---

## Security Headers Check

Use browser DevTools → Network → any `/api/` response headers:

- [ ] `X-Content-Type-Options: nosniff` present
- [ ] `X-Frame-Options: DENY` present
- [ ] `Referrer-Policy: strict-origin-when-cross-origin` present

---

## Things to Never Do in Production

- Never set `JWT_SECRET` to any human-readable or guessable string
- Never commit `.env` to git (`.env` is in `.gitignore`)
- Never run the server without `NODE_ENV=production`
- Never use `PAYNOW_SANDBOX=true` when processing live payments
- Never expose `OPENROUTER_API_KEY` in frontend code
- Never run `DROP TABLE` on production — use migrations only
- Never restart without running migrations first if schema changed

---

## Known Remaining Risks (Sprint 3)

| Risk | Severity | Mitigation Until Fixed |
|---|---|---|
| `/api/customs/lookup`, `/api/customs/search` — unauthenticated | MEDIUM | Exposed read-only lookup data only |
| No request size limit on `/api/claude` | MEDIUM | Rate limiting (30 req/15min) limits abuse surface |
| Bundle 1.577 MB | LOW | gzip compression on cPanel partially mitigates |
| Worksheet cargo lines read-only in UI | LOW | Users can still export and use data |
| Stack 2 billing routes still mounted | LOW | No known frontend caller; collision with Stack 1 possible if paths overlap |
