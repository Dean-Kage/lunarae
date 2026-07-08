import { useState } from 'react'
import { ChevronDown, ChevronUp, ShieldCheck, AlertTriangle, XCircle, Info } from 'lucide-react'

const C = {
  bg:     '#06090f',
  panel:  'rgba(10,18,32,0.85)',
  border: 'rgba(30,58,95,0.55)',
  gold:   '#e9ba4c',
  green:  '#4ade80',
  yellow: '#fbbf24',
  red:    '#f87171',
  muted:  '#45607a',
  text:   '#eef2f7',
  sub:    '#8fa3bd',
}

const COMPONENT_LABELS = {
  invoiceCompleteness: 'Invoice Completeness',
  supplierConfidence:  'Supplier Confidence',
  hsConfidence:        'HS Code Coverage',
  parseConfidence:     'Parsing Confidence',
  validationScore:     'Validation Score',
  ocrConfidence:       'OCR / Extraction Quality',
  dutyCoverage:        'Duty Rate Coverage',
}

function bandColor(band) {
  if (band === 'READY')     return C.green
  if (band === 'REVIEW')    return C.yellow
  return C.red
}

function bandIcon(band) {
  if (band === 'READY')     return ShieldCheck
  if (band === 'REVIEW')    return AlertTriangle
  return XCircle
}

function ScoreArc({ score, color }) {
  const size  = 90
  const r     = 36
  const cx    = size / 2
  const cy    = size / 2
  const circ  = 2 * Math.PI * r
  const fill  = (score / 100) * circ
  const dash  = `${fill} ${circ - fill}`

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={8} />
      <circle
        cx={cx} cy={cy} r={r}
        fill="none"
        stroke={color}
        strokeWidth={8}
        strokeDasharray={dash}
        strokeLinecap="round"
        style={{ transition: 'stroke-dasharray 0.6s ease' }}
      />
    </svg>
  )
}

function ComponentBar({ label, value, weight }) {
  const color = value >= 70 ? C.green : value >= 40 ? C.yellow : C.red
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ fontSize: 11, color: C.sub }}>{label}</span>
        <span style={{ fontSize: 11, color, fontWeight: 600 }}>{value}%</span>
      </div>
      <div style={{ height: 4, background: 'rgba(255,255,255,0.07)', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${value}%`, background: color, borderRadius: 2, transition: 'width 0.5s ease' }} />
      </div>
      <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>Weight: {weight}%</div>
    </div>
  )
}

/**
 * ReadinessScore
 * Displays the customs readiness score with component breakdown and flags.
 *
 * Props:
 *   readiness: { score, band, label, components, weights, flags }
 */
export default function ReadinessScore({ readiness }) {
  const [expanded, setExpanded] = useState(false)

  if (!readiness) return null

  const { score = 0, band = 'HIGH_RISK', label = '', components = {}, weights = {}, flags = [] } = readiness
  const color  = bandColor(band)
  const Icon   = bandIcon(band)

  return (
    <div style={{
      background: C.panel,
      border: `1px solid ${color}40`,
      borderRadius: 12,
      overflow: 'hidden',
      marginBottom: 16,
    }}>
      {/* Header */}
      <div
        onClick={() => setExpanded(e => !e)}
        style={{
          display: 'flex', alignItems: 'center', gap: 12,
          padding: '12px 16px', cursor: 'pointer',
          background: `${color}10`,
        }}
      >
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <ScoreArc score={score} color={color} />
          <div style={{
            position: 'absolute', top: '50%', left: '50%',
            transform: 'translate(-50%,-50%)',
            fontSize: 18, fontWeight: 800, color,
            fontVariantNumeric: 'tabular-nums',
          }}>
            {score}
          </div>
        </div>

        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
            <Icon size={14} style={{ color }} />
            <span style={{ fontSize: 13, fontWeight: 700, color }}>{label}</span>
          </div>
          <div style={{ fontSize: 11, color: C.sub }}>
            Customs Readiness Score
            {flags.length > 0 && (
              <span style={{ marginLeft: 8, color: C.yellow }}>
                {flags.length} issue{flags.length > 1 ? 's' : ''} detected
              </span>
            )}
          </div>
        </div>

        <div style={{ color: C.muted }}>
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </div>
      </div>

      {/* Expanded breakdown */}
      {expanded && (
        <div style={{ padding: '14px 16px', borderTop: `1px solid ${C.border}` }}>
          {/* Component bars */}
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: C.muted, fontWeight: 600, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 1 }}>
              Score Breakdown
            </div>
            {Object.entries(COMPONENT_LABELS).map(([key, lbl]) => (
              <ComponentBar
                key={key}
                label={lbl}
                value={components[key] ?? 0}
                weight={weights[key] ?? 0}
              />
            ))}
          </div>

          {/* Flags */}
          {flags.length > 0 && (
            <div>
              <div style={{ fontSize: 11, color: C.muted, fontWeight: 600, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>
                Issues Detected
              </div>
              {flags.map((flag, i) => (
                <div key={i} style={{
                  display: 'flex', alignItems: 'flex-start', gap: 6,
                  padding: '6px 8px', borderRadius: 6,
                  background: 'rgba(251,191,36,0.08)',
                  border: '1px solid rgba(251,191,36,0.18)',
                  marginBottom: 6,
                }}>
                  <Info size={12} style={{ color: C.yellow, marginTop: 1, flexShrink: 0 }} />
                  <span style={{ fontSize: 11, color: C.yellow }}>{flag}</span>
                </div>
              ))}
            </div>
          )}

          {/* Band legend */}
          <div style={{
            display: 'flex', gap: 8, marginTop: 12,
            fontSize: 10, color: C.muted,
          }}>
            <span style={{ color: C.green }}>● 80–100 Ready</span>
            <span style={{ color: C.yellow }}>● 60–79 Review</span>
            <span style={{ color: C.red }}>● 0–59 High Risk</span>
          </div>
        </div>
      )}
    </div>
  )
}
