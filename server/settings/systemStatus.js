'use strict'
/**
 * Read-only health view for Admin → System Settings. Reports WHETHER things are configured —
 * never the value of a key, password or secret. Makes no calls to outside services
 * (OpenRouter credit, Paynow, SMTP login are not tested from here).
 */
const has = v => typeof v === 'string' && v.trim().length > 0

async function systemStatus({ db, env = process.env, runner, startedAt = Date.now() - process.uptime() * 1000 } = {}) {
  const items = []
  const add = (group, name, state, detail) => items.push({ group, name, state, detail })   // state: ok | warn | off

  // Database + migrations
  try {
    await db.query('SELECT 1')
    add('Database', 'Database connection', 'ok', 'Connected')
    try {
      const st = await (runner || require('../migrations/runner')).status(db)
      const pending = st.filter(m => !m.applied)
      const changed = st.filter(m => m.checksum_changed)
      add('Database', 'Migrations', pending.length ? 'warn' : 'ok',
        pending.length ? `${pending.length} not applied: ${pending.map(m => m.id).join(', ')}` : `All ${st.length} applied`)
      if (changed.length) add('Database', 'Migration files changed after applying', 'warn', changed.map(m => m.id).join(', '))
    } catch { add('Database', 'Migrations', 'warn', 'Could not read the migration ledger') }
  } catch { add('Database', 'Database connection', 'warn', 'Not connected') }

  // Services (configured yes/no only)
  const smtp = has(env.SMTP_HOST) && has(env.SMTP_USER) && (has(env.SMTP_PASSWORD) || has(env.SMTP_PASS))
  add('Services', 'Email (SMTP)', smtp ? 'ok' : 'off', smtp ? 'Configured' : 'Not configured — welcome and campaign emails will not send')
  add('Services', 'AI (OpenRouter)', has(env.OPENROUTER_API_KEY) ? 'ok' : 'off',
    has(env.OPENROUTER_API_KEY) ? 'Key is set (credit is not checked here)' : 'No key — classification help, translation and supplier lookups are off')
  const paynowLive = has(env.PAYNOW_INTEGRATION_ID) && env.PAYNOW_SANDBOX === 'false'
  add('Services', 'Paynow payments', paynowLive ? 'ok' : 'warn', paynowLive ? 'Live' : 'Test / mock mode — real payments are not taken')
  add('Services', 'Google sign-in', has(env.GOOGLE_CLIENT_ID) ? 'ok' : 'off', has(env.GOOGLE_CLIENT_ID) ? 'Configured' : 'Not configured')
  add('Services', 'WhatsApp', env.WHATSAPP_MODE === 'live' ? 'ok' : 'off', `Mode: ${env.WHATSAPP_MODE || 'off'}`)

  // Security basics
  const prod = env.NODE_ENV === 'production'
  add('Security', 'Environment', prod ? 'ok' : 'warn', prod ? 'production' : `${env.NODE_ENV || 'not set'} (not production)`)
  add('Security', 'Login secret strength', (env.JWT_SECRET || '').length >= 32 ? 'ok' : 'warn',
    (env.JWT_SECRET || '').length >= 32 ? 'Long enough' : 'Shorter than 32 characters — set a long random JWT_SECRET')
  add('Security', 'Allowed web origins (CORS)', has(env.CORS_ORIGINS) ? 'ok' : 'warn', has(env.CORS_ORIGINS) ? 'Set' : 'Not set — using the built-in list')

  // Limits (plain numbers, not secrets)
  const num = (v, d) => (has(v) ? v : d)
  add('Limits', 'API rate limit', 'ok', `${num(env.RATE_LIMIT_MAX, 'default')} requests per ${num(env.RATE_LIMIT_WINDOW_MS, 'default')} ms`)
  add('Limits', 'Upload size', 'ok', `${num(env.MAX_UPLOAD_SIZE_MB, 'default')} MB`)
  add('Limits', 'Invoice extraction rate limit', 'ok', `${num(env.INVOICE_EXTRACT_RATE_LIMIT_MAX, 'default')} per window`)

  return {
    items,
    server: { node: process.version, uptime_seconds: Math.round((Date.now() - startedAt) / 1000), site_url: env.SITE_URL || env.APP_URL || null },
  }
}

module.exports = { systemStatus }
