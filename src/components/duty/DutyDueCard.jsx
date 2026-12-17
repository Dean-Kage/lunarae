/* Dashboard card: unpaid duty assessments (ZIMRA Public Notice 72 of 2026 — pay within 7 days).
   Hidden until the company has something to pay, or while the tracker is not installed on the server. */
import { useEffect, useState } from 'react'

const fmt = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function DutyDueCard({ onNavigate }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    fetch('/api/duty-tracker/summary', { credentials: 'include' }).then(r => (r.ok ? r.json() : null)).then(setD).catch(() => {})
  }, [])
  if (!d || !d.summary || !d.summary.open) return null
  const s = d.summary
  const urgent = s.overdue + s.due_today
  const color = urgent ? '#B91C1C' : s.due_soon ? '#B45309' : '#0F766E'
  const bg = urgent ? '#FEF2F2' : s.due_soon ? '#FFFBEB' : '#F0FDFA'
  return (
    <div style={{ background: bg, border: `1px solid ${color}33`, borderRadius: 14, padding: '14px 16px', marginBottom: 18, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 800, color, letterSpacing: '.03em', textTransform: 'uppercase' }}>Duty to pay · 7-day rule</div>
        <div style={{ fontSize: 15, fontWeight: 800, color: '#0F172A', marginTop: 3 }}>
          {urgent ? `${urgent} assessment${urgent === 1 ? '' : 's'} on or past the last day` : `${s.open} unpaid assessment${s.open === 1 ? '' : 's'}`}
          {s.due_soon && urgent ? ` · ${s.due_soon} due soon` : ''}
        </div>
        {d.next && d.next[0] && (
          <div style={{ fontSize: 12.5, color: '#475569', marginTop: 2 }}>
            Next: {d.next[0].client_name || 'Assessment'} — {d.next[0].label.toLowerCase()} (last day {fmt(d.next[0].due_date)})
          </div>
        )}
      </div>
      <button onClick={() => onNavigate && onNavigate('duties')}
        style={{ border: 'none', background: color, color: '#fff', borderRadius: 10, padding: '9px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
        Open duty tracker
      </button>
    </div>
  )
}
