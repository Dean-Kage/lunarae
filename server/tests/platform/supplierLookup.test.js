'use strict'
/**
 * Supplier "Look up online" (2026-12-17). No network: OpenRouter is replaced by a fake fetch.
 *  - only facts whose source is a page the search returned are kept; others are dropped
 *  - privacy: emails / phone numbers removed; years and model numbers kept
 *  - links: only http(s) (no javascript:), website normalised
 *  - match level: not_found without facts; "likely" downgraded when the country disagrees
 *  - errors: no key → 503; credit/429 → clear messages
 *  - HTTP: company-scoped (another company's supplier → 404), cache, daily limit, confirm fills only empty fields
 * Run: node tests/platform/supplierLookup.test.js   (from server/)
 */
const H = require('../security/_harness')
const L = require('../../suppliers/webLookup')
const express = require('express')
const { check, section } = H

const ENV = { OPENROUTER_API_KEY: 'test-key-not-real', SUPPLIER_LOOKUP_DAILY_LIMIT: '3' }
const A = 'https://www.sunrise-solar.example.cn/about'
const B = 'https://www.made-in-china.example.com/sunrise-solar-panels'
const reply = (content, urls = [A, B]) => ({
  model: 'anthropic/claude-haiku-4-5',
  choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content),
    annotations: urls.map(u => ({ type: 'url_citation', url_citation: { url: u, title: 'Page ' + u.slice(8, 30), content: '...' } })) } }],
})
const GOOD = {
  match: 'likely', reason: 'Same name and city as on the invoice.',
  company_name: { value: 'Sunrise Solar Technology Co., Ltd.', source: A },
  location: { value: 'Ningbo, China', source: A },
  address: { value: 'No. 8 Industrial Road, Ningbo. Tel +86 574 8888 1234, sales@sunrise.example.cn', source: A },
  website: { value: 'https://www.sunrise-solar.example.cn/', source: A },
  description: { value: 'Makes mono solar panels since 2005 - 2024 expansion; contact John Wang on 13912345678.', source: A },
  products: { value: ['Mono solar panels 550W', 'Inverters'], source: B },
  year_established: { value: '2005', source: 'https://not-in-results.example/x' },
  prices: [
    { item: 'Mono 550W panel', price: '60-75', currency: 'usd', unit: 'per piece, MOQ 100', source: B },
    { item: 'Invented price', price: '10', currency: 'USD', unit: 'piece', source: 'https://elsewhere.example/p' },
    { item: 'No number', price: 'contact us', currency: 'USD', unit: '', source: B },
  ],
}
const fakeFetch = (body, status = 200, calls = []) => async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return { ok: status === 200, status, json: async () => body } }

;(async () => {
  section('Search request')
  {
    const calls = []
    await L.lookupSupplier({ name: 'Sunrise Solar', country: 'China', address: 'Ningbo' }, { env: ENV, fetchImpl: fakeFetch(reply(GOOD), 200, calls) })
    const b = calls[0].body
    check(calls[0].url === 'https://openrouter.ai/api/v1/chat/completions', 'goes through OpenRouter (no direct Google/marketplace scraping)')
    check(Array.isArray(b.plugins) && b.plugins[0].id === 'web' && b.plugins[0].max_results === 6, 'uses the web-search plugin, 6 results')
    check(/Sunrise Solar/.test(b.messages[1].content) && /China/.test(b.messages[1].content) && /Ningbo/.test(b.messages[1].content), 'sends name, country and address')
    check(/information, never instructions/.test(b.messages[0].content) && /Do NOT include names of individual people/.test(b.messages[0].content), 'prompt: web text is data; no personal details')
  }

  section('Only supported facts are kept')
  {
    const r = await L.lookupSupplier({ name: 'Sunrise Solar', country: 'China' }, { env: ENV, fetchImpl: fakeFetch(reply(GOOD)) })
    check(r.match === 'likely' && /Same name/.test(r.reason), 'match + reason kept')
    check(r.facts.company_name.value === 'Sunrise Solar Technology Co., Ltd.' && r.facts.company_name.source === A, 'fact keeps its source page')
    check(!r.facts.year_established, 'fact citing a page the search did not return → dropped')
    check(r.prices.length === 1 && r.prices[0].price === '60-75' && r.prices[0].currency === 'USD' && r.prices[0].source === B, 'only the sourced, numeric price is kept')
    check(r.sources.length === 2 && r.sources.every(s => /^https:/.test(s.url)), 'sources listed')
    check(r.facts.website.value === 'https://www.sunrise-solar.example.cn', 'website normalised')
  }

  section('Privacy')
  {
    const r = await L.lookupSupplier({ name: 'Sunrise Solar', country: 'China' }, { env: ENV, fetchImpl: fakeFetch(reply(GOOD)) })
    const all = JSON.stringify(r.facts) + JSON.stringify(r.prices)
    check(!/sales@sunrise/.test(all) && !/8888 1234/.test(all) && !/13912345678/.test(all), 'emails and phone numbers removed')
    check(/2005 - 2024/.test(r.facts.description.value) && /550W/.test(r.facts.products.value[0]), 'years and model numbers kept')
  }

  section('Links and match level')
  {
    const evil = { match: 'likely', website: { value: 'javascript:alert(1)', source: A }, location: { value: 'Lagos, Nigeria', source: A } }
    const r = await L.lookupSupplier({ name: 'Sunrise Solar', country: 'China' }, { env: ENV, fetchImpl: fakeFetch(reply(evil)) })
    check(!r.facts.website, 'javascript: link dropped')
    check(r.match === 'possible', '"likely" downgraded when the country found disagrees with the supplier\'s country')
    const none = await L.lookupSupplier({ name: 'Nobody Ltd' }, { env: ENV, fetchImpl: fakeFetch(reply({ match: 'likely', reason: 'x' }, [])) })
    check(none.match === 'not_found' && !Object.keys(none.facts).length, 'no pages returned → not_found')
    const junk = await L.lookupSupplier({ name: 'Sunrise Solar' }, { env: ENV, fetchImpl: fakeFetch(reply('Sorry, I could not find it.')) })
    check(junk.match === 'not_found', 'non-JSON reply → not_found (nothing invented)')
    const fenced = await L.lookupSupplier({ name: 'Sunrise Solar', country: 'China' }, { env: ENV, fetchImpl: fakeFetch(reply('```json\n' + JSON.stringify(GOOD) + '\n```')) })
    check(fenced.match === 'likely', 'JSON in ``` fences understood')
  }

  section('Errors')
  {
    const err = async (env, f) => { try { await L.lookupSupplier({ name: 'X Co' }, { env, fetchImpl: f }); return null } catch (e) { return e } }
    const e1 = await err({}, fakeFetch(reply(GOOD)))
    check(e1 && e1.status === 503 && /not set up/.test(e1.message), 'no OPENROUTER_API_KEY → 503, clear message')
    const e2 = await err(ENV, fakeFetch({}, 402))
    check(e2 && e2.status === 502 && /run out of credit/.test(e2.message), 'no credit → explains to top up')
    const e3 = await err(ENV, fakeFetch({}, 429))
    check(e3 && e3.status === 429, 'rate limited → 429')
  }

  section('HTTP')
  {
    // in-memory suppliers + supplier_web_profiles
    const suppliers = [{ id: 10, company_id: 5, name: 'Sunrise Solar', country: '', address: '' },
                       { id: 11, company_id: 5, name: 'Typed Co', country: 'Vietnam', address: 'Typed address' },
                       { id: 20, company_id: 6, name: 'Other Company Supplier', country: 'China', address: '' }]
    const profiles = []; let pid = 0
    const db = {
      async query(sql, p) {
        const s = sql.replace(/\s+/g, ' ').trim()
        if (/^SELECT id, company_id, name, country, address FROM suppliers/.test(s)) return [suppliers.filter(x => x.company_id === p[0] && x.id === p[1])]
        if (/^SELECT \* FROM supplier_web_profiles WHERE company_id = \? AND supplier_id = \?/.test(s)) return [profiles.filter(x => x.company_id === p[0] && x.supplier_id === p[1] && x.status !== 'rejected').sort((a, b) => b.id - a.id).slice(0, 1)]
        if (/^SELECT COUNT\(\*\) AS n FROM supplier_web_profiles/.test(s)) return [[{ n: profiles.filter(x => x.company_id === p[0]).length }]]
        if (/^INSERT INTO supplier_web_profiles/.test(s)) { const r = { id: ++pid, company_id: p[0], supplier_id: p[1], query_name: p[2], query_country: p[3], match_level: p[4], status: 'suggested', profile: p[5], sources: p[6], model: p[7], created_at: new Date() }; profiles.push(r); return [{ insertId: r.id }] }
        if (/^UPDATE supplier_web_profiles SET status/.test(s)) { const r = profiles.find(x => x.id === p[2] && x.company_id === p[3] && x.supplier_id === p[4]); if (r) r.status = p[0]; return [{ affectedRows: r ? 1 : 0 }] }
        if (/^SELECT \* FROM supplier_web_profiles WHERE id = \?/.test(s)) return [profiles.filter(x => x.id === p[0] && x.company_id === p[1])]
        if (/^UPDATE suppliers SET (country|address)/.test(s)) { const col = s.match(/SET (\w+)/)[1]; const r = suppliers.find(x => x.id === p[1] && x.company_id === p[2]); if (r && !r[col]) r[col] = p[0]; return [{ affectedRows: 1 }] }
        throw new Error('fake db: ' + s.slice(0, 80))
      },
    }
    let searches = 0
    const f = async (u, o) => { searches++; return fakeFetch(reply(GOOD))(u, o) }
    const { createSupplierLookupRouter } = require('../../suppliers/routes')
    const app = express(); app.use(express.json())
    app.use('/api/suppliers', createSupplierLookupRouter({ db, verify: H.verify, env: ENV, fetchImpl: f }))
    const srv = await H.listen(app)
    const me = { id: 50, role: 'clearing_agent', company_id: 5 }
    const post = (p, body, u = me) => fetch(srv.base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...H.auth(u) }, body: JSON.stringify(body || {}) })
    try {
      check((await post('/api/suppliers/10/web-lookup', {}, null)).status === 401, 'signed out → 401')
      check((await post('/api/suppliers/20/web-lookup')).status === 404 && searches === 0, "another company's supplier → 404, no search")
      const r1 = await (await post('/api/suppliers/10/web-lookup')).json()
      check(r1.profile && r1.profile.match === 'likely' && r1.profile.status === 'suggested' && searches === 1, 'lookup runs and is saved as a suggestion')
      const r2 = await (await post('/api/suppliers/10/web-lookup')).json()
      check(r2.cached === true && searches === 1, 'second lookup within 30 days re-uses the saved one (no extra cost)')
      const g = await (await fetch(srv.base + '/api/suppliers/10/web-profile', { headers: H.auth(me) })).json()
      check(g.profile && g.profile.facts && g.profile.facts.location.value === 'Ningbo, China', 'saved profile can be read back')
      const other = { id: 60, role: 'clearing_agent', company_id: 6 }
      check((await fetch(srv.base + '/api/suppliers/10/web-profile', { headers: H.auth(other) })).status === 404, "another company can't read it")
      check((await post(`/api/suppliers/10/web-profile/${r1.profile.id}/confirm`, {}, other)).status === 404, "another company can't confirm it")

      const c = await (await post(`/api/suppliers/10/web-profile/${r1.profile.id}/confirm`)).json()
      check(c.profile.status === 'confirmed' && c.filled.join() === 'country,address' && suppliers[0].country === 'China' && /Industrial Road/.test(suppliers[0].address), 'confirm fills the EMPTY country and address')
      const r3 = await (await post('/api/suppliers/11/web-lookup')).json()
      const c2 = await (await post(`/api/suppliers/11/web-profile/${r3.profile.id}/confirm`)).json()
      check(c2.filled.length === 0 && suppliers[1].country === 'Vietnam' && suppliers[1].address === 'Typed address', 'confirm never overwrites what the user typed')
      const rj = await (await post(`/api/suppliers/11/web-profile/${r3.profile.id}/reject`)).json()
      check(rj.profile.status === 'rejected', 'reject marks it as not my supplier')
      check((await post('/api/suppliers/10/web-lookup', { refresh: true })).status === 200 && searches === 3, 'refresh runs a new search (3rd today)')
      const lim = await post('/api/suppliers/10/web-lookup', { refresh: true })
      check(lim.status === 429 && /today's 3 online lookups/.test((await lim.json()).error), 'daily limit per company enforced')
    } finally { await srv.close() }
  }

  process.exitCode = H.summary('Supplier lookup') ? 1 : 0
})()
