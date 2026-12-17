/* Admin → System Settings.
   1. Settings you can change (saved in the database, every change kept in a history):
      announcement banner, sign-ups on/off, supplier "Look up online" on/off + daily limit.
   2. System health (read only): what is configured on the server — never shows keys or passwords.
   Secrets (API keys, SMTP password, Paynow key) stay in server/.env and are changed there. */
import { useCallback, useEffect, useMemo, useState } from 'react'

const C = { text: '#0F172A', sub: '#475569', muted: '#94A3B8', line: '#E8EAED', brand: '#6A45F5', green: '#0F9D8A', amber: '#B45309', red: '#DC2626' }
const api = (url, method = 'GET', body) => fetch(url, { method, credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || d.message || `Request failed (${r.status})`); return d })
const btn = (bg, color = '#fff', border = 'none') => ({ border, background: bg, color, borderRadius: 10, padding: '9px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' })
const card = { background: '#fff', border: `1px solid ${C.line}`, borderRadius: 14, padding: '16px 18px', marginBottom: 16 }
const STATE = { ok: { dot: C.green, label: 'OK' }, warn: { dot: C.amber, label: 'Check' }, off: { dot: C.muted, label: 'Off' } }
const show = v => (typeof v === 'boolean' ? (v ? 'On' : 'Off') : v === '' || v == null ? '(empty)' : String(v))

function Toggle({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      style={{ width: 42, height: 24, borderRadius: 999, border: 'none', cursor: 'pointer', position: 'relative', flexShrink: 0, background: on ? C.green : '#CBD5E1', transition: 'background .15s' }}>
      <span style={{ position: 'absolute', top: 3, left: on ? 21 : 3, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left .15s', boxShadow: '0 1px 2px rgba(0,0,0,.2)' }}/>
    </button>
  )
}

function Field({ def, value, onChange }) {
  const id = `set-${def.key}`
  let input
  if (def.type === 'bool') input = <Toggle on={!!value} onChange={onChange} label={def.label}/>
  else if (def.type === 'int') input = <input id={id} type="number" min={def.min} max={def.max} value={value ?? ''} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))}
    style={{ width: 110, padding: '8px 10px', border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13 }}/>
  else if (def.type === 'choice') input = (
    <select id={id} value={value} onChange={e => onChange(e.target.value)} style={{ padding: '8px 10px', border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, background: '#fff' }}>
      {def.choices.map(c => <option key={c} value={c}>{c}</option>)}
    </select>)
  else input = (
    <div style={{ width: '100%' }}>
      <textarea id={id} value={value ?? ''} maxLength={def.max} rows={2} onChange={e => onChange(e.target.value)}
        style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }}/>
      <div style={{ fontSize: 11, color: C.muted, textAlign: 'right' }}>{(value || '').length}/{def.max}</div>
    </div>)
  const wide = def.type === 'text'
  return (
    <div style={{ display: 'flex', flexDirection: wide ? 'column' : 'row', alignItems: wide ? 'stretch' : 'center', gap: wide ? 6 : 14, padding: '12px 0', borderTop: `1px solid ${C.line}` }}>
      <label htmlFor={id} style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 650, color: C.text }}>{def.label}</div>
        {def.help && <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>{def.help}</div>}
      </label>
      {input}
    </div>
  )
}

export default function SystemSettingsAdmin() {
  const [data, setData] = useState(null)
  const [draft, setDraft] = useState({})
  const [history, setHistory] = useState([])
  const [note, setNote] = useState(null)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState('')

  const load = useCallback(async () => {
    try {
      const d = await api('/api/admin/settings')
      setData(d); setDraft(d.values); setLoadError('')
      api('/api/admin/settings/history').then(h => setHistory(h.history || [])).catch(() => {})
    } catch (e) { setLoadError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const changed = useMemo(() => (data ? Object.keys(draft).filter(k => JSON.stringify(draft[k]) !== JSON.stringify(data.values[k])) : []), [draft, data])
  const groups = useMemo(() => {
    const g = new Map()
    for (const d of data?.definitions || []) { if (!g.has(d.group)) g.set(d.group, []); g.get(d.group).push(d) }
    return [...g.entries()]
  }, [data])
  const statusGroups = useMemo(() => {
    const g = new Map()
    for (const s of data?.status?.items || []) { if (!g.has(s.group)) g.set(s.group, []); g.get(s.group).push(s) }
    return [...g.entries()]
  }, [data])

  const save = async () => {
    const defs = new Map(data.definitions.map(d => [d.key, d]))
    const lines = changed.map(k => `• ${defs.get(k).label}: ${show(data.values[k])} → ${show(draft[k])}`)
    if (!window.confirm(`Save these changes? They apply to everyone within about 30 seconds.\n\n${lines.join('\n')}`)) return
    setBusy(true); setNote(null)
    try {
      const changes = Object.fromEntries(changed.map(k => [k, draft[k]]))
      const d = await api('/api/admin/settings', 'PUT', { changes })
      setData(x => ({ ...x, values: d.values })); setDraft(d.values)
      setNote({ ok: true, text: d.changed.length ? `Saved ${d.changed.length} change${d.changed.length === 1 ? '' : 's'}.` : 'Nothing changed.' })
      api('/api/admin/settings/history').then(h => setHistory(h.history || [])).catch(() => {})
    } catch (e) { setNote({ ok: false, text: e.message }) }
    setBusy(false)
  }

  if (loadError) return <div style={{ ...card, color: C.red }}>Could not load settings: {loadError} <button onClick={load} style={{ ...btn('#fff', C.text, `1px solid ${C.line}`), marginLeft: 8 }}>Try again</button></div>
  if (!data) return <div style={{ ...card, color: C.sub }}>Loading settings…</div>

  const banner = draft['announcement.enabled'] && draft['announcement.text']
  return (
    <div style={{ maxWidth: 880 }}>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: C.text, margin: 0 }}>System Settings</h2>
        <div style={{ fontSize: 13, color: C.sub, marginTop: 4 }}>Platform-wide switches, and a health check of the server. Keys and passwords are not shown or changed here — they live in the server's .env file.</div>
      </div>

      {data.storage_warning && (
        <div style={{ ...card, background: '#FFFBEB', borderColor: '#FDE68A', color: C.amber, fontSize: 13 }}>
          {data.storage_warning}. Until then every setting uses its default and can't be saved.
        </div>
      )}

      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 4 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.text, flex: 1 }}>Settings</div>
          {changed.length > 0 && <button onClick={() => { setDraft(data.values); setNote(null) }} style={btn('#fff', C.text, `1px solid ${C.line}`)} disabled={busy}>Undo</button>}
          <button onClick={save} disabled={busy || !changed.length || !!data.storage_warning}
            style={{ ...btn(changed.length && !data.storage_warning ? C.brand : '#CBD5E1'), cursor: changed.length ? 'pointer' : 'default' }}>
            {busy ? 'Saving…' : changed.length ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'Saved'}
          </button>
        </div>
        {note && <div role="status" style={{ fontSize: 13, color: note.ok ? C.green : C.red, margin: '6px 0' }}>{note.text}</div>}
        {groups.map(([group, defs]) => (
          <div key={group} style={{ marginTop: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.04em', textTransform: 'uppercase', color: C.muted }}>{group}</div>
            {defs.map(def => <Field key={def.key} def={def} value={draft[def.key]} onChange={v => setDraft(d => ({ ...d, [def.key]: v }))}/>)}
            {group === 'Announcement banner' && banner && (
              <div style={{ fontSize: 12, color: C.sub, paddingBottom: 6 }}>
                Preview:
                <div style={{ marginTop: 6, padding: '9px 14px', borderRadius: 10, fontSize: 13, fontWeight: 600,
                  background: draft['announcement.tone'] === 'warning' ? '#FFFBEB' : '#EFF6FF', color: draft['announcement.tone'] === 'warning' ? '#92400E' : '#1E40AF',
                  border: `1px solid ${draft['announcement.tone'] === 'warning' ? '#FDE68A' : '#BFDBFE'}` }}>{draft['announcement.text']}</div>
              </div>
            )}
          </div>
        ))}
      </div>

      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.text, flex: 1 }}>System health</div>
          <button onClick={load} style={btn('#fff', C.text, `1px solid ${C.line}`)}>Refresh</button>
        </div>
        <div style={{ fontSize: 12, color: C.sub, margin: '4px 0 8px' }}>
          Node {data.status.server.node} · up {Math.floor(data.status.server.uptime_seconds / 3600)} h {Math.floor((data.status.server.uptime_seconds % 3600) / 60)} min
          {data.status.server.site_url ? ` · ${data.status.server.site_url}` : ''} · Nothing here contacts outside services.
        </div>
        {statusGroups.map(([group, items]) => (
          <div key={group} style={{ marginTop: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.04em', textTransform: 'uppercase', color: C.muted, marginBottom: 2 }}>{group}</div>
            {items.map(s => (
              <div key={s.name} style={{ display: 'flex', gap: 10, alignItems: 'baseline', padding: '8px 0', borderTop: `1px solid ${C.line}`, flexWrap: 'wrap' }}>
                <span aria-hidden style={{ width: 9, height: 9, borderRadius: '50%', background: STATE[s.state]?.dot || C.muted, flexShrink: 0, transform: 'translateY(-1px)' }}/>
                <span style={{ fontSize: 13.5, fontWeight: 650, color: C.text, minWidth: 190 }}>{s.name}</span>
                <span style={{ fontSize: 13, color: s.state === 'warn' ? C.amber : C.sub, flex: 1, minWidth: 180 }}>
                  <span style={{ position: 'absolute', left: -9999 }}>{STATE[s.state]?.label}: </span>{s.detail}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div style={card}>
        <div style={{ fontSize: 15, fontWeight: 800, color: C.text, marginBottom: 6 }}>Recent changes</div>
        {history.length === 0 ? <div style={{ fontSize: 13, color: C.sub }}>No changes yet.</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead><tr style={{ textAlign: 'left', color: C.muted }}>
                <th style={{ padding: '6px 8px 6px 0' }}>When</th><th style={{ padding: '6px 8px' }}>Setting</th><th style={{ padding: '6px 8px' }}>Change</th><th style={{ padding: '6px 0 6px 8px' }}>By</th>
              </tr></thead>
              <tbody>{history.map(h => (
                <tr key={h.id} style={{ borderTop: `1px solid ${C.line}`, color: C.text }}>
                  <td style={{ padding: '7px 8px 7px 0', whiteSpace: 'nowrap', color: C.sub }}>{new Date(h.changed_at).toLocaleString()}</td>
                  <td style={{ padding: '7px 8px' }}>{h.label}</td>
                  <td style={{ padding: '7px 8px', wordBreak: 'break-word' }}>{show(h.old_value)} → <b>{show(h.new_value)}</b></td>
                  <td style={{ padding: '7px 0 7px 8px', whiteSpace: 'nowrap' }}>{h.changed_by_name || '—'}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
