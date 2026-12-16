/* Admin → Welcome messages.
   Greet people who registered: give the welcome gift (30 days of Starter, Free accounts only),
   send the welcome email, and open a ready-typed WhatsApp greeting in your own WhatsApp
   (you press send there — Lunarae does not send WhatsApp messages from here). */
import { useCallback, useEffect, useMemo, useState } from 'react'

const C = { text: '#0F172A', sub: '#475569', muted: '#94A3B8', line: '#E8EAED', brand: '#4F46E5', green: '#0F9D8A', amber: '#B45309', red: '#DC2626', wa: '#25D366' }
const fmt = d => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
const api = (url, body) => fetch(url, { method: body ? 'POST' : 'GET', credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`); return d })

const btn = (bg, color = '#fff', border = 'none') => ({ border, background: bg, color, borderRadius: 9, padding: '6px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5 })

const FILTERS = [
  ['all', 'Everyone'], ['logged', 'Have logged in'], ['todo', 'Not greeted yet'], ['wa', 'Have a WhatsApp number'],
]

export default function WelcomeOutreachAdmin() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [filter, setFilter] = useState('logged')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(() => new Set())
  const [busy, setBusy] = useState({})
  const [note, setNote] = useState('')
  const [opened, setOpened] = useState(() => new Set())   // WhatsApp opened, waiting for "mark as sent"
  const [preview, setPreview] = useState(null)

  const load = useCallback(() => { api('/api/admin/welcome/users').then(setData).catch(e => setErr(e.message)) }, [])
  useEffect(() => { load() }, [load])

  const users = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (data?.users || []).filter(u => {
      if (filter === 'logged' && !u.logged_in) return false
      if (filter === 'todo' && (u.email_sent_at || u.whatsapp_marked_at)) return false
      if (filter === 'wa' && !u.whatsapp_number) return false
      if (n && !`${u.full_name} ${u.email} ${u.company_name} ${u.phone}`.toLowerCase().includes(n)) return false
      return true
    })
  }, [data, filter, q])

  const act = async (u, kind) => {
    setBusy(b => ({ ...b, [u.id + kind]: true })); setNote('')
    try {
      const d = await api(`/api/admin/welcome/users/${u.id}/${kind}`, kind === 'whatsapp' ? { sent: true } : {})
      setNote(d.message || (kind === 'whatsapp' ? `Marked: WhatsApp greeting sent to ${u.full_name}` : 'Done'))
      if (kind === 'whatsapp') setOpened(s => { const x = new Set(s); x.delete(u.id); return x })
      load()
    } catch (e) { setNote(e.message) }
    setBusy(b => ({ ...b, [u.id + kind]: false }))
  }

  const bulk = async (action) => {
    const ids = [...sel]
    if (!ids.length) return
    const what = action === 'gift' ? `give the welcome gift (30 days of Starter) to ${ids.length} account(s)` : `send the welcome email to ${ids.length} person(s)`
    if (!window.confirm(`This will ${what}. Paid accounts and companies that already had the gift are skipped automatically.\n\nContinue?`)) return
    setBusy(b => ({ ...b, bulk: true })); setNote('')
    try {
      const d = await api('/api/admin/welcome/bulk', { action, userIds: ids })
      const t = d.tally || {}
      setNote(action === 'gift'
        ? `Gift given: ${t.granted || 0} · already had it: ${t.already_given || 0} · paid plan: ${t.paid_plan || 0}${t.schema ? ` · needs migration: ${t.schema}` : ''}`
        : `Emails sent: ${t.sent || 0}${t.not_configured ? ` · email not set up: ${t.not_configured}` : ''}${t.failed ? ` · failed: ${t.failed}` : ''}`)
      setSel(new Set()); load()
    } catch (e) { setNote(e.message) }
    setBusy(b => ({ ...b, bulk: false }))
  }

  const openWa = (u) => { window.open(u.whatsapp_link, '_blank', 'noopener'); setOpened(s => new Set(s).add(u.id)) }
  const allOn = users.length > 0 && users.every(u => sel.has(u.id))

  return (
    <div style={{ fontFamily: "'Inter',-apple-system,sans-serif", color: C.text }}>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Welcome messages</h2>
        <p style={{ margin: '6px 0 0', color: C.sub, fontSize: 13.5, lineHeight: 1.6, maxWidth: 820 }}>
          Greet the people who registered, offer a demonstration, and give them the welcome gift: <b>30 days of the Starter plan, free</b> (Free accounts only — they go back to Free afterwards).
          New sign-ups get the gift and the welcome email automatically. WhatsApp opens in <b>your own WhatsApp</b> with the message typed — you press send, then mark it here.
        </p>
      </div>

      {err && <Box tone="red">{err}</Box>}
      {data?.needsMigration && <Box tone="amber">The record of who was greeted is not stored yet — run database migration <b>0013</b> (welcome_outreach). You can still open WhatsApp.</Box>}
      {data && !data.emailConfigured && <Box tone="amber">Email is not set up on this server (SMTP settings missing), so welcome emails will not go out. WhatsApp still works.</Box>}
      {note && <Box tone="blue">{note}</Box>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        {FILTERS.map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} style={{ ...btn(filter === k ? '#EEF2FF' : '#fff', filter === k ? C.brand : C.sub, `1px solid ${filter === k ? C.brand : C.line}`), borderRadius: 999, padding: '6px 12px' }}>{l}</button>
        ))}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, company, email or phone" style={{ marginLeft: 'auto', border: `1px solid ${C.line}`, borderRadius: 10, padding: '8px 12px', fontSize: 13, minWidth: 240 }} />
      </div>

      {sel.size > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '10px 12px', borderRadius: 12, background: '#F4F2FF', border: '1px solid #DDD8FF', marginBottom: 12, flexWrap: 'wrap' }}>
          <b style={{ fontSize: 13 }}>{sel.size} selected</b>
          <button disabled={busy.bulk} onClick={() => bulk('gift')} style={btn('#C99A2E')}>🎁 Give gift</button>
          <button disabled={busy.bulk} onClick={() => bulk('email')} style={btn(C.brand)}>✉ Send welcome email</button>
          <button onClick={() => setSel(new Set())} style={btn('#fff', C.sub, `1px solid ${C.line}`)}>Clear</button>
          {busy.bulk && <span style={{ fontSize: 12, color: C.sub }}>Working…</span>}
        </div>
      )}

      <div style={{ background: '#fff', border: `1px solid ${C.line}`, borderRadius: 14, overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 980 }}>
          <thead>
            <tr style={{ background: '#F8FAFC', color: C.muted, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', textAlign: 'left' }}>
              <th style={th}><input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(users.map(u => u.id)))} aria-label="Select all" /></th>
              <th style={th}>Person</th><th style={th}>Contact</th><th style={th}>Joined / last login</th>
              <th style={th}>Plan</th><th style={th}>Email</th><th style={th}>WhatsApp</th><th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {!data && !err && <tr><td colSpan={8} style={{ padding: 24, color: C.muted, textAlign: 'center' }}>Loading…</td></tr>}
            {data && users.length === 0 && <tr><td colSpan={8} style={{ padding: 24, color: C.muted, textAlign: 'center' }}>Nobody matches this filter.</td></tr>}
            {users.map(u => (
              <tr key={u.id} style={{ borderTop: `1px solid ${C.line}` }}>
                <td style={td}><input type="checkbox" checked={sel.has(u.id)} onChange={() => setSel(s => { const x = new Set(s); x.has(u.id) ? x.delete(u.id) : x.add(u.id); return x })} aria-label={`Select ${u.full_name}`} /></td>
                <td style={td}><div style={{ fontWeight: 600 }}>{u.full_name}</div><div style={{ color: C.muted, fontSize: 12 }}>{u.company_name || '—'}</div></td>
                <td style={td}><div>{u.email}</div><div style={{ color: u.phone ? C.sub : C.muted, fontSize: 12 }}>{u.phone || 'No phone number'}{u.phone && !u.whatsapp_number ? ' (not a valid number)' : ''}</div></td>
                <td style={td}><div>{fmt(u.registered_at)}</div><div style={{ color: u.logged_in ? C.green : C.muted, fontSize: 12 }}>{u.logged_in ? `Last login ${fmt(u.last_login)}` : 'Never logged in'}</div></td>
                <td style={td}>
                  {u.gift_expires_at ? <span style={pill('#FFF8E6', '#7A5200')}>🎁 Starter until {fmt(u.gift_expires_at)}</span>
                    : <span style={pill('#F1F5F9', C.sub)}>{String(u.plan || 'free').replace(/^\w/, c => c.toUpperCase())}</span>}
                </td>
                <td style={td}>
                  {u.email_sent_at ? <span style={{ color: C.green, fontSize: 12 }}>✓ Sent {fmt(u.email_sent_at)}</span>
                    : u.email_status === 'failed' ? <span style={{ color: C.red, fontSize: 12 }}>Failed</span>
                    : u.email_status === 'not_configured' ? <span style={{ color: C.amber, fontSize: 12 }}>Email not set up</span>
                    : <span style={{ color: C.muted, fontSize: 12 }}>Not sent</span>}
                </td>
                <td style={td}>
                  {u.whatsapp_marked_at ? <span style={{ color: C.green, fontSize: 12 }}>✓ Sent {fmt(u.whatsapp_marked_at)}</span>
                    : !u.whatsapp_link ? <span style={{ color: C.muted, fontSize: 12 }}>—</span>
                    : opened.has(u.id) ? <button disabled={busy[u.id + 'whatsapp']} onClick={() => act(u, 'whatsapp')} style={btn('#E8FBEF', '#0B7A3B', '1px solid #9BE3B5')}>✓ Mark as sent</button>
                    : <button onClick={() => openWa(u)} style={btn(C.wa)} title="Opens WhatsApp with the message typed — you press send">WhatsApp ↗</button>}
                </td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {!u.gift_expires_at && ['free', 'free_trial', ''].includes(String(u.plan || 'free').toLowerCase()) && (
                      <button disabled={busy[u.id + 'gift']} onClick={() => act(u, 'gift')} style={btn('#fff', '#7A5200', '1px solid #F4D27A')}>🎁 Gift</button>
                    )}
                    <button disabled={busy[u.id + 'email']} onClick={() => act(u, 'email')} style={btn('#fff', C.brand, `1px solid #C7D2FE`)}>{u.email_sent_at ? 'Resend' : '✉ Email'}</button>
                    <button onClick={() => setPreview(u)} style={btn('#fff', C.sub, `1px solid ${C.line}`)}>Preview</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ color: C.muted, fontSize: 12, marginTop: 8 }}>{users.length} of {data?.users?.length || 0} people shown</div>

      {preview && (
        <div onClick={() => setPreview(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.4)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 22, width: '100%', maxWidth: 520 }}>
            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>WhatsApp message for {preview.full_name}</div>
            <div style={{ color: C.muted, fontSize: 12, marginBottom: 12 }}>The email says the same, with a button to open the dashboard.</div>
            <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 14, lineHeight: 1.55, background: '#E7FFDB', borderRadius: 12, padding: 14, margin: 0 }}>{preview.whatsapp_text}</pre>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
              <button onClick={() => navigator.clipboard?.writeText(preview.whatsapp_text).then(() => setNote('Message copied'))} style={btn('#fff', C.sub, `1px solid ${C.line}`)}>Copy text</button>
              <button onClick={() => setPreview(null)} style={btn(C.brand)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const th = { padding: '10px 12px', fontWeight: 600, whiteSpace: 'nowrap' }
const td = { padding: '10px 12px', verticalAlign: 'top' }
const pill = (bg, color) => ({ background: bg, color, borderRadius: 999, padding: '3px 9px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' })
function Box({ tone, children }) {
  const t = { red: ['#FEF2F2', '#FECACA', '#991B1B'], amber: ['#FFFBEB', '#FDE68A', '#92400E'], blue: ['#EEF2FF', '#C7D2FE', '#3730A3'] }[tone]
  return <div style={{ background: t[0], border: `1px solid ${t[1]}`, color: t[2], borderRadius: 12, padding: '10px 14px', fontSize: 13, marginBottom: 12, lineHeight: 1.5 }}>{children}</div>
}
