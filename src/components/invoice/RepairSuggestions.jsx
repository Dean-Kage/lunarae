import { useState } from 'react'
import { CheckCircle, XCircle, Wrench, ChevronDown, ChevronUp, Zap } from 'lucide-react'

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

const TYPE_LABELS = {
  merged_token:      'Merged Token Detected',
  math_mismatch:     'Math Mismatch',
  missing_description: 'Missing Description',
  zero_value:        'Zero Value',
  currency_mismatch: 'Currency Mismatch',
  duplicate_product: 'Duplicate Product',
}

const SEVERITY_COLORS = {
  HIGH:   C.red,
  MEDIUM: C.yellow,
  LOW:    C.blue,
}

function SuggestionCard({ suggestion, onAccept, onReject, accepted, rejected }) {
  const [expanded, setExpanded] = useState(suggestion.severity === 'HIGH')
  const color = SEVERITY_COLORS[suggestion.severity] || C.muted

  const isDone = accepted || rejected

  return (
    <div style={{
      border: `1px solid ${color}35`,
      borderRadius: 8,
      marginBottom: 8,
      overflow: 'hidden',
      opacity: isDone ? 0.6 : 1,
      transition: 'opacity 0.2s',
    }}>
      {/* Card header */}
      <div
        onClick={() => !isDone && setExpanded(e => !e)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '8px 12px',
          background: isDone ? 'rgba(255,255,255,0.03)' : `${color}10`,
          cursor: isDone ? 'default' : 'pointer',
        }}
      >
        <Wrench size={13} style={{ color, flexShrink: 0 }} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color }}>
            {TYPE_LABELS[suggestion.type] || suggestion.type}
          </div>
          <div style={{ fontSize: 10, color: C.sub, marginTop: 1 }}>
            Confidence: {suggestion.confidence}%
            {suggestion.autoApply && (
              <span style={{ marginLeft: 6, color: C.green }}>
                <Zap size={9} style={{ display: 'inline', verticalAlign: 'middle' }} /> Auto-applicable
              </span>
            )}
          </div>
        </div>

        {!isDone && (
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={(e) => { e.stopPropagation(); onAccept(suggestion) }}
              style={{
                background: 'rgba(74,222,128,0.15)', border: '1px solid rgba(74,222,128,0.3)',
                borderRadius: 5, padding: '3px 8px', cursor: 'pointer',
                fontSize: 11, color: C.green, fontWeight: 600,
                display: 'flex', alignItems: 'center', gap: 4,
              }}
            >
              <CheckCircle size={11} /> Accept
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onReject(suggestion) }}
              style={{
                background: 'rgba(248,113,113,0.12)', border: '1px solid rgba(248,113,113,0.25)',
                borderRadius: 5, padding: '3px 8px', cursor: 'pointer',
                fontSize: 11, color: C.red,
                display: 'flex', alignItems: 'center', gap: 4,
              }}
            >
              <XCircle size={11} /> Reject
            </button>
          </div>
        )}

        {accepted && (
          <span style={{ fontSize: 11, color: C.green, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
            <CheckCircle size={11} /> Accepted
          </span>
        )}
        {rejected && (
          <span style={{ fontSize: 11, color: C.muted, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
            <XCircle size={11} /> Rejected
          </span>
        )}

        {!isDone && (
          <div style={{ color: C.muted }}>
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </div>
        )}
      </div>

      {/* Expanded detail */}
      {expanded && !isDone && (
        <div style={{ padding: '10px 12px', borderTop: `1px solid ${C.border}` }}>
          {/* Detected */}
          <div style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 10, color: C.muted, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 3 }}>Detected</div>
            <div style={{
              fontFamily: 'monospace', fontSize: 12, color: C.red,
              background: 'rgba(248,113,113,0.08)', padding: '4px 8px', borderRadius: 4,
            }}>
              {suggestion.detected}
            </div>
          </div>

          {/* Proposed */}
          {suggestion.proposed && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 10, color: C.muted, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 3 }}>Proposed Fix</div>
              <div style={{
                background: 'rgba(74,222,128,0.08)', padding: '6px 8px', borderRadius: 4,
                border: '1px solid rgba(74,222,128,0.15)',
              }}>
                {Object.entries(suggestion.proposed).map(([k, v]) => (
                  <div key={k} style={{ display: 'flex', gap: 8, marginBottom: 2 }}>
                    <span style={{ fontSize: 10, color: C.sub, width: 80, flexShrink: 0 }}>{k}</span>
                    <span style={{ fontSize: 12, color: C.green, fontFamily: 'monospace' }}>{String(v)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Explanation */}
          <div style={{ fontSize: 11, color: C.sub, fontStyle: 'italic' }}>
            {suggestion.explanation}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * RepairSuggestions
 *
 * Shows repair suggestions for the current invoice.
 *
 * Props:
 *   rows        — invoice rows (with repairSuggestions arrays)
 *   uploadId    — for timeline event recording
 *   supplierName
 *   onRepaired  — callback(updatedRows) when user accepts a suggestion
 *   token
 */
export default function RepairSuggestions({ rows, uploadId, supplierName, onRepaired, token }) {
  const [accepted, setAccepted] = useState({})   // { suggestionId: true }
  const [rejected, setRejected] = useState({})   // { suggestionId: true }
  const [expanded, setExpanded] = useState(true)

  // Collect all suggestions across all rows
  const allSuggestions = []
  ;(rows || []).forEach((row, rowIdx) => {
    (row.repairSuggestions || []).forEach(s => {
      allSuggestions.push({ suggestion: s, rowIdx })
    })
  })

  if (!allSuggestions.length) return null

  const pending = allSuggestions.filter(({ suggestion }) => !accepted[suggestion.id] && !rejected[suggestion.id])
  const autoApply = allSuggestions.filter(({ suggestion }) => suggestion.autoApply && !accepted[suggestion.id] && !rejected[suggestion.id])

  async function handleAccept(suggestion, rowIdx) {
    setAccepted(prev => ({ ...prev, [suggestion.id]: true }))

    // POST to server to record the repair
    try {
      await fetch('/api/invoice/repair/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ suggestion, supplierName, uploadId }),
      })
    } catch (_) {}

    // Apply proposed values to the row
    if (suggestion.proposed && onRepaired) {
      const updated = (rows || []).map((row, i) => {
        if (i !== rowIdx) return row
        const patch = {}
        if (suggestion.proposed.desc)      patch.desc        = suggestion.proposed.desc
        if (suggestion.proposed.qty)       patch.qty         = suggestion.proposed.qty
        if (suggestion.proposed.unitPrice) patch.unitPrice   = suggestion.proposed.unitPrice
        if (suggestion.proposed.value)     patch.value       = suggestion.proposed.value
        return { ...row, ...patch }
      })
      onRepaired(updated)
    }
  }

  function handleAcceptAll() {
    autoApply.forEach(({ suggestion, rowIdx }) => handleAccept(suggestion, rowIdx))
  }

  function handleReject(suggestion) {
    setRejected(prev => ({ ...prev, [suggestion.id]: true }))
  }

  return (
    <div style={{
      background: C.panel,
      border: '1px solid rgba(251,191,36,0.3)',
      borderRadius: 12,
      marginBottom: 16,
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div
        onClick={() => setExpanded(e => !e)}
        style={{
          display: 'flex', alignItems: 'center', gap: 10,
          padding: '10px 14px', cursor: 'pointer',
          background: 'rgba(251,191,36,0.08)',
        }}
      >
        <Wrench size={15} style={{ color: C.yellow }} />
        <div style={{ flex: 1 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: C.yellow }}>
            AI Repair Suggestions
          </span>
          <span style={{ marginLeft: 8, fontSize: 11, color: C.sub }}>
            {allSuggestions.length} suggestion{allSuggestions.length !== 1 ? 's' : ''}
            {pending.length > 0 && ` · ${pending.length} pending`}
          </span>
        </div>

        {autoApply.length > 0 && (
          <button
            onClick={(e) => { e.stopPropagation(); handleAcceptAll() }}
            style={{
              background: 'rgba(74,222,128,0.15)', border: '1px solid rgba(74,222,128,0.3)',
              borderRadius: 6, padding: '4px 10px', cursor: 'pointer',
              fontSize: 11, color: C.green, fontWeight: 700,
              display: 'flex', alignItems: 'center', gap: 4,
            }}
          >
            <Zap size={11} /> Accept All Auto
          </button>
        )}

        <div style={{ color: C.muted }}>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </div>
      </div>

      {/* Suggestion cards */}
      {expanded && (
        <div style={{ padding: '10px 12px' }}>
          {allSuggestions.map(({ suggestion, rowIdx }) => (
            <SuggestionCard
              key={suggestion.id}
              suggestion={suggestion}
              onAccept={s => handleAccept(s, rowIdx)}
              onReject={handleReject}
              accepted={!!accepted[suggestion.id]}
              rejected={!!rejected[suggestion.id]}
            />
          ))}
        </div>
      )}
    </div>
  )
}
