/**
 * Invoice Review Grid — check and correct parsed invoice lines before classification.
 *
 * Built for long invoices (thousands of lines):
 *   - only the rows on screen are rendered (windowed scrolling), header row stays put
 *   - filter chips (needs attention / low confidence / won't be classified), search, sort, jump to row
 *   - "Next issue" walks through problem rows; ↑ ↓ / Enter move between rows while editing
 *   - select rows → delete in bulk
 *   - a sticky action bar keeps the totals check and Confirm & Classify in view
 * Props and the onConfirm payload are unchanged.
 */
import { useState, useCallback, useMemo, useRef, useEffect } from 'react'
import { CheckCircle, AlertTriangle, XCircle, Plus, Trash2, ChevronDown, ChevronUp, Eye, Search, ArrowDown, ArrowUpDown, X } from 'lucide-react'

const C = {
  bg: '#F7F8FA', panel: '#FFFFFF', border: '#E8EAED', head: '#F8FAFC',
  brand: '#4F46E5', blue: '#3B82F6', green: '#10B981', red: '#EF4444',
  muted: '#94A3B8', text: '#0F172A', sub: '#64748B', yellow: '#F59E0B', orange: '#F97316',
}
const ROW_H = 40
const OVERSCAN = 8
const card  = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, boxShadow: '0 2px 8px rgba(15,23,42,0.04)' }
const input = { background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 6, padding: '4px 8px', color: C.text, fontSize: 12, width: '100%', outline: 'none', height: 28, boxSizing: 'border-box' }
const btnGhost = { background: '#fff', border: `1px solid ${C.border}`, borderRadius: 8, padding: '6px 12px', color: C.sub, cursor: 'pointer', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }
const money = n => (Number(n) || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const FIELDS = ['desc', 'hs', 'qty', 'unit', 'unitPrice', 'value']

const isValidRow = r => r.desc && r.desc.trim().length > 0 && Number(r.value) > 0
function level(r) {
  if (!isValidRow(r)) return 'invalid'
  if (r.reviewRequired) return 'review'
  const c = r.parseConfidence ?? 0
  return c >= 70 ? 'high' : c >= 40 ? 'medium' : 'low'
}
const needsAttention = r => level(r) !== 'high'
const confColor = s => (s >= 70 ? C.green : s >= 40 ? C.yellow : C.red)

function ConfBadge({ row }) {
  const lv = level(row)
  if (lv === 'invalid') return <span title="No description or no value — will not be classified" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: C.red, fontSize: 11, fontWeight: 700 }}><XCircle size={12} />Skip</span>
  if (lv === 'review')  return <span title="The parser could not read every field" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: C.orange, fontSize: 11, fontWeight: 700 }}><Eye size={12} />Review</span>
  const s = row.parseConfidence ?? 0
  const Icon = s >= 70 ? CheckCircle : s >= 40 ? AlertTriangle : XCircle
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: confColor(s), fontSize: 11, fontWeight: 700 }}><Icon size={12} />{s}%</span>
}

const ROW_BG = { invalid: 'rgba(239,68,68,0.06)', review: 'rgba(249,115,22,0.05)', low: 'rgba(239,68,68,0.04)', medium: 'rgba(245,158,11,0.04)', high: 'transparent' }
const ROW_EDGE = { invalid: C.red, review: C.orange, low: C.red, medium: C.yellow, high: 'transparent' }

function Row({ row, pos, selected, active, onChange, onDelete, onSelect, onKey }) {
  const lv = level(row)
  const cell = (field, extra = {}, type) => (
    <input
      data-cell={`${row._id}:${field}`}
      style={{ ...input, ...extra }}
      type={type}
      step={type === 'number' ? 'any' : undefined}
      value={row[field] ?? ''}
      onChange={e => onChange(row._id, field, type === 'number' ? (e.target.value === '' ? null : +e.target.value) : e.target.value)}
      onKeyDown={e => onKey(e, pos, field)}
      placeholder={{ desc: 'Description', hs: 'HS code', qty: 'Qty', unit: 'Unit', unitPrice: 'Unit price', value: 'Value' }[field]}
    />
  )
  return (
    <tr style={{ height: ROW_H, background: active ? 'rgba(79,70,229,0.07)' : selected ? 'rgba(59,130,246,0.06)' : ROW_BG[lv], borderBottom: `1px solid ${C.border}`, boxShadow: `inset 3px 0 0 ${ROW_EDGE[lv]}` }}>
      <td style={{ width: 34, textAlign: 'center' }}>
        <input type="checkbox" checked={selected} onChange={e => onSelect(row._id, e.target.checked)} aria-label={`Select row ${row.no}`} />
      </td>
      <td style={{ width: 44, color: C.muted, fontSize: 11, textAlign: 'right', paddingRight: 8, fontVariantNumeric: 'tabular-nums' }}>{row.no}</td>
      <td style={{ padding: '0 4px', minWidth: 240 }}>{cell('desc')}</td>
      <td style={{ padding: '0 4px', width: 112 }}>{cell('hs', { fontFamily: 'ui-monospace, monospace' })}</td>
      <td style={{ padding: '0 4px', width: 76 }}>{cell('qty', { textAlign: 'right' }, 'number')}</td>
      <td style={{ padding: '0 4px', width: 64 }}>{cell('unit')}</td>
      <td style={{ padding: '0 4px', width: 96 }}>{cell('unitPrice', { textAlign: 'right' }, 'number')}</td>
      <td style={{ padding: '0 4px', width: 108 }}>{cell('value', { textAlign: 'right', fontWeight: 600 }, 'number')}</td>
      <td style={{ width: 84, textAlign: 'center' }}><ConfBadge row={row} /></td>
      <td style={{ width: 36, textAlign: 'center' }}>
        <button onClick={() => onDelete([row._id])} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.muted, padding: 4 }} title="Remove row" aria-label={`Remove row ${row.no}`}>
          <Trash2 size={13} />
        </button>
      </td>
    </tr>
  )
}

function Chip({ on, color, label, count, onClick }) {
  return (
    <button onClick={onClick} style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 11px', borderRadius: 999, fontSize: 12, cursor: 'pointer',
      border: `1px solid ${on ? color : C.border}`, background: on ? `${color}14` : '#fff', color: on ? color : C.sub, fontWeight: on ? 700 : 500,
    }}>
      {label}<span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: on ? color : C.text }}>{count.toLocaleString()}</span>
    </button>
  )
}

// Colours for the parts drawn straight on the host page (title row, sheet switcher). The table is light in both.
const CHROME = {
  dark:  { title: '#e2e8f0', strong: '#cbd5e1', accent: '#a5b4fc', ghost: '#94a3b8', line: '#1e2d47', panel: '#0a0f1e', chipOnBg: 'rgba(79,70,229,0.18)', chipOn: '#e0e7ff', warn: '#fbbf24', barShadow: '0 -6px 24px rgba(2,6,23,0.35)' },
  light: { title: '#0f1b33', strong: '#334155', accent: '#6d5dfc', ghost: '#475569', line: '#dfe3ee', panel: 'rgba(255,255,255,0.72)', chipOnBg: 'rgba(109,93,252,0.10)', chipOn: '#4b3fd6', warn: '#b45309', barShadow: '0 -8px 28px rgba(15,27,51,0.10)' },
}

export default function InvoiceReviewGrid({ parseResult, filename, onConfirm, onBack, theme = 'dark' }) {
  const K = CHROME[theme] || CHROME.dark
  const nextId = useRef(0)
  const [rows, setRows] = useState(() => (parseResult?.rows || []).map((r, i) => ({ ...r, no: i + 1, _id: nextId.current++ })))
  // Workbooks with several item sheets: which sheet(s) to declare (server picks; user can switch)
  const sheets = Array.isArray(parseResult?.sheets) && parseResult.sheets.length > 1 ? parseResult.sheets : null
  const [sheetSel, setSheetSel] = useState(() => parseResult?.sheetChoice?.selected || [])
  const [edited, setEdited] = useState(false)
  const [filter, setFilter]     = useState('all')       // all | attention | low | invalid
  const [query, setQuery]       = useState('')
  const [sort, setSort]         = useState({ key: 'no', dir: 1 })
  const [selected, setSelected] = useState(() => new Set())
  const [activeId, setActiveId] = useState(null)
  const [showNotes, setShowNotes] = useState(false)
  const [showDiag, setShowDiag] = useState(false)
  const [jump, setJump]         = useState('')
  const [structure, setStructure] = useState(0)          // bumps on add/delete/filter refresh
  const [scrollTop, setScrollTop] = useState(0)
  const [viewH, setViewH]       = useState(560)
  const scroller = useRef(null)

  const warnings     = parseResult?.warnings || []
  const layout       = parseResult?.layout   || 'unknown'
  const currency     = parseResult?.currency || 'USD'
  const invoiceTotal = useMemo(() => {
    if (!sheets) return parseResult?.invoiceTotal
    const chosen = sheets.filter(s => sheetSel.includes(s.name))
    return chosen.length && chosen.every(s => s.declaredTotal != null) ? chosen.reduce((a, s) => a + s.declaredTotal, 0) : null
  }, [sheets, sheetSel, parseResult])
  const parsedBy     = parseResult?.parsedBy || '—'
  const confidence   = parseResult?.confidence ?? parseResult?.parseConfidence ?? 0
  const coverage     = parseResult?.coverage ?? null
  const stats        = parseResult?.stats    || {}
  const rejectedRows = parseResult?.rejectedRows || []

  // live counts
  const counts = useMemo(() => {
    const c = { all: rows.length, attention: 0, low: 0, invalid: 0, review: 0, high: 0, valid: 0, total: 0 }
    for (const r of rows) {
      const lv = level(r)
      if (lv !== 'high') c.attention++
      if (lv === 'low' || lv === 'medium') c.low++
      if (lv === 'invalid') c.invalid++; else c.valid++
      if (lv === 'review') c.review++
      if (lv === 'high') c.high++
      c.total += Number(r.value) || 0
    }
    return c
  }, [rows])

  // The visible list is a snapshot: editing a row does not make it jump out of the current filter.
  const byId = useMemo(() => new Map(rows.map(r => [r._id, r])), [rows])
  const rowsRef = useRef(rows); rowsRef.current = rows
  const view = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = rowsRef.current.filter(r => {
      if (filter === 'attention' && !needsAttention(r)) return false
      if (filter === 'low' && !['low', 'medium', 'review'].includes(level(r))) return false
      if (filter === 'invalid' && level(r) !== 'invalid') return false
      if (q && !(`${r.desc || ''} ${r.hs || ''}`.toLowerCase().includes(q) || String(r.no) === q)) return false
      return true
    })
    if (sort.key !== 'no' || sort.dir !== 1) {
      const val = r => sort.key === 'desc' ? (r.desc || '').toLowerCase() : sort.key === 'conf' ? (level(r) === 'high' ? 1000 : 0) + (r.parseConfidence ?? 0) : Number(r[sort.key]) || 0
      list = [...list].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : a.no - b.no) * sort.dir)
    }
    return list.map(r => r._id)
  }, [filter, query, sort, structure]) // eslint-disable-line react-hooks/exhaustive-deps

  // window
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => setViewH(el.clientHeight || 560)
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro && ro.observe(el)
    return () => ro && ro.disconnect()
  }, [])
  const start = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN)
  const end   = Math.min(view.length, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN)
  const bodyH = Math.min(Math.max(view.length, 4) * ROW_H + 38, typeof window !== 'undefined' ? Math.max(320, window.innerHeight * 0.62) : 560)

  const scrollToPos = useCallback((pos, field) => {
    const el = scroller.current
    if (!el || pos < 0 || pos >= view.length) return
    const top = pos * ROW_H, bottom = top + ROW_H, headH = 38
    if (top < el.scrollTop) el.scrollTop = top
    else if (bottom > el.scrollTop + el.clientHeight - headH) el.scrollTop = bottom - el.clientHeight + headH + ROW_H
    const id = view[pos]
    setActiveId(id)
    if (field) setTimeout(() => { const n = document.querySelector(`[data-cell="${id}:${field}"]`); n && n.focus() }, 40)
  }, [view])

  const chooseSheets = names => {
    if (!sheets || !names.length) return
    if (edited && !window.confirm('Switching sheets replaces the lines below, including your edits. Continue?')) return
    const picked = sheets.filter(s => names.includes(s.name)).flatMap(s => s.rows || [])
    setRows(picked.map((r, i) => ({ ...r, no: i + 1, _id: nextId.current++ })))
    setSheetSel(names); setEdited(false); setSelected(new Set()); setActiveId(null)
    setFilter('all'); setQuery(''); setSort({ key: 'no', dir: 1 }); setStructure(s => s + 1)
    if (scroller.current) scroller.current.scrollTop = 0
  }

  const handleChange = useCallback((id, field, val) => {
    setEdited(true)
    setRows(prev => prev.map(r => (r._id === id ? { ...r, [field]: val, reviewRequired: false } : r)))
  }, [])

  const handleDelete = useCallback(ids => {
    const kill = new Set(ids)
    setRows(prev => prev.filter(r => !kill.has(r._id)).map((r, i) => ({ ...r, no: i + 1 })))
    setSelected(prev => { const n = new Set(prev); ids.forEach(i => n.delete(i)); return n })
    setStructure(s => s + 1)
  }, [])

  const handleSelect = useCallback((id, on) => {
    setSelected(prev => { const n = new Set(prev); on ? n.add(id) : n.delete(id); return n })
  }, [])

  const handleAdd = () => {
    const id = nextId.current++
    setRows(prev => [...prev, { no: prev.length + 1, _id: id, desc: '', hs: '', qty: 1, unit: '', value: 0, parseConfidence: 60, reviewRequired: false, rawLine: '' }])
    setFilter('all'); setQuery(''); setSort({ key: 'no', dir: 1 }); setStructure(s => s + 1)
    setTimeout(() => {
      const el = scroller.current; if (el) el.scrollTop = el.scrollHeight
      setActiveId(id)
      setTimeout(() => { const n = document.querySelector(`[data-cell="${id}:desc"]`); n && n.focus() }, 60)
    }, 30)
  }

  const onKey = useCallback((e, pos, field) => {
    if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); scrollToPos(pos + 1, field) }
    else if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) { e.preventDefault(); scrollToPos(pos - 1, field) }
  }, [scrollToPos])

  const nextIssue = () => {
    const from = activeId == null ? -1 : view.indexOf(activeId)
    for (let k = 1; k <= view.length; k++) {
      const p = (from + k) % view.length
      const r = byId.get(view[p])
      if (r && needsAttention(r)) return scrollToPos(p, level(r) === 'invalid' && !(r.desc || '').trim() ? 'desc' : level(r) === 'invalid' ? 'value' : 'desc')
    }
  }

  // "Go to #": if the row is hidden by a filter, clear the filter first, then scroll once the list is rebuilt
  const [pendingJump, setPendingJump] = useState(null)
  useEffect(() => {
    if (pendingJump == null) return
    const p = view.findIndex(id => byId.get(id)?.no === pendingJump)
    if (p >= 0) { setPendingJump(null); scrollToPos(p, 'desc') }
  }, [pendingJump, view, byId, scrollToPos])
  const doJump = () => {
    const n = parseInt(jump, 10)
    if (!n || n > rows.length) return
    if (!view.some(id => byId.get(id)?.no === n)) { setFilter('all'); setQuery(''); setSort({ key: 'no', dir: 1 }); setStructure(s => s + 1) }
    setPendingJump(n)
  }

  const setFilterAndRefresh = f => { setFilter(f); setStructure(s => s + 1); if (scroller.current) scroller.current.scrollTop = 0 }
  const toggleSort = key => { setSort(s => ({ key, dir: s.key === key ? -s.dir : 1 })); setStructure(s => s + 1) }

  const visibleSelectedAll = view.length > 0 && view.every(id => selected.has(id))
  const toggleAllVisible = () => setSelected(prev => {
    const n = new Set(prev)
    if (visibleSelectedAll) view.forEach(id => n.delete(id)); else view.forEach(id => n.add(id))
    return n
  })

  const handleConfirm = () => {
    const valid = rows.filter(isValidRow).map((r, i) => {
      const { _id, ...rest } = r // eslint-disable-line no-unused-vars
      return { ...rest, no: i + 1, qty: Number(r.qty) > 0 ? Number(r.qty) : 1, value: Number(r.value) || 0 }
    })
    onConfirm(valid)
  }

  const diff = invoiceTotal != null ? Math.abs(counts.total - invoiceTotal) / Math.max(invoiceTotal, 1) : null
  const notes = warnings.length + (counts.review > 0 ? 1 : 0)
  const th = (label, key, extra = {}) => (
    <th onClick={key ? () => toggleSort(key) : undefined}
        style={{ position: 'sticky', top: 0, zIndex: 2, background: C.head, borderBottom: `1px solid ${C.border}`, padding: '10px 4px', color: C.sub, fontWeight: 600, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em', cursor: key ? 'pointer' : 'default', userSelect: 'none', whiteSpace: 'nowrap', ...extra }}>
      {label}{key && <ArrowUpDown size={10} style={{ marginLeft: 4, opacity: sort.key === key ? 1 : 0.35, verticalAlign: 'middle' }} />}
    </th>
  )

  return (
    <div style={{ fontFamily: "'Inter', -apple-system, sans-serif", color: C.text }}>

      {/* Title row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: K.title }}>Review invoice lines</div>
          <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
            {filename && <span style={{ marginRight: 10, color: K.strong }}>{filename}</span>}
            {rows.length.toLocaleString()} lines · read with <span style={{ color: K.accent }}>{parsedBy}</span> · confidence <span style={{ color: confColor(confidence) }}>{confidence}%</span>
            {coverage !== null && <> · coverage <span style={{ color: coverage >= 80 ? C.green : C.yellow }}>{coverage}%</span></>}
            {rejectedRows.length > 0 && <> · {rejectedRows.length} non-item lines skipped</>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setShowDiag(v => !v)} style={{ ...btnGhost, background: 'transparent', color: K.ghost, borderColor: K.line }}>
            {showDiag ? <ChevronUp size={12} /> : <ChevronDown size={12} />} Diagnostics
          </button>
          <button onClick={onBack} style={{ ...btnGhost, background: 'transparent', color: K.ghost, borderColor: K.line }}>← Back</button>
        </div>
      </div>

      {showDiag && (
        <div style={{ ...card, padding: 16, marginBottom: 12, fontSize: 11, color: C.sub, fontFamily: 'ui-monospace, monospace', maxHeight: 280, overflow: 'auto' }}>
          <div style={{ color: C.brand, fontWeight: 700, marginBottom: 6, fontSize: 12 }}>Parser diagnostics</div>
          <div>Layout: {layout} · Parser: {parsedBy} · Confidence: {confidence}% · Rows: {rows.length} · Rejected: {rejectedRows.length}</div>
          {stats.headerLine && <div>Header line: {stats.headerLine}</div>}
          {stats.colTypes && <div>Columns: {stats.colTypes}</div>}
          {stats.attempted != null && <div>Lines scanned: {stats.attempted} · extracted: {stats.extracted ?? '—'} · review-needed: {stats.reviewRequired ?? '—'}</div>}
          {stats.allResults && stats.allResults.map(r => (
            <div key={r.parser} style={{ paddingLeft: 12, color: r.parser === parsedBy ? C.green : C.muted }}>
              {r.parser === parsedBy ? '→ ' : '   '}{r.parser}: {r.rows} rows, {r.coverage}% coverage, {r.confidence}% confidence
            </div>
          ))}
          {stats.elapsed != null && <div style={{ marginTop: 4 }}>Processing time: {stats.elapsed}ms</div>}
          {rejectedRows.length > 0 && (
            <div style={{ marginTop: 8 }}>
              Skipped lines:
              {rejectedRows.slice(0, 50).map((x, i) => <div key={i} style={{ paddingLeft: 12, marginTop: 3, color: C.muted }}>“{x.rawLine}” — <span style={{ color: C.orange }}>{x.reason}</span></div>)}
              {rejectedRows.length > 50 && <div style={{ paddingLeft: 12 }}>…and {rejectedRows.length - 50} more</div>}
            </div>
          )}
        </div>
      )}

      {sheets && (() => {
        const dup = parseResult?.sheetChoice?.mode === 'duplicate'
        const all = sheets.map(s => s.name)
        const chip = (names, label, sub) => {
          const on = names.length === sheetSel.length && names.every(n => sheetSel.includes(n))
          return (
            <button key={label} onClick={() => !on && chooseSheets(names)} style={{
              textAlign: 'left', padding: '7px 12px', borderRadius: 10, cursor: on ? 'default' : 'pointer',
              border: `1px solid ${on ? C.brand : K.line}`, background: on ? K.chipOnBg : 'transparent', color: on ? K.chipOn : K.ghost,
            }}>
              <div style={{ fontSize: 12, fontWeight: 700 }}>{on ? '● ' : ''}{label}</div>
              <div style={{ fontSize: 10, opacity: 0.85 }}>{sub}</div>
            </button>
          )
        }
        return (
          <div style={{ border: `1px solid ${dup ? 'rgba(245,158,11,0.45)' : K.line}`, background: dup ? 'rgba(245,158,11,0.07)' : K.panel, borderRadius: 12, padding: '10px 12px', marginBottom: 12 }}>
            <div style={{ fontSize: 12, color: dup ? K.warn : K.strong, fontWeight: 600, marginBottom: 8 }}>
              This workbook has {sheets.length} item sheets. {parseResult?.sheetChoice?.reason || ''}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {sheets.map(s => chip([s.name], s.name, `${s.lines.toLocaleString()} lines · lines add to ${currency} ${money(s.lineSum)}${s.declaredTotal != null ? ` · sheet total ${currency} ${money(s.declaredTotal)}` : ''} · ${s.hsCount} with HS`))}
              {chip(all, 'All sheets', dup ? 'Would count the same goods twice' : 'Every sheet together')}
            </div>
          </div>
        )
      })()}

      {/* Grid card: toolbar + windowed table */}
      <div style={{ ...card, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderBottom: `1px solid ${C.border}`, flexWrap: 'wrap' }}>
          <Chip on={filter === 'all'} color={C.brand} label="All" count={counts.all} onClick={() => setFilterAndRefresh('all')} />
          <Chip on={filter === 'attention'} color={C.orange} label="Needs attention" count={counts.attention} onClick={() => setFilterAndRefresh('attention')} />
          <Chip on={filter === 'low'} color={C.yellow} label="Low confidence" count={counts.attention - counts.invalid} onClick={() => setFilterAndRefresh('low')} />
          <Chip on={filter === 'invalid'} color={C.red} label="Won't be classified" count={counts.invalid} onClick={() => setFilterAndRefresh('invalid')} />
          <div style={{ flex: 1 }} />
          <div style={{ position: 'relative' }}>
            <Search size={13} color={C.muted} style={{ position: 'absolute', left: 8, top: 8 }} />
            <input value={query} onChange={e => { setQuery(e.target.value); if (scroller.current) scroller.current.scrollTop = 0 }} placeholder="Search description or HS"
                   style={{ ...input, width: 210, paddingLeft: 26, height: 30 }} />
            {query && <X size={13} color={C.muted} style={{ position: 'absolute', right: 8, top: 8, cursor: 'pointer' }} onClick={() => setQuery('')} />}
          </div>
          <input value={jump} onChange={e => setJump(e.target.value.replace(/\D/g, ''))} onKeyDown={e => e.key === 'Enter' && doJump()} placeholder="Go to #"
                 style={{ ...input, width: 74, height: 30 }} aria-label="Go to row number" />
          <button onClick={nextIssue} disabled={counts.attention === 0} style={{ ...btnGhost, opacity: counts.attention ? 1 : 0.5, cursor: counts.attention ? 'pointer' : 'default' }}>
            <ArrowDown size={12} /> Next issue
          </button>
        </div>

        {(notes > 0 || selected.size > 0) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: `1px solid ${C.border}`, background: selected.size ? '#EFF6FF' : '#FFFBEB', fontSize: 12, flexWrap: 'wrap' }}>
            {selected.size > 0 ? (
              <>
                <strong style={{ color: C.blue }}>{selected.size.toLocaleString()} selected</strong>
                <button onClick={() => handleDelete([...selected])} style={{ ...btnGhost, padding: '4px 10px', color: C.red, borderColor: 'rgba(239,68,68,.35)' }}><Trash2 size={12} /> Delete</button>
                <button onClick={() => setSelected(new Set())} style={{ ...btnGhost, padding: '4px 10px' }}>Clear selection</button>
              </>
            ) : (
              <button onClick={() => setShowNotes(v => !v)} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, color: '#B45309', padding: 0, fontSize: 12, fontWeight: 600 }}>
                <AlertTriangle size={13} />
                {counts.review > 0 && `${counts.review} line${counts.review > 1 ? 's' : ''} need a check`}{counts.review > 0 && warnings.length > 0 && ' · '}
                {warnings.length > 0 && `${warnings.length} extraction note${warnings.length > 1 ? 's' : ''}`}
                {showNotes ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            )}
          </div>
        )}
        {showNotes && selected.size === 0 && (
          <div style={{ padding: '8px 12px 10px 32px', borderBottom: `1px solid ${C.border}`, background: '#FFFBEB', fontSize: 11, color: C.sub, lineHeight: 1.6 }}>
            {counts.review > 0 && <div>The parser could not read every field on the orange lines — correct them, or delete lines that are not goods. “Needs attention” shows only these.</div>}
            {warnings.map((w, i) => <div key={i}>{w}</div>)}
          </div>
        )}

        <div ref={scroller} onScroll={e => setScrollTop(e.currentTarget.scrollTop)} style={{ height: bodyH, overflow: 'auto', position: 'relative' }}>
          <table style={{ width: '100%', minWidth: 900, borderCollapse: 'separate', borderSpacing: 0, fontSize: 12, tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: 34 }} /><col style={{ width: 44 }} /><col /><col style={{ width: 112 }} /><col style={{ width: 76 }} />
              <col style={{ width: 64 }} /><col style={{ width: 96 }} /><col style={{ width: 108 }} /><col style={{ width: 84 }} /><col style={{ width: 36 }} />
            </colgroup>
            <thead>
              <tr>
                {th(<input type="checkbox" checked={visibleSelectedAll} onChange={toggleAllVisible} aria-label="Select all shown rows" />, null, { textAlign: 'center' })}
                {th('#', 'no', { textAlign: 'right', paddingRight: 8 })}
                {th('Description', 'desc', { textAlign: 'left', paddingLeft: 8 })}
                {th('HS code', null, { textAlign: 'left', paddingLeft: 8 })}
                {th('Qty', 'qty', { textAlign: 'right', paddingRight: 8 })}
                {th('Unit', null, { textAlign: 'left', paddingLeft: 8 })}
                {th('Unit price', 'unitPrice', { textAlign: 'right', paddingRight: 8 })}
                {th(`Value (${currency})`, 'value', { textAlign: 'right', paddingRight: 8 })}
                {th('Read', 'conf', { textAlign: 'center' })}
                {th('', null)}
              </tr>
            </thead>
            <tbody>
              {start > 0 && <tr style={{ height: start * ROW_H }}><td colSpan={10} /></tr>}
              {view.slice(start, end).map((id, k) => {
                const r = byId.get(id)
                if (!r) return null
                return <Row key={id} row={r} pos={start + k} selected={selected.has(id)} active={activeId === id}
                            onChange={handleChange} onDelete={handleDelete} onSelect={handleSelect} onKey={onKey} />
              })}
              {end < view.length && <tr style={{ height: (view.length - end) * ROW_H }}><td colSpan={10} /></tr>}
              {view.length === 0 && (
                <tr><td colSpan={10} style={{ padding: 36, textAlign: 'center', color: C.muted, fontSize: 13 }}>
                  {rows.length === 0 ? 'No lines were read — add them by hand or go back and try another file.' : 'No lines match this filter.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        {view.length !== rows.length && (
          <div style={{ padding: '6px 12px', fontSize: 11, color: C.sub, borderTop: `1px solid ${C.border}`, background: C.head }}>
            Showing {view.length.toLocaleString()} of {rows.length.toLocaleString()} lines · <button onClick={() => { setFilter('all'); setQuery(''); setStructure(s => s + 1) }} style={{ background: 'none', border: 'none', color: C.brand, cursor: 'pointer', padding: 0, fontSize: 11 }}>show all</button>
          </div>
        )}
      </div>

      {/* Sticky action bar */}
      <div style={{ position: 'sticky', bottom: 0, zIndex: 5, marginTop: 12, ...card, borderRadius: 12, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: typeof window !== 'undefined' && window.innerWidth < 640 ? 'wrap' : 'nowrap', boxShadow: K.barShadow }}>
        <button onClick={handleAdd} style={{ ...btnGhost, flexShrink: 0 }}><Plus size={13} /> Add line</button>
        <div style={{ fontSize: 12, color: C.sub, display: 'flex', gap: '2px 14px', flexWrap: 'wrap', alignItems: 'center', flex: 1, minWidth: 0 }}>
          <span>Total <strong style={{ color: C.text, fontVariantNumeric: 'tabular-nums' }}>{currency} {money(counts.total)}</strong></span>
          {invoiceTotal != null && (
            Math.abs(counts.total - invoiceTotal) < 0.05
              ? <span style={{ color: C.green, fontWeight: 600 }}>✓ Matches invoice total</span>
              : <span style={{ color: diff > 0.01 ? C.red : C.yellow, fontWeight: 600 }} title="Edit line values, or delete lines that are not goods, until the total matches the invoice">⚠ Invoice says {currency} {money(invoiceTotal)} — {currency} {money(Math.abs(counts.total - invoiceTotal))} {counts.total > invoiceTotal ? 'over' : 'short'}</span>
          )}
        </div>
        <span style={{ fontSize: 12, color: C.muted, textAlign: 'right', flexShrink: 1, minWidth: 0 }}>
          {counts.valid.toLocaleString()} of {rows.length.toLocaleString()} lines will be classified
          {counts.attention > 0 && <span style={{ color: C.orange }}> · {counts.attention.toLocaleString()} to check</span>}
        </span>
        <button onClick={handleConfirm} disabled={counts.valid === 0} style={{
          background: 'linear-gradient(135deg, #4F46E5, #7C3AED)', border: 'none', borderRadius: 9, padding: '9px 22px',
          color: '#fff', fontWeight: 700, fontSize: 13, whiteSpace: 'nowrap', flexShrink: 0, cursor: counts.valid === 0 ? 'not-allowed' : 'pointer', opacity: counts.valid === 0 ? 0.5 : 1,
        }}>
          Confirm &amp; Classify →
        </button>
      </div>
      <div style={{ fontSize: 10, color: '#475569', marginTop: 6, textAlign: 'right' }}>Tip: ↑ ↓ or Enter move between lines while editing · click a column heading to sort</div>
    </div>
  )
}
