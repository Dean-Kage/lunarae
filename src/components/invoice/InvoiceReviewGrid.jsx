import { useState, useCallback } from 'react'
import { CheckCircle, AlertTriangle, XCircle, Plus, Trash2, ChevronDown, ChevronUp, AlertCircle, Eye } from 'lucide-react'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd', yellow: '#fbbf24',
  orange: '#fb923c',
}

const card  = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }
const input = {
  background: 'rgba(6,9,15,0.7)', border: `1px solid ${C.border}`,
  borderRadius: 6, padding: '4px 8px', color: C.text,
  fontSize: 12, width: '100%', outline: 'none',
}

function confColor(score) {
  if (score >= 70) return C.green
  if (score >= 40) return C.yellow
  return C.red
}

function ConfBadge({ score, reviewRequired }) {
  if (reviewRequired) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: C.orange, fontSize: 11, fontWeight: 700 }}>
        <Eye size={12} />
        Review
      </span>
    )
  }
  const color = confColor(score)
  const Icon  = score >= 70 ? CheckCircle : score >= 40 ? AlertTriangle : XCircle
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color, fontSize: 11, fontWeight: 700 }}>
      <Icon size={12} />
      {score}%
    </span>
  )
}

function RowEditor({ row, onChange, onDelete, rowIndex }) {
  const bg = row.reviewRequired
    ? 'rgba(251,146,60,0.06)'
    : row.parseConfidence < 40
      ? 'rgba(248,113,113,0.06)'
      : row.parseConfidence < 70
        ? 'rgba(251,191,36,0.04)'
        : 'transparent'

  const borderLeft = row.reviewRequired ? `3px solid ${C.orange}` : undefined

  return (
    <tr style={{ background: bg, borderBottom: `1px solid ${C.border}`, borderLeft }}>
      <td style={{ padding: '5px 8px', width: 32, color: C.muted, fontSize: 11, textAlign: 'center' }}>
        {row.no}
      </td>
      <td style={{ padding: '5px 4px' }}>
        <input
          style={{ ...input, minWidth: 220 }}
          value={row.desc || ''}
          onChange={e => onChange(rowIndex, 'desc', e.target.value)}
          placeholder="Description"
        />
      </td>
      <td style={{ padding: '5px 4px' }}>
        <input
          style={{ ...input, width: 100 }}
          value={row.hs || ''}
          onChange={e => onChange(rowIndex, 'hs', e.target.value)}
          placeholder="HS code"
        />
      </td>
      <td style={{ padding: '5px 4px' }}>
        <input
          style={{ ...input, width: 64, textAlign: 'right' }}
          type="number"
          value={row.qty ?? ''}
          onChange={e => onChange(rowIndex, 'qty', e.target.value === '' ? null : +e.target.value)}
          placeholder="Qty"
        />
      </td>
      <td style={{ padding: '5px 4px' }}>
        <input
          style={{ ...input, width: 56 }}
          value={row.unit || ''}
          onChange={e => onChange(rowIndex, 'unit', e.target.value)}
          placeholder="Unit"
        />
      </td>
      <td style={{ padding: '5px 4px' }}>
        <input
          style={{ ...input, width: 82, textAlign: 'right' }}
          type="number"
          step="0.01"
          value={row.unitPrice ?? ''}
          onChange={e => onChange(rowIndex, 'unitPrice', e.target.value === '' ? null : +e.target.value)}
          placeholder="Unit price"
        />
      </td>
      <td style={{ padding: '5px 4px' }}>
        <input
          style={{ ...input, width: 88, textAlign: 'right' }}
          type="number"
          step="0.01"
          value={row.value ?? ''}
          onChange={e => onChange(rowIndex, 'value', e.target.value === '' ? null : +e.target.value)}
          placeholder="Value"
        />
      </td>
      <td style={{ padding: '5px 8px', textAlign: 'center' }}>
        <ConfBadge score={row.parseConfidence ?? 0} reviewRequired={row.reviewRequired} />
      </td>
      <td style={{ padding: '5px 8px', textAlign: 'center' }}>
        <button
          onClick={() => onDelete(rowIndex)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.muted, padding: 2 }}
          title="Remove row"
        >
          <Trash2 size={13} />
        </button>
      </td>
    </tr>
  )
}

export default function InvoiceReviewGrid({ parseResult, filename, onConfirm, onBack }) {
  const [rows, setRows]         = useState(() => (parseResult?.rows || []).map((r, i) => ({ ...r, no: i + 1 })))
  const [showWarnings, setShowWarnings] = useState(true)
  const [showDiag, setShowDiag] = useState(false)

  const warnings     = parseResult?.warnings || []
  const layout       = parseResult?.layout   || 'unknown'
  const currency     = parseResult?.currency || 'USD'
  const invoiceTotal = parseResult?.invoiceTotal
  const parsedBy     = parseResult?.parsedBy || '—'
  const confidence   = parseResult?.confidence ?? parseResult?.parseConfidence ?? 0
  const coverage     = parseResult?.coverage ?? null
  const stats        = parseResult?.stats    || {}
  const rejectedRows = parseResult?.rejectedRows || []

  const computedTotal = rows.reduce((s, r) => s + (Number(r.value) || 0), 0)
  const lowConf       = rows.filter(r => !r.reviewRequired && (r.parseConfidence ?? 0) < 40).length
  const medConf       = rows.filter(r => !r.reviewRequired && (r.parseConfidence ?? 0) >= 40 && (r.parseConfidence ?? 0) < 70).length
  const highConf      = rows.filter(r => !r.reviewRequired && (r.parseConfidence ?? 0) >= 70).length
  const reviewCount   = rows.filter(r => r.reviewRequired).length

  const handleChange = useCallback((idx, field, val) => {
    setRows(prev => {
      const next = [...prev]
      next[idx] = { ...next[idx], [field]: val, reviewRequired: false }
      return next
    })
  }, [])

  const handleDelete = useCallback(idx => {
    setRows(prev => prev.filter((_, i) => i !== idx).map((r, i) => ({ ...r, no: i + 1 })))
  }, [])

  const handleAdd = () => {
    setRows(prev => [...prev, {
      no: prev.length + 1, desc: '', hs: '', qty: 1, unit: '', value: 0,
      parseConfidence: 60, reviewRequired: false, rawLine: '',
    }])
  }

  // Valid = has description AND value > 0
  const isValidRow = r => r.desc && r.desc.trim().length > 0 && Number(r.value) > 0

  const handleConfirm = () => {
    const valid = rows.filter(isValidRow).map((r, i) => ({
      ...r,
      no:    i + 1,
      qty:   Number(r.qty)   > 0 ? Number(r.qty)   : 1,
      value: Number(r.value) || 0,
    }))
    onConfirm(valid)
  }

  return (
    <div style={{ fontFamily: "'DM Sans', -apple-system, sans-serif", color: C.text }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>Invoice Review</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>
            {filename && <span style={{ marginRight: 12 }}>{filename}</span>}
            Layout: <span style={{ color: C.gold }}>{layout}</span>
            {' · '}Parser: <span style={{ color: C.blue }}>{parsedBy}</span>
            {coverage !== null && <>{' · '}Coverage: <span style={{ color: coverage >= 80 ? C.green : C.yellow }}>{coverage}%</span></>}
            {' · '}Confidence: <span style={{ color: confColor(confidence) }}>{confidence}%</span>
            {' · '}{rows.length} detected · {rejectedRows.length} rejected
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={() => setShowDiag(v => !v)}
            style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 8, padding: '5px 12px', color: C.sub, cursor: 'pointer', fontSize: 11 }}
          >
            {showDiag ? '▲ Diagnostics' : '▼ Diagnostics'}
          </button>
          <button
            onClick={onBack}
            style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 8, padding: '6px 14px', color: C.sub, cursor: 'pointer', fontSize: 12 }}
          >
            ← Back
          </button>
        </div>
      </div>

      {/* Diagnostics panel */}
      {showDiag && (
        <div style={{ ...card, marginBottom: 14, fontSize: 11, color: C.sub, fontFamily: 'monospace' }}>
          <div style={{ color: C.gold, fontWeight: 700, marginBottom: 6, fontSize: 12 }}>Invoice Debug Panel</div>
          <div>Parser selected: {parsedBy}</div>
          <div>Confidence:      {confidence}%</div>
          <div>Rows detected:   {rows.length}</div>
          <div>Rows rejected:   {rejectedRows.length}</div>
          {stats.headerLine   && <div>Header line:   {stats.headerLine}</div>}
          {stats.colTypes     && <div>Columns:       {stats.colTypes}</div>}
          {stats.attempted    != null && <div>Lines scanned: {stats.attempted}</div>}
          {stats.extracted    != null && <div>Rows extracted:{stats.extracted}</div>}
          {stats.reviewRequired != null && <div>Review-needed: {stats.reviewRequired}</div>}
          {stats.allResults && (
            <div style={{ marginTop: 6 }}>
              All parsers:
              {stats.allResults.map(r => (
                <div key={r.parser} style={{ paddingLeft: 12, color: r.parser === parsedBy ? C.green : C.muted }}>
                  {r.parser === parsedBy ? '→ ' : '   '}
                  {r.parser}: {r.rows} rows, {r.coverage}% coverage, {r.confidence}% confidence
                </div>
              ))}
            </div>
          )}
          {stats.elapsed != null && <div style={{ marginTop: 4 }}>Processing time: {stats.elapsed}ms</div>}
          {rejectedRows.length > 0 && (
            <div style={{ marginTop: 8 }}>
              Rejected rows:
              {rejectedRows.slice(0, 50).map((rejected, index) => (
                <div key={`${rejected.rawLine}-${index}`} style={{ paddingLeft: 12, marginTop: 3, color: C.muted }}>
                  “{rejected.rawLine}” — <span style={{ color: C.orange }}>{rejected.reason}</span>
                </div>
              ))}
              {rejectedRows.length > 50 && <div style={{ paddingLeft: 12 }}>…and {rejectedRows.length - 50} more</div>}
            </div>
          )}
        </div>
      )}

      {/* Confidence + review summary */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{ ...card, padding: '10px 16px', flex: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 120 }}>
          <CheckCircle size={14} color={C.green} />
          <span style={{ fontSize: 12, color: C.sub }}>High confidence</span>
          <span style={{ fontSize: 16, fontWeight: 700, color: C.green, marginLeft: 'auto' }}>{highConf}</span>
        </div>
        <div style={{ ...card, padding: '10px 16px', flex: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 120 }}>
          <AlertTriangle size={14} color={C.yellow} />
          <span style={{ fontSize: 12, color: C.sub }}>Review suggested</span>
          <span style={{ fontSize: 16, fontWeight: 700, color: C.yellow, marginLeft: 'auto' }}>{medConf}</span>
        </div>
        <div style={{ ...card, padding: '10px 16px', flex: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 120 }}>
          <Eye size={14} color={C.orange} />
          <span style={{ fontSize: 12, color: C.sub }}>Needs review</span>
          <span style={{ fontSize: 16, fontWeight: 700, color: C.orange, marginLeft: 'auto' }}>{reviewCount}</span>
        </div>
        <div style={{ ...card, padding: '10px 16px', flex: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 120 }}>
          <span style={{ fontSize: 12, color: C.sub }}>Computed total</span>
          <span style={{ fontSize: 16, fontWeight: 700, color: C.gold, marginLeft: 'auto' }}>
            {currency} {computedTotal.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>
      </div>

      {/* Totals match indicator */}
      {invoiceTotal != null && (
        <div style={{
          ...card, padding: '10px 16px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 10,
          borderColor: Math.abs(computedTotal - invoiceTotal) / Math.max(invoiceTotal, 1) > 0.1 ? 'rgba(248,113,113,0.4)' : C.border,
        }}>
          <AlertCircle size={14} color={Math.abs(computedTotal - invoiceTotal) / Math.max(invoiceTotal, 1) > 0.1 ? C.red : C.green} />
          <span style={{ fontSize: 12, color: C.sub }}>
            Declared total: <strong style={{ color: C.text }}>{currency} {invoiceTotal.toLocaleString('en', { minimumFractionDigits: 2 })}</strong>
            {' · '}Computed: <strong style={{ color: C.text }}>{currency} {computedTotal.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
            {Math.abs(computedTotal - invoiceTotal) / Math.max(invoiceTotal, 1) > 0.01
              ? <span style={{ color: C.red, marginLeft: 8 }}>⚠ Mismatch — edit values to reconcile</span>
              : <span style={{ color: C.green, marginLeft: 8 }}>✓ Totals match</span>
            }
          </span>
        </div>
      )}

      {/* Warnings */}
      {warnings.length > 0 && (
        <div style={{ ...card, marginBottom: 14, borderColor: 'rgba(251,191,36,0.3)', padding: '10px 16px' }}>
          <button
            onClick={() => setShowWarnings(v => !v)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, color: C.yellow, width: '100%', padding: 0 }}
          >
            <AlertTriangle size={13} />
            <span style={{ fontSize: 12, fontWeight: 600 }}>{warnings.length} extraction warning{warnings.length > 1 ? 's' : ''}</span>
            {showWarnings ? <ChevronUp size={12} style={{ marginLeft: 'auto' }} /> : <ChevronDown size={12} style={{ marginLeft: 'auto' }} />}
          </button>
          {showWarnings && warnings.map((w, i) => (
            <div key={i} style={{ fontSize: 11, color: C.sub, marginTop: 6, paddingLeft: 21 }}>{w}</div>
          ))}
        </div>
      )}

      {/* Review-required notice */}
      {reviewCount > 0 && (
        <div style={{ ...card, marginBottom: 14, borderColor: 'rgba(251,146,60,0.35)', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <Eye size={14} color={C.orange} />
          <span style={{ fontSize: 12, color: C.sub }}>
            <strong style={{ color: C.orange }}>{reviewCount} row{reviewCount > 1 ? 's' : ''}</strong> marked for review — the parser could not extract all fields.
            Edit the highlighted rows before confirming, or delete rows that are not products.
          </span>
        </div>
      )}

      {/* Row table */}
      <div style={{ ...card, padding: 0, overflow: 'hidden', marginBottom: 14 }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ background: 'rgba(30,58,95,0.25)', borderBottom: `1px solid ${C.border}` }}>
                <th style={{ padding: '8px 8px', color: C.muted, fontWeight: 600, textAlign: 'center', width: 32 }}>#</th>
                <th style={{ padding: '8px 4px', color: C.muted, fontWeight: 600, textAlign: 'left' }}>Description</th>
                <th style={{ padding: '8px 4px', color: C.muted, fontWeight: 600, textAlign: 'left', width: 110 }}>HS Code</th>
                <th style={{ padding: '8px 4px', color: C.muted, fontWeight: 600, textAlign: 'right', width: 70 }}>Qty</th>
                <th style={{ padding: '8px 4px', color: C.muted, fontWeight: 600, textAlign: 'left', width: 64 }}>Unit</th>
                <th style={{ padding: '8px 4px', color: C.muted, fontWeight: 600, textAlign: 'right', width: 92 }}>Unit Price</th>
                <th style={{ padding: '8px 4px', color: C.muted, fontWeight: 600, textAlign: 'right', width: 96 }}>Value ({currency})</th>
                <th style={{ padding: '8px 8px', color: C.muted, fontWeight: 600, textAlign: 'center', width: 90 }}>Confidence</th>
                <th style={{ padding: '8px 8px', width: 36 }}></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <RowEditor
                  key={idx}
                  row={row}
                  rowIndex={idx}
                  onChange={handleChange}
                  onDelete={handleDelete}
                />
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ padding: 32, textAlign: 'center', color: C.muted, fontSize: 13 }}>
                    No rows extracted — add rows manually or go back and try a different file.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          onClick={handleAdd}
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'none', border: `1px solid ${C.border}`, borderRadius: 8,
            padding: '7px 14px', color: C.sub, cursor: 'pointer', fontSize: 12,
          }}
        >
          <Plus size={13} /> Add Row
        </button>
        <div style={{ flex: 1 }} />
        <div style={{ fontSize: 12, color: C.muted }}>
          {rows.filter(isValidRow).length} of {rows.length} rows will be classified
          {reviewCount > 0 && (
            <span style={{ color: C.orange, marginLeft: 6 }}>({reviewCount} need review)</span>
          )}
        </div>
        <button
          onClick={handleConfirm}
          disabled={rows.filter(isValidRow).length === 0}
          style={{
            background: `linear-gradient(135deg, ${C.gold}, #d4a025)`,
            border: 'none', borderRadius: 9, padding: '9px 24px',
            color: '#06090f', fontWeight: 700, fontSize: 13,
            cursor: rows.filter(isValidRow).length === 0 ? 'not-allowed' : 'pointer',
            opacity: rows.filter(isValidRow).length === 0 ? 0.5 : 1,
          }}
        >
          Confirm &amp; Classify →
        </button>
      </div>
    </div>
  )
}
