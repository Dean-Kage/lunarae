import { useState } from 'react'
import { Bug, ChevronDown, ChevronUp, CheckCircle, AlertTriangle, XCircle } from 'lucide-react'

const C = {
  panel:  'rgba(6,9,15,0.9)',
  border: 'rgba(30,58,95,0.55)',
  gold:   '#e9ba4c',
  green:  '#4ade80',
  yellow: '#fbbf24',
  red:    '#f87171',
  blue:   '#60a5fa',
  muted:  '#45607a',
  text:   '#eef2f7',
  sub:    '#8fa3bd',
  purple: '#a78bfa',
}

const mono = { fontFamily: 'monospace', fontSize: 11 }

function Row({ label, value, color }) {
  return (
    <div style={{ display: 'flex', gap: 8, padding: '3px 0', borderBottom: '1px solid rgba(30,58,95,0.2)' }}>
      <span style={{ fontSize: 11, color: C.muted, width: 160, flexShrink: 0 }}>{label}</span>
      <span style={{ ...mono, color: color || C.text }}>{value ?? '—'}</span>
    </div>
  )
}

function Section({ title, color, children }) {
  const [open, setOpen] = useState(true)
  return (
    <div style={{ marginBottom: 12 }}>
      <div
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '5px 0', cursor: 'pointer', borderBottom: `1px solid ${color}40`,
        }}
      >
        <span style={{ fontSize: 10, fontWeight: 700, color, textTransform: 'uppercase', letterSpacing: 1 }}>{title}</span>
        {open ? <ChevronUp size={11} style={{ color }} /> : <ChevronDown size={11} style={{ color }} />}
      </div>
      {open && <div style={{ paddingTop: 6 }}>{children}</div>}
    </div>
  )
}

function RowHeatmap({ rows }) {
  if (!rows?.length) return <span style={{ fontSize: 11, color: C.muted }}>No rows</span>

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 4 }}>
      {rows.map((r, i) => {
        const v   = r.validation || ''
        const col = v === 'PASS' ? C.green : v === 'WARN' ? C.yellow : v === 'FAIL' ? C.red : C.muted
        const conf = r.parseConfidence || 0
        const bgAlpha = Math.round(conf / 100 * 80).toString(16).padStart(2, '0')
        return (
          <div
            key={i}
            title={`Row ${i + 1}: ${r.desc || '?'} | ${v} | conf=${conf}%`}
            style={{
              width: 22, height: 22, borderRadius: 3,
              background: `${col}${bgAlpha}`,
              border: `1px solid ${col}60`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 9, color: col, fontWeight: 700, cursor: 'default',
            }}
          >
            {i + 1}
          </div>
        )
      })}
    </div>
  )
}

/**
 * DebugPanel
 *
 * Admin-only collapsible diagnostics panel showing full pipeline state.
 *
 * Props:
 *   extraction    — { method, confidence, pages, warnings, diagnostics }
 *   layoutInfo    — { layout, confidence }
 *   parseResult   — { parsedBy, parserName, parseConfidence, rejectedRows, stats }
 *   validationSummary — { total, pass, warn, fail, repaired }
 *   docType       — { type, confidence, reason }
 *   readiness     — { score, band, label, components }
 *   rows          — validated rows
 *   processingMs  — number
 */
export default function DebugPanel({
  extraction, layoutInfo, parseResult, validationSummary,
  docType, readiness, rows, processingMs,
}) {
  const [open, setOpen] = useState(false)

  const diag = extraction?.diagnostics || {}

  return (
    <div style={{
      background: C.panel,
      border: '1px solid rgba(167,139,250,0.25)',
      borderRadius: 10,
      marginBottom: 14,
      overflow: 'hidden',
      fontSize: 11,
    }}>
      {/* Toggle header */}
      <div
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '8px 14px', cursor: 'pointer',
          background: 'rgba(167,139,250,0.06)',
        }}
      >
        <Bug size={13} style={{ color: C.purple }} />
        <span style={{ fontSize: 12, fontWeight: 600, color: C.purple }}>
          Debug Diagnostics
        </span>
        <span style={{ fontSize: 10, color: C.muted, marginLeft: 4 }}>
          {processingMs != null ? `${processingMs}ms` : ''} · {rows?.length ?? 0} rows · admin only
        </span>
        <div style={{ marginLeft: 'auto', color: C.muted }}>
          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </div>
      </div>

      {open && (
        <div style={{ padding: '12px 14px', borderTop: '1px solid rgba(167,139,250,0.15)' }}>

          {/* Extraction */}
          <Section title="Extraction" color={C.blue}>
            <Row label="Method"             value={extraction?.method} color={C.blue} />
            <Row label="Confidence"         value={extraction?.confidence != null ? `${extraction.confidence}%` : null} />
            <Row label="Pages"              value={extraction?.pages} />
            {diag.headerRow  && <Row label="Detected header"   value={diag.headerRow} />}
            {diag.colCount   && <Row label="Columns detected"  value={diag.colCount} />}
            {diag.rowsTotal  && <Row label="Rows total"        value={diag.rowsTotal} />}
            {diag.rowsUsed   && <Row label="Rows used"         value={diag.rowsUsed} />}
            {diag.columns && (
              <div style={{ padding: '4px 0' }}>
                <div style={{ fontSize: 10, color: C.muted, marginBottom: 4 }}>Column map:</div>
                {(Array.isArray(diag.columns) ? diag.columns : []).map((c, i) => (
                  <div key={i} style={{ ...mono, color: C.sub, paddingLeft: 8 }}>
                    <span style={{ color: C.blue }}>[{i}]</span> {c}
                  </div>
                ))}
              </div>
            )}
            {(extraction?.warnings || []).length > 0 && (
              <div style={{ marginTop: 4 }}>
                {extraction.warnings.map((w, i) => (
                  <div key={i} style={{ ...mono, color: C.yellow, paddingLeft: 4 }}>⚠ {w}</div>
                ))}
              </div>
            )}
          </Section>

          {/* Layout */}
          <Section title="Layout Detection" color={C.gold}>
            <Row label="Detected layout"   value={layoutInfo?.layout} color={C.gold} />
            <Row label="Layout confidence" value={layoutInfo?.confidence != null ? `${layoutInfo.confidence}%` : null} />
          </Section>

          {/* Document type */}
          <Section title="Document Type" color={C.green}>
            <Row label="Type detected"  value={docType?.type} color={C.green} />
            <Row label="Confidence"     value={docType?.confidence != null ? `${docType.confidence}%` : null} />
            <Row label="Reason"         value={docType?.reason} />
          </Section>

          {/* Parser */}
          <Section title="Parser" color={C.yellow}>
            <Row label="Parser used"    value={parseResult?.parserName || parseResult?.parsedBy} color={C.yellow} />
            <Row label="Confidence"     value={parseResult?.parseConfidence != null ? `${parseResult.parseConfidence}%` : null} />
            <Row label="Coverage"       value={parseResult?.stats?.coverage != null ? `${parseResult.stats.coverage}%` : null} />
            {parseResult?.stats?.colPositions && (
              <Row label="Column order" value={parseResult.stats.colPositions} />
            )}
          </Section>

          {/* Validation heatmap */}
          <Section title="Row Confidence Heatmap" color={C.green}>
            <div style={{ fontSize: 10, color: C.muted, marginBottom: 6 }}>
              Green = PASS · Yellow = WARN · Red = FAIL · Brightness = confidence %
            </div>
            <RowHeatmap rows={rows} />
            {validationSummary && (
              <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
                <span style={{ color: C.green }}><CheckCircle size={10} style={{ verticalAlign: 'middle' }} /> {validationSummary.pass} pass</span>
                <span style={{ color: C.yellow }}><AlertTriangle size={10} style={{ verticalAlign: 'middle' }} /> {validationSummary.warn} warn</span>
                <span style={{ color: C.red }}><XCircle size={10} style={{ verticalAlign: 'middle' }} /> {validationSummary.fail} fail</span>
                {validationSummary.repaired > 0 && (
                  <span style={{ color: C.blue }}>⚙ {validationSummary.repaired} repaired</span>
                )}
              </div>
            )}
          </Section>

          {/* Rejected rows */}
          {(parseResult?.rejectedRows || []).length > 0 && (
            <Section title={`Rejected Rows (${parseResult.rejectedRows.length})`} color={C.red}>
              {parseResult.rejectedRows.slice(0, 20).map((r, i) => (
                <div key={i} style={{ padding: '3px 0', borderBottom: '1px solid rgba(30,58,95,0.2)' }}>
                  <span style={{ ...mono, color: C.red }}>{r.rawLine || r.description || '?'}</span>
                  {r.reason && <span style={{ marginLeft: 6, fontSize: 10, color: C.muted }}>— {r.reason}</span>}
                </div>
              ))}
              {parseResult.rejectedRows.length > 20 && (
                <div style={{ fontSize: 10, color: C.muted, marginTop: 4 }}>
                  …and {parseResult.rejectedRows.length - 20} more
                </div>
              )}
            </Section>
          )}

          {/* Readiness */}
          {readiness && (
            <Section title="Readiness Score" color={C.purple}>
              <Row label="Score"  value={`${readiness.score}/100`} color={C.purple} />
              <Row label="Band"   value={readiness.band} />
              <Row label="Label"  value={readiness.label} />
            </Section>
          )}

          {/* Timing */}
          {processingMs != null && (
            <div style={{ marginTop: 8, fontSize: 10, color: C.muted }}>
              Total processing: <span style={{ color: C.text }}>{processingMs}ms</span>
              {processingMs < 1000 ? ' ⚡ fast' : processingMs < 5000 ? ' ✓ normal' : ' ⚠ slow'}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
