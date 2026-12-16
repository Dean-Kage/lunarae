import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { API } from '../config/api.js'

/* ── Lunarae Communications: WhatsApp Business, shipments, notifications, integrations ── */

const C = { bg: '#F7F8FA', card: '#FFFFFF', line: '#E5E7EB', text: '#0F172A', sub: '#64748B', accent: '#4F46E5', ok: '#16A34A', warn: '#D97706', bad: '#DC2626' }
const card = { background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: 20 }
const input = { width: '100%', padding: '9px 12px', border: `1px solid ${C.line}`, borderRadius: 9, fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' }
const btn = (kind = 'primary') => ({ padding: '9px 16px', borderRadius: 9, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  border: kind === 'primary' ? 'none' : `1px solid ${C.line}`, background: kind === 'primary' ? C.accent : kind === 'danger' ? '#FEF2F2' : '#fff',
  color: kind === 'primary' ? '#fff' : kind === 'danger' ? C.bad : C.text })
const chip = (color, bg) => ({ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20, color, background: bg, whiteSpace: 'nowrap' })

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, { ...opts, credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}
const when = d => (d ? new Date(d).toLocaleString() : '—')

function Notice({ msg, onClose }) {
  if (!msg) return null
  const isErr = msg.type === 'error'
  return <div style={{ ...card, padding: '10px 14px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', gap: 12,
    borderColor: isErr ? '#FECACA' : '#BBF7D0', background: isErr ? '#FEF2F2' : '#F0FDF4', color: isErr ? C.bad : C.ok, fontSize: 14 }}>
    <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{msg.text}</span>
    <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit' }}>✕</button></div>
}

/* ── WhatsApp connection ───────────────────────────────── */
function Connection({ isOwner, notify }) {
  const [st, setSt] = useState(null)
  const [f, setF] = useState({ waba_id: '', phone_number_id: '', access_token: '' })
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api('/api/whatsapp/integration').then(setSt).catch(e => notify('error', e.message)), [notify])
  useEffect(() => { load() }, [load])
  const run = async (fn, ok) => { setBusy(true); try { await fn(); notify('ok', ok); load() } catch (e) { notify('error', e.message) } finally { setBusy(false) } }
  return <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
    <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 12 }}>Connection status</div>
      {!st ? 'Loading…' : st.connected ? <>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
          <span style={chip(C.ok, '#F0FDF4')}>CONNECTED</span>
          <span style={chip(st.mode === 'live' ? C.ok : C.warn, st.mode === 'live' ? '#F0FDF4' : '#FFFBEB')}>{st.mode === 'live' ? 'LIVE' : 'MOCK MODE — nothing is sent'}</span></div>
        <div style={{ fontSize: 14, lineHeight: 1.8, color: C.sub }}>
          Number: <b style={{ color: C.text }}>{st.display_phone || st.phone_number_id}</b><br />
          Business name: <b style={{ color: C.text }}>{st.verified_name || '—'}</b><br />
          WABA id: {st.waba_id} · Token {st.token_hint}<br />Last health check: {when(st.last_health_at)}
          {st.last_error && <div style={{ color: C.bad }}>Last error: {st.last_error}</div>}</div>
        {isOwner && <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button style={btn('secondary')} disabled={busy} onClick={() => run(async () => { const r = await api('/api/whatsapp/integration/test', { method: 'POST' }); if (!r.ok) throw new Error(r.error) }, 'Connection is healthy')}>Test connection</button>
          <button style={btn('danger')} disabled={busy} onClick={() => window.confirm('Disconnect WhatsApp? Notifications and the assistant will stop.') && run(() => api('/api/whatsapp/integration', { method: 'DELETE' }), 'WhatsApp disconnected')}>Disconnect</button></div>}
      </> : <div style={{ color: C.sub, fontSize: 14 }}>WhatsApp Business is not connected yet.</div>}
    </div>
    {isOwner && <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>{st && st.connected ? 'Replace credentials' : 'Connect WhatsApp Business'}</div>
      <div style={{ fontSize: 13, color: C.sub, marginBottom: 14 }}>From Meta Business Manager → WhatsApp Manager. The access token is encrypted and never shown again.</div>
      {[['waba_id', 'WhatsApp Business Account ID'], ['phone_number_id', 'Phone number ID'], ['access_token', 'System-user access token']].map(([k, l]) =>
        <label key={k} style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 10 }}>{l}
          <input style={{ ...input, marginTop: 4 }} type={k === 'access_token' ? 'password' : 'text'} value={f[k]} autoComplete="off"
            onChange={e => setF({ ...f, [k]: e.target.value })} /></label>)}
      <button style={btn()} disabled={busy} onClick={() => run(async () => { await api('/api/whatsapp/integration', { method: 'POST', body: JSON.stringify(f) }); setF({ waba_id: '', phone_number_id: '', access_token: '' }) }, 'WhatsApp connected')}>Connect</button>
    </div>}
  </div>
}

/* ── Inbox ─────────────────────────────────────────────── */
function Inbox({ notify }) {
  const [convs, setConvs] = useState([]); const [sel, setSel] = useState(null); const [msgs, setMsgs] = useState([]); const [text, setText] = useState('')
  const load = useCallback(() => api('/api/whatsapp/conversations').then(d => setConvs(d.conversations)).catch(e => notify('error', e.message)), [notify])
  const open = useCallback(c => { setSel(c); api(`/api/whatsapp/conversations/${c.id}/messages`).then(d => setMsgs(d.messages)).catch(e => notify('error', e.message)) }, [notify])
  useEffect(() => { load() }, [load])
  const act = async (path, body, ok) => { try { await api(path, { method: 'POST', body: JSON.stringify(body || {}) }); notify('ok', ok); await load(); if (sel) open(sel) } catch (e) { notify('error', e.message) } }
  return <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 300px) 1fr', gap: 16 }}>
    <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
      {convs.length === 0 && <div style={{ padding: 20, color: C.sub, fontSize: 14 }}>No conversations yet.</div>}
      {convs.map(c => <div key={c.id} onClick={() => open(c)} style={{ padding: '12px 16px', borderBottom: `1px solid ${C.line}`, cursor: 'pointer', background: sel && sel.id === c.id ? '#EEF2FF' : '#fff' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b style={{ fontSize: 14 }}>{c.profile_name || c.wa_id}</b>
          <span style={chip(c.status === 'human' ? C.warn : C.accent, c.status === 'human' ? '#FFFBEB' : '#EEF2FF')}>{c.status === 'human' ? 'AGENT' : 'AI'}</span></div>
        <div style={{ fontSize: 12, color: C.sub }}>+{c.wa_id} · {when(c.last_message_at)}</div></div>)}
    </div>
    <div style={{ ...card, display: 'flex', flexDirection: 'column', minHeight: 420 }}>
      {!sel ? <div style={{ color: C.sub, fontSize: 14 }}>Select a conversation.</div> : <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
          <b>{sel.profile_name || sel.wa_id}</b>
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={btn('secondary')} onClick={() => act(`/api/whatsapp/conversations/${sel.id}/assign`, {}, 'Assigned to you — the assistant is paused')}>Take over</button>
            <button style={btn('secondary')} onClick={() => act(`/api/whatsapp/conversations/${sel.id}/resume-ai`, {}, 'Assistant resumed')}>Resume AI</button></div></div>
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, padding: '4px 0' }}>
          {msgs.map(m => <div key={m.id} style={{ alignSelf: m.direction === 'in' ? 'flex-start' : 'flex-end', maxWidth: '78%',
            background: m.direction === 'in' ? '#F1F5F9' : m.sent_by === 'agent' ? '#EEF2FF' : '#F5F3FF', borderRadius: 12, padding: '8px 12px', fontSize: 14, whiteSpace: 'pre-wrap' }}>
            <div style={{ fontSize: 11, color: C.sub, marginBottom: 2 }}>{m.sent_by === 'ai' ? 'Lunarae assistant' : m.sent_by} · {when(m.created_at)} {m.direction === 'out' && `· ${m.status}`}</div>
            {m.body || `[${m.msg_type}]`}</div>)}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <input style={input} value={text} placeholder="Reply as an agent (within 24 h of the customer's last message)" onChange={e => setText(e.target.value)} />
          <button style={btn()} onClick={() => text.trim() && act(`/api/whatsapp/conversations/${sel.id}/reply`, { text }, 'Reply sent').then(() => setText(''))}>Send</button></div>
      </>}
    </div>
  </div>
}

/* ── Notifications ─────────────────────────────────────── */
function Notifications({ isOwner, notify }) {
  const [rules, setRules] = useState([]); const [logs, setLogs] = useState([])
  const load = useCallback(() => {
    api('/api/whatsapp/notification-rules').then(d => setRules(d.rules)).catch(e => notify('error', e.message))
    api('/api/whatsapp/notifications').then(d => setLogs(d.notifications)).catch(() => {})
  }, [notify])
  useEffect(() => { load() }, [load])
  const save = async r => { try { await api(`/api/whatsapp/notification-rules/${r.event_type}`, { method: 'PUT', body: JSON.stringify(r) }); notify('ok', `${r.label}: saved`); load() } catch (e) { notify('error', e.message) } }
  return <div style={{ display: 'grid', gap: 16 }}>
    <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>Shipment notification rules</div>
      <div style={{ fontSize: 13, color: C.sub, marginBottom: 12 }}>Business-initiated WhatsApp messages must use a template approved by Meta. Template parameters: 1 reference · 2 status · 3 location · 4 time.</div>
      {rules.map(r => <div key={r.event_type} style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 80px 90px', gap: 8, alignItems: 'center', padding: '8px 0', borderTop: `1px solid ${C.line}` }}>
        <span style={{ fontSize: 14 }}><b>{r.label}</b> {r.essential && <span style={chip(C.warn, '#FFFBEB')}>ESSENTIAL</span>}</span>
        <input style={input} disabled={!isOwner} placeholder="approved_template_name" defaultValue={r.template_name || ''} onBlur={e => { r.template_name = e.target.value }} />
        <input style={input} disabled={!isOwner} defaultValue={r.language || 'en'} onBlur={e => { r.language = e.target.value }} />
        <button style={btn(r.enabled ? 'secondary' : 'primary')} disabled={!isOwner} onClick={() => save({ ...r, enabled: !r.enabled })}>{r.enabled ? 'Disable' : 'Enable'}</button></div>)}
    </div>
    <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 12 }}>Delivery report</div>
      {logs.length === 0 ? <div style={{ color: C.sub, fontSize: 14 }}>No notifications sent yet.</div> :
        logs.slice(0, 100).map(l => <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '6px 0', borderTop: `1px solid ${C.line}`, gap: 8 }}>
          <span>+{l.wa_id} · {l.template_name} · attempt {l.attempts}{l.error ? ` · ${l.error}` : ''}</span>
          <span style={chip(['failed'].includes(l.status) ? C.bad : ['sent', 'delivered', 'read'].includes(l.status) ? C.ok : C.sub, '#F8FAFC')}>{l.status.toUpperCase()}</span></div>)}
    </div>
  </div>
}

/* ── Integrations ──────────────────────────────────────── */
function Integrations({ isOwner, notify }) {
  const [keys, setKeys] = useState([]); const [hooks, setHooks] = useState([]); const [adapters, setAdapters] = useState([]); const [secret, setSecret] = useState(null)
  const [kf, setKf] = useState({ name: '', scopes: ['shipments:read'] }); const [url, setUrl] = useState('')
  const load = useCallback(() => {
    api('/api/integrations/adapters').then(d => setAdapters(d.adapters)).catch(() => {})
    if (isOwner) { api('/api/integrations/api-keys').then(d => setKeys(d.keys)).catch(() => {}); api('/api/integrations/webhooks').then(d => setHooks(d.webhooks)).catch(() => {}) }
  }, [isOwner])
  useEffect(() => { load() }, [load])
  const go = async (fn, ok) => { try { const r = await fn(); if (r && (r.key || r.secret)) setSecret(r.key || r.secret); notify('ok', ok); load() } catch (e) { notify('error', e.message) } }
  const ALL = ['shipments:read', 'shipments:write', 'events:write']
  return <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))' }}>
    {secret && <div style={{ ...card, gridColumn: '1 / -1', borderColor: '#FDE68A', background: '#FFFBEB' }}>
      <b>Copy this now — it will not be shown again:</b><div style={{ fontFamily: 'monospace', wordBreak: 'break-all', marginTop: 6 }}>{secret}</div>
      <button style={{ ...btn('secondary'), marginTop: 8 }} onClick={() => setSecret(null)}>I have stored it safely</button></div>}
    {isOwner && <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 12 }}>API keys (ERP / CRM / TMS)</div>
      <input style={{ ...input, marginBottom: 8 }} placeholder="Key name, e.g. Sage sync" value={kf.name} onChange={e => setKf({ ...kf, name: e.target.value })} />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13, marginBottom: 10 }}>{ALL.map(s => <label key={s}><input type="checkbox" checked={kf.scopes.includes(s)}
        onChange={e => setKf({ ...kf, scopes: e.target.checked ? [...kf.scopes, s] : kf.scopes.filter(x => x !== s) })} /> {s}</label>)}</div>
      <button style={btn()} onClick={() => go(() => api('/api/integrations/api-keys', { method: 'POST', body: JSON.stringify(kf) }), 'API key created')}>Create key</button>
      {keys.map(k => <div key={k.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '8px 0', borderTop: `1px solid ${C.line}`, marginTop: 8, gap: 8 }}>
        <span><b>{k.name}</b> · {k.key_prefix}… · {(k.scopes || []).join(', ')}{k.revoked_at ? ' · revoked' : ''}</span>
        {!k.revoked_at && <span style={{ display: 'flex', gap: 6 }}>
          <button style={btn('secondary')} onClick={() => go(() => api(`/api/integrations/api-keys/${k.id}/rotate`, { method: 'POST' }), 'Key rotated')}>Rotate</button>
          <button style={btn('danger')} onClick={() => go(() => api(`/api/integrations/api-keys/${k.id}`, { method: 'DELETE' }), 'Key revoked')}>Revoke</button></span>}</div>)}
    </div>}
    {isOwner && <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 12 }}>Outbound webhooks</div>
      <div style={{ display: 'flex', gap: 8 }}><input style={input} placeholder="https://your-system.example.com/lunarae" value={url} onChange={e => setUrl(e.target.value)} />
        <button style={btn()} onClick={() => go(() => api('/api/integrations/webhooks', { method: 'POST', body: JSON.stringify({ url }) }), 'Webhook added')}>Add</button></div>
      <div style={{ fontSize: 12, color: C.sub, marginTop: 6 }}>Signed with X-Lunarae-Signature (HMAC-SHA256). HTTPS only.</div>
      {hooks.map(h => <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '8px 0', borderTop: `1px solid ${C.line}`, marginTop: 8, gap: 8 }}>
        <span style={{ wordBreak: 'break-all' }}>{h.url}<br /><span style={{ color: C.sub }}>{(h.events || []).join(', ')}</span></span>
        <button style={btn('danger')} onClick={() => go(() => api(`/api/integrations/webhooks/${h.id}`, { method: 'DELETE' }), 'Webhook removed')}>Remove</button></div>)}
    </div>}
    <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 12 }}>Connectors</div>
      {adapters.map(a => <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: `1px solid ${C.line}`, fontSize: 14, gap: 8 }}>
        <span><b>{a.name}</b><br /><span style={{ fontSize: 12, color: C.sub }}>{a.description || a.category}</span></span>
        <span style={chip(a.status === 'available' ? C.ok : C.sub, a.status === 'available' ? '#F0FDF4' : '#F1F5F9')}>{a.status === 'available' ? 'AVAILABLE' : 'COMING SOON'}</span></div>)}
    </div>
  </div>
}

export default function Communications() {
  const { user } = useAuth()
  const isOwner = user && ['company_owner', 'super_admin'].includes(user.role)
  const [tab, setTab] = useState('whatsapp')
  const [msg, setMsg] = useState(null)
  const notify = useCallback((type, text) => setMsg({ type, text }), [])
  const TABS = [['whatsapp', 'WhatsApp'], ['inbox', 'Inbox'], ['notifications', 'Notifications'], ['integrations', 'Integrations']]
  return <div style={{ padding: 24, background: C.bg, minHeight: '100%', color: C.text, fontFamily: "'Inter', sans-serif" }}>
    <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>Communications</div>
    <div style={{ fontSize: 14, color: C.sub, marginBottom: 18 }}>WhatsApp Business, customer notifications and integrations. Shipment files are now on the <a href="/shipments" style={{ color: C.accent }}>Shipments</a> page.</div>
    <div style={{ display: 'flex', gap: 6, marginBottom: 18, flexWrap: 'wrap' }}>
      {TABS.map(([id, l]) => <button key={id} onClick={() => setTab(id)} style={{ ...btn(tab === id ? 'primary' : 'secondary'), padding: '7px 14px' }}>{l}</button>)}</div>
    <Notice msg={msg} onClose={() => setMsg(null)} />
    {tab === 'whatsapp' && <Connection isOwner={isOwner} notify={notify} />}
    {tab === 'inbox' && <Inbox notify={notify} />}
    {tab === 'notifications' && <Notifications isOwner={isOwner} notify={notify} />}
    {tab === 'integrations' && <Integrations isOwner={isOwner} notify={notify} />}
  </div>
}
