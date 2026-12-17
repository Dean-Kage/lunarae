/**
 * Lunarae — Express API Server
 * ────────────────────────────
 * Run:  node server/index.js   (or wherever you place this)
 * Port: 4000
 */

// dotenv MUST load before any other require that reads process.env.
// Production (cPanel) keeps its config in server/.env; local dev uses the
// repo-root .env. Exactly one file is loaded — they are never merged.
const ENV_PATH = require('fs').existsSync(__dirname + '/.env')
  ? __dirname + '/.env'
  : __dirname + '/../.env'
require('dotenv').config({ path: ENV_PATH })
console.info('[ENV] loaded', require('path').relative(require('path').join(__dirname, '..'), ENV_PATH))
if (ENV_PATH === __dirname + '/.env' && require('fs').existsSync(__dirname + '/../.env')) {
  console.warn('[ENV] both server/.env and .env exist — using server/.env, root .env is IGNORED')
}
// Refuse to start with a missing/weak JWT secret (never falls back silently).
require('./config/jwtConfig').assertJwtConfigOrExit()

const express      = require('express')
const cors         = require('cors')
const axios        = require('axios')
const multer       = require('multer')
const fs           = require('fs')
const path         = require('path')
const cookieParser = require('cookie-parser')
const { aiLimiter, extractLimiter, paymentLimiter, generalLimiter } = require('./middleware/rateLimiter')
// pdf-parse and mammoth are lazy-loaded inside /api/extract to reduce startup memory
const authRoutes    = require('./routes/auth')
const companyRoutes = require('./routes/company')
const inviteRoutes  = require('./routes/invite')
const boesRoutes    = require('./routes/boes')
const adminRoutes        = require('./routes/admin')
const subscriptionRoutes = require('./routes/subscription')
const paymentRoutes      = require('./routes/payments')
const billingRoutes      = require('./payments/billingRoutes')
const paynowRoutes       = require('./payments/paynowRoutes')
const customsRoutes      = require('./customs-engine/routes/customs')
const reviewRoutes       = require('./customs/review/reviewRoutes')
const evaluateRoutes     = require('./customs/evaluateRoutes')
const shadowRoutes       = require('./customs/shadow/shadowRoutes')
const onboardingRoutes   = require('./onboarding/onboardingRoutes')
const auditRoutes        = require('./audit/auditRoutes')
const reportingRoutes    = require('./reporting/reportingRoutes')
const processingRoutes      = require('./processing/processingRoutes')
const intelligenceRoutes    = require('./customs/intelligence/intelligenceRoutes')
const rbzRoutes             = require('./intelligence/rbz/rbzRoutes')
const ssoRoutes             = require('./routes/sso')
const { cleanupFile }       = require('./utils/cleanupFile')

const app  = express()
const PORT = process.env.PORT || 4000

// ── Multer – temp upload folder ───────────────────────────────────────────
const MAX_UPLOAD_BYTES = parseInt(process.env.MAX_UPLOAD_SIZE_MB || '20') * 1024 * 1024
const ALLOWED_MIMETYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain', 'text/csv', 'application/xml', 'text/xml',
])
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.csv', '.xml'])
const upload = multer({
  dest: path.join(__dirname, '../uploads/'),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase()
    if (ALLOWED_MIMETYPES.has(file.mimetype) || ALLOWED_EXTENSIONS.has(ext)) return cb(null, true)
    cb(new Error(`Unsupported file type: ${file.mimetype}`))
  },
})
function uploadMiddleware(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `File too large. Maximum: ${Math.round(MAX_UPLOAD_BYTES / 1048576)} MB` })
    if (err) return res.status(400).json({ error: err.message || 'File upload rejected' })
    next()
  })
}

// ── CORS ─────────────────────────────────────────────────────────────────
// CORS_ORIGINS in .env (comma-separated) controls allowed origins.
// Production must set: CORS_ORIGINS=https://lunaraeai.inka.co.zw
const CORS_ORIGINS = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map(s => s.trim())
  : ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:4173']

app.use(cors({
  origin: CORS_ORIGINS,
  credentials: true,
}))
app.use(cookieParser())

// ── WhatsApp Business + logistics platform (server/platform/index.js) ─────────
// Requires migration 0006 (server/migrations). Meta webhooks need the RAW body
// for signature verification, so the webhook is mounted before express.json.
const platform = require('./platform').createPlatform({
  repo:        require('./platform/sqlRepo').createSqlRepo(require('./db')),
  verify:      require('./middleware/auth'),
  requireRole: require('./middleware/requireRole'),
  companyName: async (id) => {
    try { const [[c]] = await require('./db').query('SELECT company_name FROM companies WHERE id = ?', [id]); return (c && c.company_name) || 'your clearing agent' }
    catch { return 'your clearing agent' }
  },
})
app.locals.platform = platform   // lets routes/boes.js link a saved BOE to its shipment file
app.use('/api/whatsapp/webhook', platform.webhookRouter)

app.use(express.json({ limit: '20mb' }))

// ── Security headers ──────────────────────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
  // HSTS only when the request reached us over HTTPS (header set by the hosting proxy).
  // A spoofed header only affects the spoofing client, so trust proxy is not needed here.
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains')
  }
  next()
})

// ── General rate limiter (all /api routes) ────────────────────────────────────
app.use('/api', generalLimiter)

app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`)
  next()
})

// ── Auth routes ───────────────────────────────────────────────────────────
app.use('/api/auth',     authRoutes)
app.use('/api/auth/sso', ssoRoutes)

// ── Company management routes ─────────────────────────────────────────────
app.use('/api/company', companyRoutes)
app.use('/api/invite',  inviteRoutes)
app.use('/api/boes',    boesRoutes)
// Admin-managed public website content (migration 0007). Mounted before /api/admin.
const siteContent = require('./siteContent/routes').createSiteContentRouters({
  db: require('./db'), verify: require('./middleware/auth'), requireRole: require('./middleware/requireRole'),
})
app.use('/api/site-content',       siteContent.publicRouter)
app.use('/api/admin/site-content', siteContent.adminRouter)
// ASYCUDA taxation-line codes (stored in site_content, never public)
const asycudaTaxCodes = require('./export/asycudaTaxCodes').createTaxCodeRouters({
  db: require('./db'), verify: require('./middleware/auth'), requireRole: require('./middleware/requireRole'),
})
app.use('/api/process/asycuda-tax-codes', asycudaTaxCodes.userRouter)
app.use('/api/admin/asycuda-tax-codes',   asycudaTaxCodes.adminRouter)
// Learning engine: precedents from past declarations (migration 0012), super_admin only
app.use('/api/admin/learning-engine', require('./learning/routes').createLearningRouter({
  verify: require('./middleware/auth'), requireRole: require('./middleware/requireRole'),
}))
// Welcome outreach: gift banner (any user) + Admin → Welcome messages (super_admin); migration 0013
const welcomeRouters = require('./welcome/routes').createWelcomeRouters({
  db: require('./db'), verify: require('./middleware/auth'), requireRole: require('./middleware/requireRole'),
})
app.use('/api/welcome',       welcomeRouters.userRouter)
app.use('/api/admin/welcome', welcomeRouters.adminRouter)
// Email campaigns: feature announcements (super_admin sends; signed unsubscribe link); migration 0014
const campaignRouters = require('./campaigns/routes').createCampaignRouters({
  db: require('./db'), verify: require('./middleware/auth'), requireRole: require('./middleware/requireRole'),
})
app.use('/api/email',           campaignRouters.publicRouter)
app.use('/api/admin/campaigns', campaignRouters.adminRouter)
// System settings: announcement banner, sign-ups on/off, supplier lookup limits + read-only health; migration 0017
const settingsRouters = require('./settings/routes').createSettingsRouters({
  db: require('./db'), verify: require('./middleware/auth'), requireRole: require('./middleware/requireRole'),
  settings: require('./settings/settingsService').sharedSettings(),
})
app.use('/api/settings',       settingsRouters.publicRouter)
app.use('/api/admin/settings', settingsRouters.adminRouter)
// Duty payment tracker (ZIMRA Public Notice 72 of 2026 — pay within 7 days of assessment); migration 0018
app.use('/api/duty-tracker', require('./duty/routes').createDutyTrackerRouter({
  db: require('./db'), verify: require('./middleware/auth'),
}))
if (process.env.PLATFORM_JOBS !== 'off' && process.env.DUTY_REMINDERS !== 'off') {
  require('./duty/reminders').startDutyReminders({ db: require('./db'), mailer: require('./utils/mailer') })
}
// Usage-limit fail-open monitoring (see middleware/usageFailOpenMonitor.js)
app.get('/api/admin/usage-fail-open', require('./middleware/auth'), require('./middleware/requireRole')('super_admin'),
  (req, res) => res.json(require('./middleware/usageFailOpenMonitor').monitor.stats()))
app.use('/api/admin',        adminRoutes)
app.use('/api/subscription', subscriptionRoutes)
app.use('/api/payments/paynow', paynowRoutes)  // General-purpose Paynow: /initiate, /result, /status/:ref
app.use('/api/payments',    billingRoutes)   // Stage 5B: /create, /verify, /paynow/*
app.use('/api/payments',    paymentRoutes)   // existing: /invoice, /initiate, /status/:id, /webhook, /history
app.use('/api/customs/evaluate', evaluateRoutes)
app.use('/api/customs/review',  reviewRoutes)
app.use('/api/customs/shadow',  shadowRoutes)
app.use('/api/customs',         customsRoutes)
app.use('/api/onboarding',      onboardingRoutes)
app.use('/api/audit',           auditRoutes)
app.use('/api/reporting',       reportingRoutes)
app.use('/api/process',              processingRoutes)
app.use('/api/customs/intelligence', intelligenceRoutes)
app.use('/api/invoice',              require('./invoice/invoiceRoutes'))
app.use('/api/track',                platform.trackingRouter)    // public shipment tracking links
app.use('/api/drive',                platform.driverRouter)      // driver trip links (no login)
app.use('/api/v1',                   platform.publicApiRouter)   // organisation API keys
// Supplier "Look up online" (web search + AI summary, business info only); migration 0016
app.use('/api/suppliers', require('./suppliers/routes').createSupplierLookupRouter({
  db: require('./db'), verify: require('./middleware/auth'), limiter: aiLimiter,
  settings: require('./settings/settingsService').sharedSettings(),
}))
app.use('/api',                      platform.apiRouter)         // /whatsapp, /shipments, /integrations
if (process.env.PLATFORM_JOBS !== 'off') platform.startBackgroundJobs()
app.use('/api/intelligence/rbz',     rbzRoutes)
app.use('/api/worksheets',           require('./routes/worksheets'))


app.get('/api/onboarding/test', (req, res) => {
  if (!['development', 'test'].includes(process.env.NODE_ENV)) return res.status(404).json({ error: 'Not found' })
  res.json({
    success: true
  })
})

// ── Health check ──────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Lunarae API Server',
    version: '2.0.0',
    openrouter_key_set: !!process.env.OPENROUTER_API_KEY,
  })
})

// ── File extraction endpoint (auth + rate limit required) ─────────────────
const verifyToken = require('./middleware/auth')
app.post('/api/extract', extractLimiter, verifyToken, uploadMiddleware, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' })
  }

  const { mimetype, path: filePath, originalname } = req.file
  let text = ''

  try {

    if (mimetype === 'application/pdf') {
      // ── PDF ──────────────────────────────────────────────────────────
      const pdfParse = require('pdf-parse')
      const dataBuffer = fs.readFileSync(filePath)
      const data = await pdfParse(dataBuffer)
      text = data.text

    } else if (
      mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      originalname.toLowerCase().endsWith('.docx')
    ) {
      // ── Word .docx ────────────────────────────────────────────────────
      const mammoth = require('mammoth')
      const result  = await mammoth.extractRawText({ path: filePath })
      text = result.value

    } else if (
      mimetype === 'text/plain'    ||
      mimetype === 'text/csv'      ||
      mimetype === 'application/xml' ||
      mimetype === 'text/xml'      ||
      originalname.toLowerCase().endsWith('.txt')  ||
      originalname.toLowerCase().endsWith('.csv')  ||
      originalname.toLowerCase().endsWith('.xml')
    ) {
      // ── Plain text / CSV / XML ────────────────────────────────────────
      text = fs.readFileSync(filePath, 'utf8')

    } else {
      // ── Unsupported type ──────────────────────────────────────────────
      // Cleanup after multer has fully written the file (stream is already closed)
      await cleanupFile(filePath)
      return res.json({
        text: '',
        warning: `File type "${mimetype}" is not supported. Supported: PDF, DOCX, TXT, CSV, XML. Please paste the text manually.`
      })
    }

    // All extractors have completed — safe to remove temp file
    await cleanupFile(filePath)

    // Sanity check – did we actually get text?
    if (!text || text.trim().length < 10) {
      return res.json({
        text: '',
        warning: 'Could not extract readable text. The file may be a scanned image PDF. Please paste the invoice text manually.'
      })
    }

    console.log(`Extracted ${text.length} chars from ${originalname}`)
    return res.json({ text: text.trim(), filename: originalname })

  } catch (err) {
    // Extraction failed — clean up but do not let cleanup failure mask the real error
    await cleanupFile(filePath)
    console.error('Extraction error:', err.message)
    return res.status(500).json({ error: 'Failed to extract text: ' + err.message })
  }
})

// ── Claude / OpenRouter proxy (auth + rate limit required) ───────────────
// Restricted AI proxy (super_admin, server-controlled prompt, bounded usage) — see routes/aiProxy.js
app.use('/api/claude', require('./routes/aiProxy'))

// ── Static frontend (production) ──────────────────────────────────────────
// When NODE_ENV=production and there is no upstream Nginx handling static
// files, Express serves the compiled Vite output from dist/.
// If Nginx already proxies only /api/* to this server, this block is never
// reached for real asset requests — it safely falls through.
if (process.env.NODE_ENV === 'production') {
  const distDir = path.join(__dirname, '../dist')
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir))
    // Path-less catch-all: works on Express 4 and 5 (a bare star path crashes Express 5).
    app.use(require('./utils/spaFallback').spaFallback(distDir))
  }
} else {
  // Dev: 404 JSON for unmatched routes (Vite dev server handles frontend)
  app.use(require('./utils/spaFallback').jsonNotFound())
}

// ── Auto-create tables ────────────────────────────────────────────────────────
const db = require('./db')
const { runSqlFile, runIntelligenceInstall, verifySelfHeal } = require('./customs/intelligence/installer')
const { init: initFinancialIntelligence } = require('./intelligence/syncEngine')
const { ensureTable: initPaynow }         = require('./payments/paynowController')

;(async () => {
  await runSqlFile(path.join(__dirname, 'processing/schema.sql'), 'Processing')
  await runIntelligenceInstall()
  await verifySelfHeal()
  await initFinancialIntelligence()
  await initPaynow()
})()

// ── Start ─────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n⚖  Lunarae API server running on http://localhost:${PORT}`)
  console.log(`   OpenRouter key: ${process.env.OPENROUTER_API_KEY ? '✓ loaded' : '✗ MISSING – check .env'}`)
  console.log(`   Health:  GET  http://localhost:${PORT}/api/health`)
  console.log(`   Extract: POST http://localhost:${PORT}/api/extract`)
  console.log(`   Claude:  POST http://localhost:${PORT}/api/claude\n`)
})