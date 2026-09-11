/**
 * Lunarae — Express API Server
 * ────────────────────────────
 * Run:  node server/index.js   (or wherever you place this)
 * Port: 4000
 */

// dotenv MUST load before any other require that reads process.env
require('dotenv').config({ path: __dirname + '/../.env' })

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
app.use(express.json({ limit: '20mb' }))

// ── Security headers ──────────────────────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})

// ── General rate limiter (all /api routes) ────────────────────────────────────
app.use('/api', generalLimiter)

app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`)
  next()
})

// ── Auth routes ───────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes)

// ── Company management routes ─────────────────────────────────────────────
app.use('/api/company', companyRoutes)
app.use('/api/invite',  inviteRoutes)
app.use('/api/boes',    boesRoutes)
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
app.use('/api/intelligence/rbz',     rbzRoutes)
app.use('/api/worksheets',           require('./routes/worksheets'))


app.get('/api/onboarding/test', (req, res) => {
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
app.post('/api/claude', aiLimiter, verifyToken, async (req, res) => {
  try {
    console.log('Forwarding request to OpenRouter…')

    const response = await axios.post(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        model: 'openrouter/auto',
        messages: [
          { role: 'system', content: req.body.system },
          ...req.body.messages
        ],
        temperature: 0.1,
        max_tokens:  12000
      },
      {
        headers: {
          'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
          'Content-Type':  'application/json',
          'HTTP-Referer':  process.env.SITE_URL || 'https://lunaraeai.inka.co.zw',
          'X-Title':       'Lunarae'
        },
        timeout: 120000
      }
    )

    const content = response.data.choices[0].message.content
    console.log('OpenRouter response received ✓')

    // Return in Anthropic-compatible shape so the frontend works unchanged
    return res.json({ content: [{ text: content }] })

  } catch (err) {
    // Log full detail server-side; never expose API keys or provider internals to client
    console.error('OpenRouter error:', err.response?.status, err.message)
    const status = err.response?.status || 500
    const safeMsg = status === 429
      ? 'AI service is temporarily busy — please try again in a moment'
      : status >= 400 && status < 500
        ? 'AI request failed — check your input and try again'
        : 'AI service unavailable — please try again'
    return res.status(status >= 500 ? 502 : status).json({ error: safeMsg })
  }
})

// ── Static frontend (production) ──────────────────────────────────────────
// When NODE_ENV=production and there is no upstream Nginx handling static
// files, Express serves the compiled Vite output from dist/.
// If Nginx already proxies only /api/* to this server, this block is never
// reached for real asset requests — it safely falls through.
if (process.env.NODE_ENV === 'production') {
  const distDir = path.join(__dirname, '../dist')
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir))
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  }
} else {
  // Dev: 404 JSON for unmatched routes (Vite dev server handles frontend)
  app.use('*', (req, res) => {
    res.status(404).json({ error: `Route ${req.originalUrl} not found` })
  })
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
  if (!process.env.JWT_SECRET) {
    if (process.env.NODE_ENV === 'production') {
      console.error('\n✗  FATAL: JWT_SECRET is not set. Production cannot start without it.\n')
      process.exit(1)
    }
    console.warn('\n⚠  WARNING: JWT_SECRET not set — using development placeholder. DO NOT use in production.\n')
  }
  console.log(`   Health:  GET  http://localhost:${PORT}/api/health`)
  console.log(`   Extract: POST http://localhost:${PORT}/api/extract`)
  console.log(`   Claude:  POST http://localhost:${PORT}/api/claude\n`)
})