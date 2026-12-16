'use strict'
/**
 * Pre-deployment configuration check. Run ON THE HOST, from the app root, BEFORE restarting:
 *     node server/scripts/preflight.js
 * It reads server/.env (or ./.env) the same way the server does and reports PASS / WARN / FAIL per
 * setting. It NEVER prints a secret value, opens no database connection, and contacts no service.
 * Exit code 1 when anything FAILs, which means the new release would refuse to start or misbehave.
 */
const fs = require('fs'), path = require('path')
const ENV_PATH = [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')].find(p => fs.existsSync(p))
if (ENV_PATH) require('dotenv').config({ path: ENV_PATH })
const env = process.env
const { assessSecret } = require('../config/jwtConfig')

const rows = []
const add = (level, name, msg) => rows.push({ level, name, msg })

add(ENV_PATH ? 'PASS' : 'FAIL', '.env file', ENV_PATH ? `found (${path.relative(process.cwd(), ENV_PATH) || ENV_PATH})` : 'no server/.env or ./.env found')

const jwt = assessSecret(env.JWT_SECRET)
add(jwt ? 'FAIL' : 'PASS', 'JWT_SECRET', jwt ? `${jwt}. The release refuses to start. Changing the secret signs everyone out.` : `OK (${String(env.JWT_SECRET).length} characters; value not shown)`)

const ne = String(env.NODE_ENV || '')
add(ne === 'production' ? 'PASS' : 'WARN', 'NODE_ENV', ne ? `"${ne}"${ne === 'production' ? '' : ': expected "production"'}` : 'unset (treated as production)')
if (String(env.ALLOW_INSECURE_DEV_JWT || '').toLowerCase() === 'true') add('FAIL', 'ALLOW_INSECURE_DEV_JWT', 'must not be true in production')

for (const k of ['DB_HOST', 'DB_USER', 'DB_NAME']) add(env[k] ? 'PASS' : 'FAIL', k, env[k] ? 'set' : 'not set')
add(env.DB_PASS ? 'PASS' : 'WARN', 'DB_PASS', env.DB_PASS ? 'set (value not shown)' : 'empty')

const key = env.INTEGRATIONS_ENCRYPTION_KEY
let keyOk = false
try { keyOk = !!key && Buffer.from(key, 'base64').length === 32 } catch { /* invalid */ }
add(keyOk ? 'PASS' : 'WARN', 'INTEGRATIONS_ENCRYPTION_KEY', keyOk ? 'valid 32-byte key (value not shown). Back it up separately.' :
  key ? 'present but not 32 bytes of base64: WhatsApp/webhook credentials cannot be stored' : 'not set: WhatsApp connection and outbound webhooks stay disabled (everything else works)')

const mode = String(env.WHATSAPP_MODE || 'mock').toLowerCase()
add(mode === 'live' ? 'WARN' : 'PASS', 'WHATSAPP_MODE', mode === 'live' ? 'LIVE: real WhatsApp messages will be sent. Confirm Meta app, templates and opt-ins first.' : 'mock (no real messages are sent)')
if (mode === 'live') for (const k of ['WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN']) add(env[k] ? 'PASS' : 'FAIL', k, env[k] ? 'set (value not shown)' : 'required in live mode')

const cors = String(env.CORS_ORIGINS || '')
add(/ai\.lumora\.co\.zw/.test(cors) ? 'PASS' : 'WARN', 'CORS_ORIGINS', cors ? (/ai\.lumora\.co\.zw/.test(cors) ? 'includes ai.lumora.co.zw' : 'does not include https://ai.lumora.co.zw') : 'not set (code default applies)')

const pay = !!(env.PAYNOW_INTEGRATION_ID && env.PAYNOW_INTEGRATION_KEY)
add(pay ? 'PASS' : 'WARN', 'PAYNOW_INTEGRATION_ID/KEY', pay ? 'set (values not shown)' : 'missing: payments fail closed in production')

const site = String(env.SITE_URL || '')
add(/^https:\/\/ai\.lumora\.co\.zw\/?$/.test(site) ? 'PASS' : 'WARN', 'SITE_URL', site ? (/localhost/.test(site) ? `"${site}": invitation and reset links would point at localhost` : `"${site}"`) : 'not set (defaults to https://ai.lumora.co.zw in production)')

const gid = String(env.GOOGLE_CLIENT_ID || '')
add(/\.apps\.googleusercontent\.com$/.test(gid) ? 'PASS' : 'WARN', 'GOOGLE_CLIENT_ID', gid ? `${gid.slice(0, 12)}… (must match the website's Google client)` : 'not set: Google sign-in will fail')

const smtp = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'].filter(k => !env[k])
add(smtp.length ? 'WARN' : 'PASS', 'SMTP (email)', smtp.length ? `missing ${smtp.join(', ')}: invitations and reset codes won't be emailed` : `${env.SMTP_USER} via ${env.SMTP_HOST}:${env.SMTP_PORT || 587} (password not shown). Test: node server/scripts/test-email.js <address>`)

for (const k of ['USAGE_FAIL_OPEN_MAX_PER_COMPANY_HOUR', 'USAGE_FAIL_OPEN_ALERT_THRESHOLD']) if (env[k]) add('PASS', k, `"${env[k]}"`)

const w = Math.max(...rows.map(r => r.name.length))
for (const r of rows) console.log(`${r.level.padEnd(4)}  ${r.name.padEnd(w)}  ${r.msg}`)
const fails = rows.filter(r => r.level === 'FAIL').length
console.log(`\n${fails ? `${fails} FAIL — fix before deploying.` : 'No blocking problems.'}`)
process.exitCode = fails ? 1 : 0
