import { API } from '../../config/api.js'

/* Shared look + API helpers for the Shipments and Clients pages (same style as Communications). */

export const C = { bg: '#F7F8FA', card: '#FFFFFF', line: '#E5E7EB', text: '#0F172A', sub: '#64748B', muted: '#94A3B8',
  accent: '#4F46E5', accentBg: '#EEF2FF', ok: '#16A34A', okBg: '#F0FDF4', warn: '#D97706', warnBg: '#FFFBEB', bad: '#DC2626', badBg: '#FEF2F2' }
export const card = { background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: 20, minWidth: 0 }
export const input = { width: '100%', minWidth: 0, padding: '9px 12px', border: `1px solid ${C.line}`, borderRadius: 9, fontSize: 14,
  fontFamily: 'inherit', boxSizing: 'border-box', background: '#fff', color: C.text }
export const btn = (kind = 'primary') => ({ padding: '9px 16px', borderRadius: 9, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  border: kind === 'primary' ? 'none' : `1px solid ${C.line}`, background: kind === 'primary' ? C.accent : kind === 'danger' ? C.badBg : '#fff',
  color: kind === 'primary' ? '#fff' : kind === 'danger' ? C.bad : C.text, whiteSpace: 'nowrap' })
export const chip = (color, bg) => ({ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20, color, background: bg, whiteSpace: 'nowrap', display: 'inline-block' })
export const label = { display: 'block', fontSize: 12.5, fontWeight: 600, color: C.sub, marginBottom: 4 }

export async function api(path, opts = {}) {
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData
  const res = await fetch(`${API}${path}`, { ...opts, credentials: 'include',
    headers: isForm ? { ...(opts.headers || {}) } : { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}
export const downloadUrl = (shipmentId, docId) => `${API}/api/shipments/${shipmentId}/documents/${docId}/download`

/** Fetch a stored document and save it under its original name. Throws with the server's message on failure. */
export async function saveDocument(shipmentId, doc) {
  const res = await fetch(`${downloadUrl(shipmentId, doc.id)}?disposition=inline`, { credentials: 'include' })
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `Download failed (${res.status})`) }
  const blob = await res.blob()
  if (res.status === 204 || blob.size === 0) throw new Error('The file came back empty. Please try again, or use another browser.')
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = doc.filename || `document-${doc.id}`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export const when = d => (d ? new Date(d).toLocaleString() : '—')
export const day = d => (d ? new Date(d).toLocaleDateString() : '—')
export const dateInput = d => (d ? String(typeof d === 'string' ? d : new Date(d).toISOString()).slice(0, 10) : '')

export const MODES = [['road', 'Road'], ['sea', 'Sea'], ['air', 'Air'], ['rail', 'Rail']]

export function Notice({ msg, onClose }) {
  if (!msg) return null
  const isErr = msg.type === 'error'
  return <div role={isErr ? 'alert' : 'status'} style={{ ...card, padding: '10px 14px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', gap: 12,
    borderColor: isErr ? '#FECACA' : '#BBF7D0', background: isErr ? C.badBg : C.okBg, color: isErr ? C.bad : C.ok, fontSize: 14 }}>
    <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{msg.text}</span>
    <button aria-label="Dismiss" onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit' }}>✕</button></div>
}

export function Field({ label: l, children, span }) {
  return <label style={{ display: 'block', minWidth: 0, gridColumn: span ? '1 / -1' : undefined }}><span style={label}>{l}</span>{children}</label>
}

export const grid2 = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }
