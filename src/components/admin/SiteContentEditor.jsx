/**
 * SuperAdmin → Public Site
 * Controls what appears on the public landing page. Every save goes through
 * PUT /api/admin/site-content/:section, where the server validates it.
 * Prices are NOT editable here; they come from server/config/plans.js.
 */
import { useState, useEffect, useCallback } from 'react'

const BASE = '/api/admin/site-content'

async function call(path, opts = {}) {
  const res = await fetch(path, { ...opts, credentials: 'include', headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

const TABS = [
  ['sections', 'Show / hide sections'], ['announcement', 'Announcement bar'], ['hero', 'Hero'],
  ['stats', 'Stats'], ['pricing', 'Pricing'], ['testimonials', 'Testimonials'], ['contact', 'Contact'],
]
const SECTION_LABELS = {
  trust_strip: 'Trust strip', features: 'Feature highlights', workflow: 'How it works', feature_grid: 'Feature grid',
  stats: 'Stats', compliance: 'Compliance panel', coverage: 'Port coverage', testimonials: 'Testimonials',
  pricing: 'Pricing', final_cta: 'Final call-to-action',
}
const PLAN_KEYS = ['free', 'starter', 'professional', 'enterprise']

const S = {
  card:  { background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: 20, marginBottom: 16 },
  label: { display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 4 },
  input: { width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: 14, fontFamily: 'inherit' },
  btn:   { padding: '8px 14px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 },
  pri:   { padding: '8px 16px', borderRadius: 8, border: 'none', background: '#4F46E5', color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 },
  row:   { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 10, marginBottom: 10 },
  hint:  { fontSize: 12, color: '#64748B', margin: '4px 0 12px' },
}

function Field({ label, value, onChange, textarea, placeholder }) {
  return (
    <label style={{ display: 'block', marginBottom: 10 }}>
      <span style={S.label}>{label}</span>
      {textarea
        ? <textarea rows={3} style={S.input} value={value ?? ''} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
        : <input style={S.input} value={value ?? ''} placeholder={placeholder} onChange={e => onChange(e.target.value)} />}
    </label>
  )
}
function Check({ label, checked, onChange }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 8, cursor: 'pointer' }}>
      <input type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)} /> {label}
    </label>
  )
}
/** One string per line: used for features, badges and title lines. */
function Lines({ label, value, onChange, hint }) {
  return (
    <label style={{ display: 'block', marginBottom: 10 }}>
      <span style={S.label}>{label}</span>
      <textarea rows={4} style={S.input} value={(value || []).join('\n')} onChange={e => onChange(e.target.value.split('\n'))} />
      {hint && <div style={S.hint}>{hint}</div>}
    </label>
  )
}
function StatRows({ items, onChange, withDesc }) {
  const set = (i, k, v) => onChange(items.map((s, j) => (j === i ? { ...s, [k]: v } : s)))
  return (
    <div>
      {items.map((s, i) => (
        <div key={i} style={{ ...S.row, alignItems: 'end' }}>
          <Field label="Value" value={s.value} onChange={v => set(i, 'value', v)} />
          <Field label="Suffix" value={s.suffix} onChange={v => set(i, 'suffix', v)} placeholder="+, %, …" />
          <Field label="Label" value={s.label} onChange={v => set(i, 'label', v)} />
          {withDesc && <Field label="Description" value={s.desc} onChange={v => set(i, 'desc', v)} />}
          <button style={{ ...S.btn, marginBottom: 10 }} onClick={() => onChange(items.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      {items.length < 6 && <button style={S.btn} onClick={() => onChange([...items, { value: 0, suffix: '', label: '', ...(withDesc ? { desc: '' } : {}) }])}>+ Add stat</button>}
      <div style={S.hint}>Only use figures you can verify.</div>
    </div>
  )
}

export default function SiteContentEditor() {
  const [content, setContent] = useState(null)
  const [meta, setMeta]       = useState({})
  const [prices, setPrices]   = useState({})
  const [tab, setTab]         = useState('sections')
  const [busy, setBusy]       = useState(false)
  const [msg, setMsg]         = useState(null)

  const load = useCallback(async () => {
    try {
      const d = await call(BASE)
      setContent(d.content); setMeta(d.meta || {})
      const pub = await fetch('/api/site-content').then(r => r.json()).catch(() => null)
      if (pub && pub.pricing) setPrices(pub.pricing.plans || {})
    } catch (e) { setMsg({ err: true, text: e.message }) }
  }, [])
  useEffect(() => { load() }, [load])

  const patch = (section, v) => setContent(c => ({ ...c, [section]: typeof v === 'function' ? v(c[section]) : v }))

  async function save(section) {
    setBusy(true); setMsg(null)
    try {
      const body = content[section]
      const r = await call(`${BASE}/${section}`, { method: 'PUT', body: JSON.stringify(body) })
      patch(section, r.content)
      setMeta(m => ({ ...m, [section]: { updated_at: new Date().toISOString() } }))
      setMsg({ text: 'Saved. The public site updates within about a minute.' })
    } catch (e) { setMsg({ err: true, text: e.message }) }
    setBusy(false)
  }
  async function reset(section) {
    if (!window.confirm('Reset this section to the built-in defaults?')) return
    setBusy(true); setMsg(null)
    try {
      const r = await call(`${BASE}/${section}`, { method: 'DELETE' })
      patch(section, r.content); setMeta(m => { const n = { ...m }; delete n[section]; return n })
      setMsg({ text: 'Reset to defaults.' })
    } catch (e) { setMsg({ err: true, text: e.message }) }
    setBusy(false)
  }

  if (!content) {
    return <div style={{ padding: 24 }}>{msg ? <span style={{ color: '#DC2626' }}>{msg.text}</span> : 'Loading public site content…'}</div>
  }

  const c = content[tab]
  const toolbar = (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
      <button style={S.pri} disabled={busy} onClick={() => save(tab)}>{busy ? 'Saving…' : 'Save'}</button>
      <button style={S.btn} disabled={busy} onClick={() => reset(tab)}>Reset to default</button>
      <a href="/" target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: '#4F46E5', marginLeft: 'auto' }}>View public site ↗</a>
      {meta[tab] && meta[tab].updated_at && <span style={{ fontSize: 12, color: '#94A3B8' }}>Last saved {new Date(meta[tab].updated_at).toLocaleString()}</span>}
    </div>
  )

  return (
    <div style={{ maxWidth: 980 }}>
      <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Public Site</h2>
      <p style={S.hint}>Control what visitors see on the public landing page. Prices are set by the subscription plans and can’t be changed here.</p>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => { setTab(id); setMsg(null) }}
            style={{ ...S.btn, ...(tab === id ? { background: '#EEF2FF', borderColor: '#818CF8', color: '#4338CA' } : {}) }}>{label}</button>
        ))}
      </div>

      {msg && <div style={{ ...S.card, padding: 12, borderColor: msg.err ? '#FCA5A5' : '#86EFAC', background: msg.err ? '#FEF2F2' : '#F0FDF4', color: msg.err ? '#B91C1C' : '#166534', fontSize: 14 }}>{msg.text}</div>}

      <div style={S.card}>
        {tab === 'sections' && (
          <div>
            <p style={S.hint}>Untick a section to hide it from the landing page. The hero and footer always show.</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 4 }}>
              {Object.keys(SECTION_LABELS).map(k => (
                <Check key={k} label={SECTION_LABELS[k]} checked={c[k] !== false} onChange={v => patch('sections', s => ({ ...s, [k]: v }))} />
              ))}
            </div>
          </div>
        )}

        {tab === 'announcement' && (
          <div>
            <Check label="Show the announcement bar at the top of the site" checked={c.enabled} onChange={v => patch('announcement', a => ({ ...a, enabled: v }))} />
            <Field label="Message" value={c.text} onChange={v => patch('announcement', a => ({ ...a, text: v }))} placeholder="e.g. WhatsApp notifications coming soon" />
            <div style={S.row}>
              <Field label="Link (optional, https://…)" value={c.link_url} onChange={v => patch('announcement', a => ({ ...a, link_url: v }))} />
              <Field label="Link text" value={c.link_label} onChange={v => patch('announcement', a => ({ ...a, link_label: v }))} />
            </div>
          </div>
        )}

        {tab === 'hero' && (
          <div>
            <Field label="Eyebrow" value={c.eyebrow} onChange={v => patch('hero', h => ({ ...h, eyebrow: v }))} />
            <Lines label="Headline lines (one per line, max 3)" value={c.title_lines} onChange={v => patch('hero', h => ({ ...h, title_lines: v }))} />
            <Field label="Highlighted headline ending" value={c.title_highlight} onChange={v => patch('hero', h => ({ ...h, title_highlight: v }))} />
            <Field label="Subtitle" textarea value={c.subtitle} onChange={v => patch('hero', h => ({ ...h, subtitle: v }))} />
            <Lines label="Badges (one per line, max 4)" value={c.badges} onChange={v => patch('hero', h => ({ ...h, badges: v }))} />
            <span style={S.label}>Hero stats</span>
            <StatRows items={c.stats || []} onChange={v => patch('hero', h => ({ ...h, stats: v }))} />
          </div>
        )}

        {tab === 'stats' && (
          <div>
            <Field label="Heading" value={c.heading} onChange={v => patch('stats', s => ({ ...s, heading: v }))} />
            <StatRows withDesc items={c.items || []} onChange={v => patch('stats', s => ({ ...s, items: v }))} />
          </div>
        )}

        {tab === 'pricing' && (
          <div>
            <Field label="Heading" value={c.heading} onChange={v => patch('pricing', p => ({ ...p, heading: v }))} />
            <Field label="Subheading" value={c.subheading} onChange={v => patch('pricing', p => ({ ...p, subheading: v }))} />
            {PLAN_KEYS.map(k => {
              const p = (c.plans && c.plans[k]) || {}
              const set = (f, v) => patch('pricing', pr => ({ ...pr, plans: { ...pr.plans, [k]: { ...pr.plans[k], [f]: v } } }))
              const price = prices[k] && prices[k].price
              return (
                <div key={k} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: 14, marginBottom: 12 }}>
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>
                    {(prices[k] && prices[k].name) || k}
                    <span style={{ fontWeight: 500, color: '#64748B', marginLeft: 8 }}>{price === undefined ? '' : Number(price) === 0 ? 'Free' : `USD ${price} / month`} (from plan settings)</span>
                  </div>
                  <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                    <Check label="Show this plan" checked={p.visible} onChange={v => set('visible', v)} />
                    <Check label="Highlight (dark card)" checked={p.highlight} onChange={v => set('highlight', v)} />
                  </div>
                  <Field label="Description" value={p.desc} onChange={v => set('desc', v)} />
                  <Lines label="Features (one per line, max 8)" value={p.features} onChange={v => set('features', v)} />
                  <Field label="Button text" value={p.cta} onChange={v => set('cta', v)} />
                </div>
              )
            })}
            {(() => {
              const cu = c.custom || {}
              const set = (f, v) => patch('pricing', pr => ({ ...pr, custom: { ...pr.custom, [f]: v } }))
              return (
                <div style={{ border: '1px dashed #818CF8', borderRadius: 10, padding: 14 }}>
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>Custom plan card (contact sales)</div>
                  <Check label="Show the custom card" checked={cu.visible} onChange={v => set('visible', v)} />
                  <div style={S.row}>
                    <Field label="Name" value={cu.name} onChange={v => set('name', v)} />
                    <Field label="Price label" value={cu.price_label} onChange={v => set('price_label', v)} placeholder="Custom" />
                  </div>
                  <Field label="Description" value={cu.desc} onChange={v => set('desc', v)} />
                  <Lines label="Features (one per line, max 8)" value={cu.features} onChange={v => set('features', v)} />
                  <div style={S.row}>
                    <Field label="Button text" value={cu.cta} onChange={v => set('cta', v)} />
                    <Field label="Button link (https:// or mailto:)" value={cu.contact_url} onChange={v => set('contact_url', v)} />
                  </div>
                </div>
              )
            })()}
          </div>
        )}

        {tab === 'testimonials' && (
          <div>
            <p style={S.hint}>
              A testimonial only appears on the site when it is <b>published</b>, <b>verified</b> as a real customer quote, and you have the
              customer’s <b>permission</b>. With none published, the testimonials section is hidden.
            </p>
            {(c || []).map((t, i) => {
              const set = (f, v) => patch('testimonials', list => list.map((x, j) => (j === i ? { ...x, [f]: v } : x)))
              return (
                <div key={i} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: 14, marginBottom: 12 }}>
                  <Field label="Quote" textarea value={t.quote} onChange={v => set('quote', v)} />
                  <div style={S.row}>
                    <Field label="Name" value={t.name} onChange={v => set('name', v)} />
                    <Field label="Role" value={t.role} onChange={v => set('role', v)} />
                    <Field label="Company / city" value={t.company} onChange={v => set('company', v)} />
                  </div>
                  <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Check label="Verified real customer" checked={t.verified} onChange={v => set('verified', v)} />
                    <Check label="Customer gave permission" checked={t.permission} onChange={v => set('permission', v)} />
                    <Check label="Published" checked={t.published} onChange={v => set('published', v)} />
                    <button style={{ ...S.btn, marginLeft: 'auto' }} onClick={() => patch('testimonials', list => list.filter((_, j) => j !== i))}>Remove</button>
                  </div>
                </div>
              )
            })}
            <button style={S.btn} onClick={() => patch('testimonials', list => [...(list || []), { quote: '', name: '', role: '', company: '', verified: false, permission: false, published: false }])}>+ Add testimonial</button>
          </div>
        )}

        {tab === 'contact' && (
          <div style={S.row}>
            <Field label="WhatsApp" value={c.whatsapp} onChange={v => patch('contact', x => ({ ...x, whatsapp: v }))} />
            <Field label="Email" value={c.email} onChange={v => patch('contact', x => ({ ...x, email: v }))} />
            <Field label="Website" value={c.website} onChange={v => patch('contact', x => ({ ...x, website: v }))} />
          </div>
        )}

        {toolbar}
      </div>
    </div>
  )
}
