'use strict'
/**
 * Express 4 / Express 5 compatibility of the catch-all handlers in index.js.
 * Runs the SPA fallback and JSON 404 against BOTH installed Express versions.
 * Run: node tests/security/expressCompat.test.js   (from server/)
 */
const H = require('./_harness')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spaFallback, jsonNotFound } = require(H.R('utils', 'spaFallback.js'))

const versions = [
  ['Express 4 (server/node_modules)', H.R('node_modules', 'express')],
  ['Express 5 (root node_modules)',   path.join(H.R(), '..', 'node_modules', 'express')],
]

;(async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'lunarae-dist-'))
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Lunarae SPA</title>')
  fs.writeFileSync(path.join(dist, 'app.js'), 'console.log(1)')

  H.section('index.js no longer uses wildcard patterns that crash Express 5')
  const src = fs.readFileSync(H.R('index.js'), 'utf8')
  H.check(!/app\.(get|use)\(\s*['"]\*['"]/.test(src), "no app.get('*') / app.use('*') in index.js")

  for (const [label, modPath] of versions) {
    if (!fs.existsSync(modPath)) { H.check(false, `${label}: not installed at ${modPath}`); continue }
    const express = require(modPath)
    H.section(label)
    let app
    try {
      app = express()
      app.get('/api/health', (req, res) => res.json({ ok: true }))
      app.use(express.static(dist))
      app.use(spaFallback(dist))
      H.check(true, 'production handlers register without throwing')
    } catch (e) { H.check(false, `production handlers threw: ${e.message}`); continue }
    const srv = await H.listen(app)
    const g = p => fetch(srv.base + p)
    let r = await g('/dashboard'); H.check(r.status === 200 && /Lunarae SPA/.test(await r.text()), 'browser route /dashboard → index.html')
    r = await g('/app.js');        H.check(r.status === 200 && /console/.test(await r.text()), 'static asset served')
    r = await g('/api/health');    H.check(r.status === 200, 'real API route still works')
    r = await g('/api/nope');      H.check(r.status === 404 && /not found/.test((await r.json()).error), 'unknown /api path → JSON 404 (not index.html)')
    r = await fetch(srv.base + '/whatever', { method: 'POST' }); H.check(r.status === 404, 'non-GET unmatched → 404')
    await srv.close()

    const dev = express(); dev.use(jsonNotFound())
    const s2 = await H.listen(dev)
    r = await fetch(s2.base + '/anything'); H.check(r.status === 404 && (await r.json()).error.includes('/anything'), 'dev JSON 404 handler works')
    await s2.close()
  }
  fs.rmSync(dist, { recursive: true, force: true })
  process.exitCode = H.summary('Express 4/5 compatibility') ? 1 : 0
})().catch(e => { console.error('FATAL', e); process.exitCode = 1 })
