import { useState, useEffect } from 'react'
import { Clock, CheckCircle, AlertCircle, Upload, FileSearch, FileText,
         ShieldCheck, Send, Download, Wrench, XCircle } from 'lucide-react'

const C = {
  panel:  'rgba(10,18,32,0.85)',
  border: 'rgba(30,58,95,0.55)',
  gold:   '#e9ba4c',
  green:  '#4ade80',
  yellow: '#fbbf24',
  red:    '#f87171',
  blue:   '#60a5fa',
  muted:  '#45607a',
  text:   '#eef2f7',
  sub:    '#8fa3bd',
}

const STATUS_META = {
  uploaded:   { icon: Upload,      color: C.blue,   label: 'Uploaded' },
  extracted:  { icon: FileSearch,  color: C.blue,   label: 'Extracted' },
  detected:   { icon: FileText,    color: C.gold,   label: 'Document Detected' },
  parsed:     { icon: FileText,    color: C.gold,   label: 'Parsed' },
  validated:  { icon: CheckCircle, color: C.green,  label: 'Validated' },
  ingested:   { icon: CheckCircle, color: C.green,  label: 'Intelligence Ready' },
  corrected:  { icon: Wrench,      color: C.yellow, label: 'Corrected' },
  repaired:   { icon: Wrench,      color: C.yellow, label: 'Repaired' },
  approved:   { icon: ShieldCheck, color: C.green,  label: 'Approved' },
  classified: { icon: ShieldCheck, color: C.green,  label: 'Classified' },
  boe_generated: { icon: FileText, color: C.gold,   label: 'BOE Generated' },
  submitted:  { icon: Send,        color: C.green,  label: 'Submitted' },
  exported:   { icon: Download,    color: C.green,  label: 'Exported' },
  error:      { icon: XCircle,     color: C.red,    label: 'Error' },
}

function formatTs(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  if (isNaN(d)) return ts
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function EventDot({ status }) {
  const meta  = STATUS_META[status] || { icon: Clock, color: C.muted, label: status }
  const Icon  = meta.icon
  return (
    <div style={{
      width: 28, height: 28, borderRadius: '50%',
      background: `${meta.color}18`,
      border: `2px solid ${meta.color}50`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      flexShrink: 0,
    }}>
      <Icon size={13} style={{ color: meta.color }} />
    </div>
  )
}

function TimelineEvent({ event, isLast }) {
  const meta  = STATUS_META[event.status] || { color: C.muted, label: event.status }
  return (
    <div style={{ display: 'flex', gap: 10, position: 'relative' }}>
      {/* Vertical line */}
      {!isLast && (
        <div style={{
          position: 'absolute', left: 13, top: 28, bottom: -4,
          width: 2, background: `${C.border}`, zIndex: 0,
        }} />
      )}

      <EventDot status={event.status} />

      <div style={{ flex: 1, paddingBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: meta.color }}>
            {meta.label || event.status}
          </span>
          <span style={{ fontSize: 10, color: C.muted }}>
            {formatTs(event.ts)}
          </span>
        </div>
        {event.detail && (
          <div style={{ fontSize: 11, color: C.sub, marginTop: 1 }}>
            {event.detail}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * DocumentTimeline
 *
 * Shows the audit timeline for an uploaded document.
 *
 * Props:
 *   uploadId  — UUID returned by /ingest
 *   token     — auth token
 *   inline    — if true, don't fetch (use events prop)
 *   events    — pre-loaded events array (when inline=true)
 */
export default function DocumentTimeline({ uploadId, token, inline, events: propEvents }) {
  const [timeline, setTimeline] = useState(null)
  const [loading,  setLoading]  = useState(false)

  useEffect(() => {
    if (!uploadId || inline) return
    setLoading(true)
    fetch(`/api/invoice/timeline/${uploadId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.json())
      .then(data => setTimeline(data.timeline))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [uploadId, token, inline])

  const events = inline ? (propEvents || []) : (timeline?.events || [])

  if (!events.length && !loading) return null

  return (
    <div style={{
      background: C.panel,
      border: `1px solid ${C.border}`,
      borderRadius: 10,
      padding: '14px 16px',
      marginBottom: 14,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
        <Clock size={13} style={{ color: C.gold }} />
        <span style={{ fontSize: 12, fontWeight: 700, color: C.gold }}>
          Document Timeline
        </span>
        {timeline?.filename && (
          <span style={{ fontSize: 10, color: C.muted, marginLeft: 4 }}>
            {timeline.filename}
          </span>
        )}
      </div>

      {loading && (
        <div style={{ fontSize: 11, color: C.muted }}>Loading timeline…</div>
      )}

      {!loading && events.length > 0 && (
        <div>
          {events.map((ev, i) => (
            <TimelineEvent key={i} event={ev} isLast={i === events.length - 1} />
          ))}
        </div>
      )}

      {!loading && timeline && (
        <div style={{
          marginTop: 8, paddingTop: 8,
          borderTop: `1px solid ${C.border}`,
          display: 'flex', gap: 16, flexWrap: 'wrap',
        }}>
          {timeline.readinessScore > 0 && (
            <span style={{ fontSize: 10, color: C.sub }}>
              Readiness: <strong style={{ color: timeline.readinessScore >= 80 ? C.green : timeline.readinessScore >= 60 ? C.yellow : C.red }}>
                {timeline.readinessScore}/100
              </strong>
            </span>
          )}
          {timeline.rowCount > 0 && (
            <span style={{ fontSize: 10, color: C.sub }}>
              Rows: <strong style={{ color: C.text }}>{timeline.rowCount}</strong>
            </span>
          )}
          {timeline.currency && (
            <span style={{ fontSize: 10, color: C.sub }}>
              Currency: <strong style={{ color: C.text }}>{timeline.currency}</strong>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
