'use strict'
/**
 * Boots the REAL server (index.js) against a TEST database and checks the
 * platform wiring end-to-end: webhook mounted before express.json (raw-body
 * signatures), public tracking, auth on the org API, health.
 * Runs only when LUNARAE_TEST_DB_NAME contains "test" (see sqlRepo.integration.test.js).
 */
const crypto = require('crypto')
const { spawn } = require('child_process')
const path = require('path')
const name = process.env.LUNARAE_TEST_DB_NAME || ''
if (!/test/i.test(name)) { console.log('SKIPPED: set LUNARAE_TEST_DB_NAME (must contain "test")'); process.exit(0) }

let passed = 0, failed = 0
const check = (c, m) => { if (c) { passed++; console.log('  ✓ ' + m) } else { failed++; console.log('  ✗ ' + m) } }
const PORT = 4600 + Math.floor(Math.random() * 300)
const SECRET = 'smoke-app-secret-' + crypto.randomBytes(6).toString('hex')
const VT = 'smoke-verify-' + crypto.randomBytes(6).toString('hex')

;(async () => {
  const child = spawn(process.execPath, ['index.js'], { cwd: path.join(__dirname, '..', '..'), env: { ...process.env,
    PORT: String(PORT), NODE_ENV: 'development', PLATFORM_JOBS: 'off',
    JWT_SECRET: 'smoke-' + crypto.randomBytes(24).toString('hex'),
    DB_HOST: process.env.LUNARAE_TEST_DB_HOST || '127.0.0.1', DB_PORT: process.env.LUNARAE_TEST_DB_PORT || '3306',
    DB_USER: process.env.LUNARAE_TEST_DB_USER || 'root', DB_PASS: process.env.LUNARAE_TEST_DB_PASS || '', DB_NAME: name,
    WHATSAPP_APP_SECRET: SECRET, WHATSAPP_VERIFY_TOKEN: VT, WHATSAPP_MODE: 'mock',
    INTEGRATIONS_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'), OPENROUTER_API_KEY: '' } })
  let log = ''; child.stdout.on('data', d => { log += d }); child.stderr.on('data', d => { log += d })
  const base = `http://127.0.0.1:${PORT}`
  let up = false
  for (let i = 0; i < 60 && !up; i++) { await new Promise(r => setTimeout(r, 500)); try { up = (await fetch(base + '/api/health')).ok } catch {} }
  console.log('\n── Real server smoke test (port ' + PORT + ', db ' + name + ') ──')
  check(up, 'server starts with the platform mounted')
  if (up) {
    const r = await fetch(`${base}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${VT}&hub.challenge=4242`)
    check(r.status === 200 && (await r.text()) === '4242', 'webhook verification challenge answered')
    const payload = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '1' }, messages: [] } }] }] })
    const good = await fetch(`${base}/api/whatsapp/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json',
      'X-Hub-Signature-256': 'sha256=' + crypto.createHmac('sha256', SECRET).update(payload).digest('hex') }, body: payload })
    check(good.status === 200, `correctly signed JSON webhook accepted → raw body reached the verifier (got ${good.status})`)
    const bad = await fetch(`${base}/api/whatsapp/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json',
      'X-Hub-Signature-256': 'sha256=' + crypto.createHmac('sha256', SECRET).update(payload + ' ').digest('hex') }, body: payload })
    check(bad.status === 401, 'mismatched signature rejected')
    check((await fetch(`${base}/api/shipments`)).status === 401, 'org API requires login')
    check((await fetch(`${base}/api/track/${crypto.randomBytes(24).toString('base64url')}`)).status === 404, 'public tracking: unknown token → 404')
    check((await fetch(`${base}/api/v1/shipments/ABC-123`)).status === 401, 'public API requires an API key')
    check((await fetch(`${base}/api/customs/health`)).status === 200, 'existing routes still served (legacy customs health)')
  }
  child.kill()
  if (failed) console.log(log.split('\n').slice(-25).join('\n'))
  console.log(`\n  Server smoke: ${passed} passed, ${failed} failed\n`)
  process.exitCode = failed ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
