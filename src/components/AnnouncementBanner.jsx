/* Site-wide announcement set by the super admin (Admin → System Settings → Announcement banner).
   Shown to signed-in users as a small bar at the bottom of the screen; "Dismiss" hides that message
   for the rest of the browser session (a new message shows again). */
import { useEffect, useState } from 'react'

const KEY = 'lunarae_announcement_dismissed'

export default function AnnouncementBanner() {
  const [a, setA] = useState(null)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/settings/public', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null)).then(d => { if (alive) setA(d?.announcement || null) }).catch(() => {})
    load()
    const t = setInterval(load, 5 * 60 * 1000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  useEffect(() => {
    try { setHidden(!!a && sessionStorage.getItem(KEY) === a.text) } catch { setHidden(false) }
  }, [a])

  if (!a || hidden) return null
  const warn = a.tone === 'warning'
  return (
    <div role="status" style={{ position: 'fixed', left: '50%', bottom: 16, transform: 'translateX(-50%)', zIndex: 900, width: 'min(640px, calc(100vw - 24px))',
      display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px 10px 16px', borderRadius: 12, fontSize: 13.5, fontWeight: 600, lineHeight: 1.4,
      background: warn ? '#FFFBEB' : '#EFF6FF', color: warn ? '#92400E' : '#1E40AF', border: `1px solid ${warn ? '#FDE68A' : '#BFDBFE'}`, boxShadow: '0 8px 24px rgba(15,23,42,.12)' }}>
      <span style={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}>{a.text}</span>
      <button onClick={() => { try { sessionStorage.setItem(KEY, a.text) } catch { /* private mode */ } setHidden(true) }}
        style={{ border: 'none', background: 'transparent', color: 'inherit', fontWeight: 700, fontSize: 12.5, cursor: 'pointer', padding: '4px 6px', flexShrink: 0 }}>
        Dismiss
      </button>
    </div>
  )
}
