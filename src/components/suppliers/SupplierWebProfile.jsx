/* Supplier → "Look up online". Searches the web for the supplier's public business information
   (location, what they sell, website, published prices) and shows each fact with the page it came from.
   The user confirms "Yes, this is my supplier" or "Not my supplier". Prices are for reference only —
   they are never used for duty or the Bill of Entry. Server: server/suppliers/ (migration 0016). */
import { useCallback, useEffect, useState } from 'react'
import { C, card, btn, chip, api, day } from '../shipments/ui.jsx'

const MATCH = {
  likely:    { label: 'Likely your supplier', color: C.ok, bg: C.okBg },
  possible:  { label: 'Possible match — check carefully', color: C.warn, bg: C.warnBg },
  not_found: { label: 'Nothing reliable found', color: C.sub, bg: '#F1F5F9' },
}
const LABELS = [['company_name', 'Name found'], ['location', 'Based in'], ['address', 'Address'], ['website', 'Website'],
  ['description', 'What they do'], ['products', 'Products'], ['year_established', 'Established']]
const host = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }
const Src = ({ url }) => url ? <a href={url} target="_blank" rel="noopener noreferrer nofollow" style={{ fontSize: 12, color: C.accent, whiteSpace: 'nowrap' }}>{host(url)} ↗</a> : null

export default function SupplierWebProfile({ supplier, notify, onUpdated }) {
  const [p, setP] = useState(undefined)          // undefined = loading, null = none yet
  const [busy, setBusy] = useState('')
  const [unavailable, setUnavailable] = useState('')

  const load = useCallback(() => {
    api(`/api/suppliers/${supplier.id}/web-profile`).then(d => setP(d.profile || null))
      .catch(e => { setP(null); if (/not installed/i.test(e.message)) setUnavailable(e.message) })
  }, [supplier.id])
  useEffect(() => { setP(undefined); setUnavailable(''); load() }, [load])

  const search = async (refresh) => {
    setBusy('search')
    try { const d = await api(`/api/suppliers/${supplier.id}/web-lookup`, { method: 'POST', body: JSON.stringify({ refresh: !!refresh }) }); setP(d.profile) }
    catch (e) { notify('error', e.message) }
    setBusy('')
  }
  const decide = async (action) => {
    setBusy(action)
    try {
      const d = await api(`/api/suppliers/${supplier.id}/web-profile/${p.id}/${action}`, { method: 'POST', body: '{}' })
      if (action === 'reject') { notify('ok', 'Marked as not your supplier'); setP(null); load() }
      else {
        setP(d.profile)
        notify('ok', d.filled && d.filled.length ? `Confirmed — added the ${d.filled.join(' and ')} to this supplier` : 'Confirmed as your supplier')
        if (d.filled && d.filled.length) onUpdated && onUpdated()
      }
    } catch (e) { notify('error', e.message) }
    setBusy('')
  }

  const m = p && (MATCH[p.match] || MATCH.possible)
  const facts = (p && p.facts) || {}
  const prices = (p && p.prices) || []

  return (
    <div style={card} data-tour="supplier-lookup">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>Online profile</div>
          <div style={{ fontSize: 13, color: C.sub, marginTop: 2 }}>Public business information about this supplier, found on the web.</div>
        </div>
        {!unavailable && p !== undefined && (
          <button style={btn(p ? 'secondary' : 'primary')} disabled={!!busy} onClick={() => search(!!p)}>
            {busy === 'search' ? 'Searching the web…' : p ? 'Search again' : '🔎 Look up online'}
          </button>
        )}
      </div>

      {unavailable && <div style={{ marginTop: 12, fontSize: 13.5, color: C.warn }}>{unavailable}</div>}
      {p === undefined && !unavailable && <div style={{ marginTop: 12, fontSize: 13.5, color: C.sub }}>Loading…</div>}
      {busy === 'search' && <div style={{ marginTop: 12, fontSize: 13.5, color: C.sub }}>This can take up to a minute…</div>}
      {p === null && !busy && !unavailable && (
        <div style={{ marginTop: 12, fontSize: 13.5, color: C.sub, lineHeight: 1.6 }}>
          Lunarae searches the web for <b>{supplier.name}</b>{supplier.country ? ` in ${supplier.country}` : ''} and shows where it is based,
          what it sells and any prices it publishes — each with a link to where it was found. Add the supplier's country first for a better match.
        </div>
      )}

      {p && busy !== 'search' && (
        <div style={{ marginTop: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={chip(m.color, m.bg)}>{m.label.toUpperCase()}</span>
            {p.status === 'confirmed' && <span style={chip(C.ok, C.okBg)}>✓ CONFIRMED BY YOU</span>}
            <span style={{ fontSize: 12, color: C.muted }}>Searched {day(p.created_at)}</span>
          </div>
          {p.reason && <div style={{ fontSize: 13.5, color: C.sub, marginTop: 8 }}>{p.reason}</div>}

          {Object.keys(facts).length > 0 && (
            <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(100px, max-content) 1fr', gap: '8px 14px', margin: '14px 0 0', fontSize: 14 }}>
              {LABELS.filter(([k]) => facts[k]).map(([k, l]) => (
                <div key={k} style={{ display: 'contents' }}>
                  <dt style={{ color: C.sub }}>{l}</dt>
                  <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>
                    {k === 'website' ? <a href={facts[k].value} target="_blank" rel="noopener noreferrer nofollow" style={{ color: C.accent }}>{host(facts[k].value)}</a>
                      : k === 'products' ? facts[k].value.join(' · ') : facts[k].value}
                    {' '}<Src url={facts[k].source} />
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {prices.length > 0 && (
            <div style={{ marginTop: 16, border: `1px solid ${C.line}`, borderRadius: 12, overflow: 'hidden' }}>
              <div style={{ padding: '9px 12px', background: '#F8FAFC', fontSize: 12.5, fontWeight: 700, color: C.sub }}>
                Prices seen online — for reference only, not used for duty or the Bill of Entry
              </div>
              {prices.map((x, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '9px 12px', borderTop: `1px solid ${C.line}`, fontSize: 13.5, flexWrap: 'wrap' }}>
                  <span style={{ minWidth: 0 }}>{x.item}</span>
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0 6px' }}><b style={{ whiteSpace: 'nowrap' }}>{x.currency} {x.price}</b>{x.unit ? <span style={{ color: C.sub }}> {x.unit}</span> : null} <Src url={x.source} /></span>
                </div>
              ))}
            </div>
          )}

          {p.match !== 'not_found' && p.status !== 'confirmed' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
              <button style={btn()} disabled={!!busy} onClick={() => decide('confirm')}>{busy === 'confirm' ? 'Saving…' : 'Yes, this is my supplier'}</button>
              <button style={btn('secondary')} disabled={!!busy} onClick={() => decide('reject')}>Not my supplier</button>
            </div>
          )}

          {p.sources && p.sources.length > 0 && (
            <details style={{ marginTop: 14, fontSize: 13 }}>
              <summary style={{ cursor: 'pointer', color: C.sub }}>Pages searched ({p.sources.length})</summary>
              <ul style={{ margin: '8px 0 0', paddingLeft: 18, lineHeight: 1.7 }}>
                {p.sources.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer nofollow" style={{ color: C.accent, overflowWrap: 'anywhere' }}>{s.title || host(s.url)}</a></li>)}
              </ul>
            </details>
          )}
          <div style={{ marginTop: 12, fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
            Found automatically on public web pages — it can be wrong or out of date. Check the links before relying on it.
          </div>
        </div>
      )}
    </div>
  )
}
