import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { API } from '../config/api.js'
import { consolidatePreference, setConsolidatePreference } from '../features/boe/consolidate.js'
import {
  FileSpreadsheet, Plus, Download, Eye, Trash2, CheckCircle,
  Clock, AlertTriangle, Search, RefreshCw, ChevronRight,
  FileText, DollarSign, Package, Shield, X, Save,
  ArrowLeft, Edit3
} from 'lucide-react'

/* ─── Helpers ────────────────────────────────────────────── */
function authHeaders() {
  return { 'Content-Type': 'application/json' }
}
async function api(path, opts = {}) {
  const res  = await fetch(`${API}${path}`, {
    credentials: 'include',
    ...opts,
    headers: { ...authHeaders(), ...(opts.headers || {}) },
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Request failed')
  return data
}
const fmtUSD = (v) => v != null ? `$${Number(v).toFixed(2)}` : '—'
const fmtDate = (v) => v ? new Date(v).toLocaleDateString('en-GB') : '—'

/* ─── Status badge ───────────────────────────────────────── */
function StatusBadge({ status }) {
  const map = {
    draft:    { color: '#64748B', bg: '#F1F5F9', label: 'Draft' },
    reviewed: { color: '#D97706', bg: '#FFFBEB', label: 'Reviewed' },
    approved: { color: '#16A34A', bg: '#F0FDF4', label: 'Approved' },
    exported: { color: '#4F46E5', bg: '#EEF2FF', label: 'Exported' },
  }
  const s = map[status] || map.draft
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      background: s.bg, color: s.color,
      fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 20,
    }}>
      {status === 'approved' ? <CheckCircle size={10}/> : status === 'reviewed' ? <Clock size={10}/> : <FileText size={10}/>}
      {s.label}
    </span>
  )
}

/* ─── Empty state ────────────────────────────────────────── */
function EmptyState({ onNew }) {
  return (
    <div style={{ textAlign: 'center', padding: '64px 24px' }}>
      <div style={{ width: 64, height: 64, borderRadius: 18, background: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
        <FileSpreadsheet size={28} color="#4F46E5"/>
      </div>
      <div style={{ fontSize: 18, fontWeight: 700, color: '#0F172A', marginBottom: 8 }}>No worksheets yet</div>
      <div style={{ fontSize: 14, color: '#64748B', marginBottom: 24, maxWidth: 340, margin: '0 auto 24px' }}>
        Create a customs declaration worksheet to capture classification, duty calculations and export to Excel.
      </div>
      <button onClick={onNew} style={primaryBtn}>
        <Plus size={16}/> New Worksheet
      </button>
    </div>
  )
}

/* ─── Worksheet detail / edit panel ─────────────────────── */
function WorksheetDetail({ wsId, onBack, onExport }) {
  const [ws,          setWs]          = useState(null)
  const [loading,     setLoading]     = useState(true)
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState('')
  const [edits,       setEdits]       = useState({})
  const [dirty,       setDirty]       = useState(false)
  const [xmlExporting, setXmlExporting] = useState(false)
  const [xmlError,     setXmlError]     = useState('')
  const [xmlFields,    setXmlFields]    = useState([])
  const [combineLines, setCombineLines] = useState(consolidatePreference)
  const [xmlSummary,   setXmlSummary]   = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api(`/api/worksheets/${wsId}`)
      setWs(data.worksheet)
      setEdits({})
      setDirty(false)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [wsId])

  useEffect(() => { load() }, [load])

  const set = (k, v) => { setEdits(prev => ({ ...prev, [k]: v })); setDirty(true) }
  const val = (k) => (k in edits) ? edits[k] : (ws ? ws[k] : '')

  const save = async () => {
    setSaving(true); setError('')
    try {
      const data = await api(`/api/worksheets/${wsId}`, {
        method: 'PUT', body: JSON.stringify(edits),
      })
      setWs(data.worksheet); setEdits({}); setDirty(false)
    } catch (e) { setError(e.message) }
    finally { setSaving(false) }
  }

  const approve = async () => {
    if (!confirm('Mark this worksheet as Approved?')) return
    setSaving(true)
    try {
      const data = await api(`/api/worksheets/${wsId}`, {
        method: 'PUT', body: JSON.stringify({ status: 'approved' }),
      })
      setWs(data.worksheet)
    } catch (e) { setError(e.message) }
    finally { setSaving(false) }
  }

  const exportXml = async () => {
    setXmlExporting(true); setXmlError(''); setXmlFields([]); setXmlSummary('')
    try {
      const res = await fetch(`${API}/api/worksheets/${wsId}/export/xml${combineLines ? '' : '?consolidate=0'}`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      })
      if (!res.ok) {
        const d = await res.json()
        if (d.fields && d.fields.length) {
          setXmlError(d.message || d.error || 'Validation failed')
          setXmlFields(d.fields)
        } else {
          setXmlError(d.message || d.error || 'XML generation failed')
        }
        return
      }
      const nItems = res.headers.get('X-Asycuda-Items'), nLines = res.headers.get('X-Invoice-Lines')
      if (nItems && nLines) setXmlSummary(`${nLines} invoice line${nLines === '1' ? '' : 's'} → ${nItems} ASYCUDA item${nItems === '1' ? '' : 's'}`
        + (Number(nItems) > 99 ? ' — over 99 items: consider splitting the declaration' : ''))
      const blob     = await res.blob()
      const url      = URL.createObjectURL(blob)
      const a        = document.createElement('a')
      const filename = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1]
                       || `ASYCUDA_${wsId}_${new Date().toISOString().slice(0,10)}.xml`
      a.href = url; a.download = filename
      document.body.appendChild(a); a.click()
      document.body.removeChild(a); URL.revokeObjectURL(url)
      // Reload to reflect new status (may have moved to 'exported')
      const data = await api(`/api/worksheets/${wsId}`)
      setWs(data.worksheet)
    } catch (e) { setXmlError(e.message || 'XML generation failed') }
    finally { setXmlExporting(false) }
  }

  if (loading) return <Spinner/>
  if (!ws) return <div style={{ padding: 32, color: '#DC2626' }}>{error || 'Worksheet not found'}</div>

  const items = Array.isArray(ws.line_items) ? ws.line_items : []

  return (
    <div>
      {/* ── Top bar ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24, flexWrap: 'wrap' }}>
        <button onClick={onBack} style={{ ...ghostBtn, gap: 6 }}><ArrowLeft size={15}/> Back</button>
        <h2 style={{ fontSize: 18, fontWeight: 700, color: '#0F172A', margin: 0, flex: 1 }}>{ws.title}</h2>
        <StatusBadge status={ws.status}/>
        {dirty && (
          <button onClick={save} disabled={saving} style={{ ...primaryBtn, fontSize: 13, padding: '8px 18px' }}>
            <Save size={14}/> {saving ? 'Saving…' : 'Save Changes'}
          </button>
        )}
        {ws.status !== 'approved' && !dirty && (
          <button onClick={approve} style={{ ...successBtn, fontSize: 13, padding: '8px 18px' }}>
            <CheckCircle size={14}/> Approve
          </button>
        )}
        <button onClick={() => onExport(wsId, ws.invoice_number)} style={{ ...exportBtn, fontSize: 13, padding: '8px 18px' }}>
          <Download size={14}/> Export Excel
        </button>
        <button
          onClick={exportXml}
          disabled={xmlExporting || ws.status === 'draft'}
          title={ws.status === 'draft' ? 'Mark worksheet as Reviewed or Approved first' : 'Generate ASYCUDA XML declaration'}
          style={{ ...exportBtn, fontSize: 13, padding: '8px 18px', background: ws.status === 'draft' ? '#94A3B8' : '#0369A1', cursor: ws.status === 'draft' ? 'not-allowed' : 'pointer' }}
        >
          <FileText size={14}/> {xmlExporting ? 'Generating…' : 'ASYCUDA XML'}
        </button>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginTop: -14, marginBottom: 18, fontSize: 12, color: '#475569' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
          title="Lines with the same tariff code, origin, rates and permits become one ASYCUDA item. Amounts are added up, never recalculated, so the taxes stay the same.">
          <input type="checkbox" checked={combineLines}
            onChange={e => { setCombineLines(e.target.checked); setConsolidatePreference(e.target.checked) }}/>
          Combine lines with the same tariff code
        </label>
        {xmlSummary && <span style={{ fontWeight: 600, color: '#0369A1' }}>Last XML: {xmlSummary}</span>}
      </div>

      {error && <ErrBox>{error}</ErrBox>}

      {xmlError && (
        <div style={{ background: 'rgba(239,68,68,0.07)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#DC2626', marginBottom: xmlFields.length ? 8 : 0 }}>{xmlError}</div>
          {xmlFields.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: '#DC2626' }}>
              {xmlFields.map((f, i) => <li key={i}>{f}</li>)}
            </ul>
          )}
        </div>
      )}

      {/* ── Shipment Details ── */}
      <Section title="Shipment Details" icon={<Package size={15}/>}>
        <Grid2>
          <Field label="Importer" value={val('importer')} onChange={v => set('importer', v)}/>
          <Field label="Exporter" value={val('exporter')} onChange={v => set('exporter', v)}/>
          <Field label="Invoice No." value={val('invoice_number')} onChange={v => set('invoice_number', v)}/>
          <Field label="Invoice Date" type="date" value={val('invoice_date') ? String(val('invoice_date')).slice(0,10) : ''} onChange={v => set('invoice_date', v)}/>
          <Field label="Country of Origin" value={val('country_of_origin')} onChange={v => set('country_of_origin', v)}/>
          <Field label="Transport Mode">
            <Select value={val('transport_mode') || ''} onChange={v => set('transport_mode', v)}>
              <option value="">— Select —</option>
              <option value="sea">Sea</option>
              <option value="air">Air</option>
              <option value="road">Road</option>
              <option value="rail">Rail</option>
              <option value="courier">Courier</option>
            </Select>
          </Field>
          <Field label="Incoterms" value={val('incoterms')} onChange={v => set('incoterms', v)}/>
          <Field label="Destination" value={val('destination') || 'Zimbabwe'} onChange={v => set('destination', v)}/>
          <Field label="Port of Entry" value={val('port_of_entry')} onChange={v => set('port_of_entry', v)} placeholder="e.g. Beitbridge, Chirundu"/>
          <Field label="Importer TIN / ZIMRA Number" value={val('importer_tin')} onChange={v => set('importer_tin', v)} placeholder="Taxpayer registration number"/>
        </Grid2>
      </Section>

      {/* ── Financial Summary ── */}
      <Section title="Financial Summary (USD)" icon={<DollarSign size={15}/>}>
        <Grid2>
          <Field label="Invoice Value (USD)" type="number" value={val('invoice_value_usd')} onChange={v => set('invoice_value_usd', v)}/>
          <Field label="Freight (USD)" type="number" value={val('freight_usd')} onChange={v => set('freight_usd', v)}/>
          <Field label="Insurance (USD)" type="number" value={val('insurance_usd')} onChange={v => set('insurance_usd', v)}/>
          <Field label="CIF Value (USD)" type="number" value={val('cif_value_usd')} onChange={v => set('cif_value_usd', v)}/>
          <Field label="Total Customs Duty (USD)" type="number" value={val('total_duty_usd')} onChange={v => set('total_duty_usd', v)}/>
          <Field label="Total VAT (USD)" type="number" value={val('total_vat_usd')} onChange={v => set('total_vat_usd', v)}/>
          <Field label="Total Surtax (USD)" type="number" value={val('total_surtax_usd')} onChange={v => set('total_surtax_usd', v)}/>
          <Field label="TOTAL PAYABLE (USD)" type="number" value={val('total_payable_usd')} onChange={v => set('total_payable_usd', v)} bold/>
          <Field label="RBZ Exchange Rate" type="number" value={val('exchange_rate')} onChange={v => set('exchange_rate', v)} placeholder="e.g. 3700.00"/>
          <Field label="TOTAL PAYABLE (ZWG)" type="number" value={val('total_payable_zwg')} onChange={v => set('total_payable_zwg', v)} bold/>
        </Grid2>
      </Section>

      {/* ── Cargo Lines ── */}
      <Section title={`Cargo Lines (${items.length})`} icon={<FileText size={15}/>}>
        {items.length === 0 ? (
          <p style={{ color: '#94A3B8', fontSize: 13, margin: 0 }}>
            No cargo lines. Classification data is populated when processing a BOE.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#F7F8FA' }}>
                  {['#','Description','HS Code','Qty','FOB (USD)','Duty','VAT','Total Tax','Confidence','CBCA','Licence','Status'].map(h => (
                    <th key={h} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 600, color: '#64748B', borderBottom: '1px solid #E8EAED', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((item, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={td}>{item.line_no || i + 1}</td>
                    <td style={{ ...td, maxWidth: 220, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.description || item.desc}>{item.description || item.desc}</td>
                    <td style={{ ...td, fontFamily: 'monospace', fontWeight: 600, color: '#4F46E5' }}>{item.hs_code || '—'}</td>
                    <td style={td}>{item.quantity || item.qty || '—'}</td>
                    <td style={td}>{item.fob_value_usd ? `$${Number(item.fob_value_usd).toFixed(2)}` : '—'}</td>
                    <td style={td}>{item.customs_duty_usd ? `$${Number(item.customs_duty_usd).toFixed(2)}` : '—'}</td>
                    <td style={td}>{item.vat_usd ? `$${Number(item.vat_usd).toFixed(2)}` : '—'}</td>
                    <td style={{ ...td, fontWeight: 600 }}>{item.total_duty_usd ? `$${Number(item.total_duty_usd).toFixed(2)}` : '—'}</td>
                    <td style={td}>
                      <ConfBar value={item.confidence}/>
                    </td>
                    <td style={{ ...td, color: item.cbca_required ? '#D97706' : '#94A3B8' }}>{item.cbca_required ? '⚠ YES' : 'NO'}</td>
                    <td style={{ ...td, color: item.import_licence_required ? '#DC2626' : '#94A3B8' }}>{item.import_licence_required ? '⚠ YES' : 'NO'}</td>
                    <td style={td}>
                      <span style={{
                        fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 10,
                        background: item.compliance_status === 'CLEAR' ? '#F0FDF4' : '#FFFBEB',
                        color: item.compliance_status === 'CLEAR' ? '#16A34A' : '#D97706',
                      }}>{item.compliance_status || 'CLEAR'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* ── Review notes ── */}
      <Section title="Notes" icon={<Edit3 size={15}/>}>
        <textarea
          value={val('notes') || ''}
          onChange={e => set('notes', e.target.value)}
          placeholder="Internal notes, classification decisions, caveats…"
          style={{
            width: '100%', boxSizing: 'border-box', minHeight: 80,
            border: '1px solid #E8EAED', borderRadius: 10, padding: '10px 14px',
            fontSize: 13, color: '#0F172A', fontFamily: 'inherit', resize: 'vertical',
          }}
        />
      </Section>

      {/* ── Audit trail ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginTop: 8, fontSize: 12 }}>
        <AuditCard label="Prepared by" name={ws.created_by_name} date={fmtDate(ws.created_at)}/>
        <AuditCard label="Reviewed by" name={ws.reviewed_by_name} date={fmtDate(ws.reviewed_at)}/>
        <AuditCard label="Approved by" name={ws.approved_by_name} date={fmtDate(ws.approved_at)}/>
      </div>
    </div>
  )
}

/* ─── Main Worksheet page ────────────────────────────────── */
export default function Worksheet({ onNavigate }) {
  const { user } = useAuth()
  const [view,         setView]         = useState('list')   // 'list' | 'detail' | 'new'
  const [worksheets,   setWorksheets]   = useState([])
  const [total,        setTotal]        = useState(0)
  const [loading,      setLoading]      = useState(true)
  const [error,        setError]        = useState('')
  const [search,       setSearch]       = useState('')
  const [activeId,     setActiveId]     = useState(null)
  const [exporting,    setExporting]    = useState(null)
  const [newForm,      setNewForm]      = useState({ title: '', importer: '', exporter: '', invoice_number: '' })
  const [newSaving,    setNewSaving]    = useState(false)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const data = await api('/api/worksheets?limit=50')
      setWorksheets(data.worksheets || [])
      setTotal(data.total || 0)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const handleExport = async (id, invoiceNo) => {
    setExporting(id)
    try {
      const res   = await fetch(`${API}/api/worksheets/${id}/export`, {
        credentials: 'include',
      })
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Export failed') }
      const blob = await res.blob()
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      a.href     = url
      a.download = `worksheet_${invoiceNo || id}_${new Date().toISOString().slice(0,10)}.xlsx`
      document.body.appendChild(a); a.click()
      document.body.removeChild(a); URL.revokeObjectURL(url)
      await load()
    } catch (e) { alert('Export failed: ' + e.message) }
    finally { setExporting(null) }
  }

  const handleDelete = async (id) => {
    if (!confirm('Delete this worksheet? This cannot be undone.')) return
    try {
      await api(`/api/worksheets/${id}`, { method: 'DELETE' })
      setWorksheets(prev => prev.filter(w => w.id !== id))
    } catch (e) { alert(e.message) }
  }

  const handleCreate = async (e) => {
    e.preventDefault()
    setNewSaving(true)
    try {
      const data = await api('/api/worksheets', { method: 'POST', body: JSON.stringify(newForm) })
      setActiveId(data.worksheet.id)
      setView('detail')
      await load()
    } catch (e) { alert(e.message) }
    finally { setNewSaving(false) }
  }

  const filtered = worksheets.filter(w => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (w.importer || '').toLowerCase().includes(q) ||
           (w.exporter || '').toLowerCase().includes(q) ||
           (w.invoice_number || '').toLowerCase().includes(q) ||
           (w.title || '').toLowerCase().includes(q)
  })

  /* ── New worksheet form ── */
  if (view === 'new') {
    return (
      <div style={pageWrap}>
        <div style={{ maxWidth: 560 }}>
          <button onClick={() => setView('list')} style={{ ...ghostBtn, marginBottom: 20, gap: 6 }}>
            <ArrowLeft size={15}/> Back to Worksheets
          </button>
          <h2 style={heading}>New Customs Worksheet</h2>
          <div style={card}>
            <form onSubmit={handleCreate}>
              <div style={{ display: 'grid', gap: 16 }}>
                <Field label="Worksheet Title" required value={newForm.title} onChange={v => setNewForm(p => ({...p, title: v}))} placeholder="e.g. RAF CHEM Import — Aug 2026"/>
                <Field label="Importer" value={newForm.importer} onChange={v => setNewForm(p => ({...p, importer: v}))} placeholder="Company or person importing"/>
                <Field label="Exporter / Supplier" value={newForm.exporter} onChange={v => setNewForm(p => ({...p, exporter: v}))} placeholder="Foreign supplier"/>
                <Field label="Invoice Number" value={newForm.invoice_number} onChange={v => setNewForm(p => ({...p, invoice_number: v}))} placeholder="Commercial invoice reference"/>
              </div>
              <div style={{ display: 'flex', gap: 12, marginTop: 24 }}>
                <button type="submit" disabled={!newForm.title.trim() || newSaving} style={{ ...primaryBtn, flex: 1 }}>
                  <FileSpreadsheet size={16}/> {newSaving ? 'Creating…' : 'Create Worksheet'}
                </button>
                <button type="button" onClick={() => setView('list')} style={{ ...ghostBtn, flex: 0.4 }}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    )
  }

  /* ── Detail view ── */
  if (view === 'detail' && activeId) {
    return (
      <div style={pageWrap}>
        <WorksheetDetail
          wsId={activeId}
          onBack={() => { setView('list'); load() }}
          onExport={handleExport}
        />
      </div>
    )
  }

  /* ── List view ── */
  return (
    <div style={pageWrap}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={heading}>Customs Worksheets</h1>
          <div style={{ fontSize: 13, color: '#64748B' }}>
            {total} worksheet{total !== 1 ? 's' : ''} — declare, classify, export to Excel
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={load} style={ghostBtn} title="Refresh"><RefreshCw size={15}/></button>
          <button onClick={() => { setNewForm({ title: '', importer: '', exporter: '', invoice_number: '' }); setView('new') }} style={primaryBtn}>
            <Plus size={16}/> New Worksheet
          </button>
        </div>
      </div>

      {/* Search */}
      <div style={{ position: 'relative', marginBottom: 20, maxWidth: 360 }}>
        <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }}/>
        <input
          value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search importer, exporter, invoice…"
          style={{ ...inp, paddingLeft: 36 }}
        />
      </div>

      {error && <ErrBox style={{ marginBottom: 16 }}>{error}</ErrBox>}

      {loading && <Spinner/>}

      {!loading && filtered.length === 0 && <EmptyState onNew={() => setView('new')}/>}

      {!loading && filtered.length > 0 && (
        <div style={{ display: 'grid', gap: 12 }}>
          {filtered.map(w => (
            <div key={w.id} style={{
              ...card, padding: '16px 20px',
              display: 'flex', alignItems: 'center', gap: 16,
              cursor: 'pointer', transition: 'box-shadow 0.15s',
            }}
              onClick={() => { setActiveId(w.id); setView('detail') }}
              onMouseEnter={e => e.currentTarget.style.boxShadow = '0 4px 20px rgba(0,0,0,0.10)'}
              onMouseLeave={e => e.currentTarget.style.boxShadow = '0 1px 4px rgba(0,0,0,0.06)'}
            >
              <div style={{ width: 40, height: 40, borderRadius: 10, background: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <FileSpreadsheet size={18} color="#4F46E5"/>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#0F172A', marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {w.title}
                </div>
                <div style={{ fontSize: 12, color: '#94A3B8' }}>
                  {[w.importer, w.invoice_number].filter(Boolean).join(' · ')} · {fmtDate(w.created_at)}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                {w.total_payable_usd && (
                  <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>{fmtUSD(w.total_payable_usd)}</span>
                )}
                <StatusBadge status={w.status}/>
                <button
                  onClick={e => { e.stopPropagation(); handleExport(w.id, w.invoice_number) }}
                  disabled={exporting === w.id}
                  style={{ ...ghostBtn, padding: '6px 10px' }}
                  title="Export Excel"
                >
                  {exporting === w.id ? <RefreshCw size={14} style={{ animation: 'spin 0.8s linear infinite' }}/> : <Download size={14}/>}
                </button>
                <button
                  onClick={e => { e.stopPropagation(); handleDelete(w.id) }}
                  style={{ ...ghostBtn, padding: '6px 10px', color: '#DC2626' }}
                  title="Delete"
                >
                  <Trash2 size={14}/>
                </button>
                <ChevronRight size={15} color="#94A3B8"/>
              </div>
            </div>
          ))}
        </div>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}

/* ─── Sub-components ─────────────────────────────────────── */
function Section({ title, icon, children }) {
  return (
    <div style={{ ...card, marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid #F1F5F9' }}>
        <span style={{ color: '#4F46E5' }}>{icon}</span>
        <span style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>{title}</span>
      </div>
      {children}
    </div>
  )
}

function Grid2({ children }) {
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>{children}</div>
}

function Field({ label, value, onChange, type = 'text', placeholder, bold, required, children }) {
  return (
    <div>
      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#94A3B8', marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        {label}{required && ' *'}
      </label>
      {children || (
        <input
          type={type}
          value={value ?? ''}
          onChange={e => onChange?.(e.target.value)}
          placeholder={placeholder}
          required={required}
          style={{ ...inp, fontWeight: bold ? 700 : 400 }}
        />
      )}
    </div>
  )
}

function Select({ value, onChange, children }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)} style={{ ...inp, cursor: 'pointer' }}>
      {children}
    </select>
  )
}

function ConfBar({ value }) {
  if (value == null) return <span style={{ color: '#94A3B8' }}>—</span>
  const pct = Math.min(100, Math.max(0, Number(value)))
  const color = pct >= 90 ? '#16A34A' : pct >= 70 ? '#D97706' : '#DC2626'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{ width: 48, height: 4, background: '#F1F5F9', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 2 }}/>
      </div>
      <span style={{ color, fontWeight: 600, fontSize: 11 }}>{pct.toFixed(0)}%</span>
    </div>
  )
}

function AuditCard({ label, name, date }) {
  return (
    <div style={{ background: '#F7F8FA', borderRadius: 10, padding: '12px 14px' }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 600, color: '#0F172A' }}>{name || '—'}</div>
      <div style={{ fontSize: 11, color: '#94A3B8' }}>{date}</div>
    </div>
  )
}

function ErrBox({ children, style }) {
  return (
    <div style={{ background: 'rgba(239,68,68,0.07)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 10, padding: '10px 14px', fontSize: 13, color: '#DC2626', ...style }}>
      {children}
    </div>
  )
}

function Spinner() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
      <div style={{ width: 28, height: 28, border: '3px solid #E8EAED', borderTopColor: '#4F46E5', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }}/>
    </div>
  )
}

/* ─── Styles ─────────────────────────────────────────────── */
const pageWrap  = { padding: '24px', fontFamily: "'Inter', -apple-system, sans-serif", maxWidth: 1100, margin: '0 auto' }
const heading   = { fontSize: 22, fontWeight: 800, color: '#0F172A', margin: 0 }
const card      = { background: '#fff', border: '1px solid #E8EAED', borderRadius: 16, padding: 20, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }
const inp       = { width: '100%', boxSizing: 'border-box', background: '#fff', border: '1px solid #E8EAED', borderRadius: 10, padding: '10px 13px', fontSize: 13, color: '#0F172A', outline: 'none', fontFamily: 'inherit', minHeight: 40 }
const primaryBtn = { display: 'inline-flex', alignItems: 'center', gap: 6, background: 'linear-gradient(135deg, #4F46E5, #7C3AED)', border: 'none', borderRadius: 10, padding: '10px 20px', fontSize: 14, fontWeight: 700, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }
const ghostBtn   = { display: 'inline-flex', alignItems: 'center', gap: 6, background: '#F7F8FA', border: '1px solid #E8EAED', borderRadius: 10, padding: '10px 16px', fontSize: 13, fontWeight: 600, color: '#374151', cursor: 'pointer', fontFamily: 'inherit' }
const successBtn = { display: 'inline-flex', alignItems: 'center', gap: 6, background: '#16A34A', border: 'none', borderRadius: 10, padding: '10px 20px', fontSize: 14, fontWeight: 700, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }
const exportBtn  = { display: 'inline-flex', alignItems: 'center', gap: 6, background: '#0F172A', border: 'none', borderRadius: 10, padding: '10px 20px', fontSize: 14, fontWeight: 700, color: '#fff', cursor: 'pointer', fontFamily: 'inherit' }
const td         = { padding: '8px 10px', color: '#374151', verticalAlign: 'middle' }
