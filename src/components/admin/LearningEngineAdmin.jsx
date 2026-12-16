/**
 * SuperAdmin → Learning Engine
 * Import past declarations (ASYCUDA XML, Excel or CSV worksheets) as description → HS code precedents.
 * Only the goods description, the 8-digit tariff code and the origin country are kept — no values,
 * importer names or BOE numbers. Precedents add a suggestion and a reason to classification; they never
 * auto-approve on their own. API: /api/admin/learning-engine (super_admin only).
 */
import { useState, useEffect, useCallback } from 'react'

const API = '/api/admin/learning-engine'
const S = {
  card:  { background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: 20, marginBottom: 16 },
  h3:    { fontSize: 15, fontWeight: 700, color: '#0F172A', margin: '0 0 8px' },
  hint:  { fontSize: 12, color: '#64748B', margin: '4px 0 12px', lineHeight: 1.5 },
  input: { width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: 14 },
  pri:   { padding: '8px 16px', borderRadius: 8, border: 'none', background: '#4F46E5', color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 },
  sec:   { padding: '6px 12px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#fff', color: '#334155', cursor: 'pointer', fontSize: 12, fontWeight: 600 },
  kpis:  { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginBottom: 16 },
  kpi:   { background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: '14px 16px' },
  kNum:  { fontSize: 22, fontWeight: 700, color: '#0F172A' },
  kLbl:  { fontSize: 12, color: '#64748B' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th:    { textAlign: 'left', padding: '6px 8px', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 600, fontSize: 12 },
  td:    { padding: '6px 8px', borderBottom: '1px solid #F1F5F9', color: '#0F172A', verticalAlign: 'top' },
}
const fmtCode = c => (c && c.length === 8 ? `${c.slice(0, 4)}.${c.slice(4, 6)}.${c.slice(6)}` : c || '')
const pct = v => (v == null ? '—' : `${v}%`)

async function call(url, opts = {}) {
  const r = await fetch(url, { credentials: 'include', ...opts })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) { const e = new Error(d.error || `Request failed (${r.status})`); e.data = d; throw e }
  return d
}

function Msg({ msg }) {
  if (!msg) return null
  return <div style={{ ...S.hint, color: msg.err ? '#B91C1C' : '#047857', fontWeight: 600 }}>{msg.text}</div>
}

export default function LearningEngineAdmin() {
  const [stats, setStats] = useState(null)
  const [msg, setMsg] = useState(null)
  const [files, setFiles] = useState([])
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [q, setQ] = useState('')
  const [match, setMatch] = useState(null)
  const [evalRes, setEvalRes] = useState(null)

  const load = useCallback(() => {
    call(`${API}/stats`).then(setStats).catch(e => setMsg({ err: true, text: e.message }))
  }, [])
  useEffect(() => { load() }, [load])

  async function doImport() {
    if (!files.length) return
    setBusy(true); setMsg(null); setResult(null)
    try {
      const fd = new FormData()
      for (const f of files) fd.append('files', f)
      fd.append('label', label)
      const d = await call(`${API}/import`, { method: 'POST', body: fd })
      setResult(d); setMsg({ text: `Imported: ${d.added} new precedents, ${d.duplicate} repeats of known ones.` })
      setFiles([]); setLabel(''); load()
    } catch (e) { setMsg({ err: true, text: e.message }); if (e.data) setResult(e.data) }
    setBusy(false)
  }

  async function undo(id) {
    if (!window.confirm(`Withdraw everything batch #${id} added? Precedents it only repeated stay.`)) return
    try { const d = await call(`${API}/batches/${id}/undo`, { method: 'POST' }); setMsg({ text: `Batch #${id} withdrawn (${d.withdrawn} precedents).` }); load() }
    catch (e) { setMsg({ err: true, text: e.message }) }
  }

  async function test() {
    if (!q.trim()) return
    try { setMatch(await call(`${API}/match?q=${encodeURIComponent(q)}`)) } catch (e) { setMatch({ error: e.message }) }
  }

  async function evaluate() {
    setBusy(true); setEvalRes(null)
    try { setEvalRes(await call(`${API}/evaluate`, { method: 'POST' })) } catch (e) { setEvalRes({ error: e.message }) }
    setBusy(false)
  }

  const p = match && match.prediction
  return (
    <div style={{ maxWidth: 960 }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>Learning engine — past declarations</h2>
      <p style={S.hint}>
        Import real BOEs from clearing agents. Each line becomes a description → Zimbabwe HS code precedent that the
        classifier uses to suggest codes without an AI call. Only the goods description, tariff code and origin are stored.
        A precedent adds a suggestion and a reason for the reviewer — it never auto-approves a classification on its own.
      </p>
      <Msg msg={msg} />

      {stats && !stats.installed && (
        <div style={{ ...S.card, borderColor: '#FCD34D', background: '#FFFBEB' }}>
          <b>Database tables not installed.</b> Run migration 0012 (hs_precedents) on the database — after a backup — before importing.
        </div>
      )}
      {stats && stats.enabled === false && (
        <div style={{ ...S.card, borderColor: '#FCD34D', background: '#FFFBEB' }}>
          The engine is switched off (LEARNING_PRECEDENTS=off). Imports are stored but not used for classification.
        </div>
      )}

      {stats && (
        <div style={S.kpis}>
          <div style={S.kpi}><div style={S.kNum}>{Number(stats.precedents || 0).toLocaleString()}</div><div style={S.kLbl}>Distinct precedents</div></div>
          <div style={S.kpi}><div style={S.kNum}>{Number(stats.declaration_lines || 0).toLocaleString()}</div><div style={S.kLbl}>Declaration lines learned</div></div>
          <div style={S.kpi}><div style={S.kNum}>{Number(stats.codes || 0).toLocaleString()}</div><div style={S.kLbl}>HS codes covered</div></div>
          <div style={S.kpi}><div style={S.kNum}>{Number(stats.not_in_book || 0).toLocaleString()}</div><div style={S.kLbl}>Codes not in current tariff book (not used)</div></div>
        </div>
      )}

      <div style={S.card}>
        <h3 style={S.h3}>Import declarations</h3>
        <p style={S.hint}>
          ASYCUDA XML exports, or Excel/CSV worksheets with a goods-description column and an 8-digit tariff-code column
          (headers like "Description", "Commercial description", "HS code", "Tariff code", "Commodity code"). Up to 50 files, 20 MB each.
          Generic descriptions ("as per invoice", "goods", "parts") and codes shorter than 8 digits are skipped.
        </p>
        <input type="file" multiple accept=".xml,.xlsx,.xls,.csv" onChange={e => setFiles([...e.target.files])} style={{ marginBottom: 10 }} />
        <input style={{ ...S.input, marginBottom: 10 }} placeholder="Label, e.g. 'Agent X — 2024 Beitbridge BOEs' (optional)" value={label} maxLength={255} onChange={e => setLabel(e.target.value)} />
        <button style={{ ...S.pri, opacity: busy || !files.length ? 0.6 : 1 }} disabled={busy || !files.length} onClick={doImport}>
          {busy ? 'Working…' : `Import ${files.length || ''} file${files.length === 1 ? '' : 's'}`}
        </button>
        {result && (
          <div style={{ marginTop: 14 }}>
            {result.perFile && (
              <table style={S.table}>
                <thead><tr><th style={S.th}>File</th><th style={S.th}>Format</th><th style={S.th}>Lines read</th><th style={S.th}>Usable</th><th style={S.th}>Problem</th></tr></thead>
                <tbody>{result.perFile.map((f, i) => (
                  <tr key={i}><td style={S.td}>{f.file}</td><td style={S.td}>{f.format}</td><td style={S.td}>{f.lines}</td><td style={S.td}>{f.usable}</td><td style={{ ...S.td, color: '#B91C1C' }}>{f.error || ''}</td></tr>
                ))}</tbody>
              </table>
            )}
            {result.rejected && Object.keys(result.rejected).length > 0 && (
              <p style={S.hint}>Skipped lines: {Object.entries(result.rejected).map(([k, v]) => `${k} (${v})`).join(', ')}</p>
            )}
            {result.not_in_tariff_book > 0 && (
              <p style={S.hint}>{result.not_in_tariff_book} line(s) use codes not in the current tariff book — stored, but not suggested.</p>
            )}
          </div>
        )}
      </div>

      <div style={S.card}>
        <h3 style={S.h3}>Test a description</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <input style={S.input} placeholder="e.g. men's cotton t-shirts" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && test()} />
          <button style={S.sec} onClick={test}>Match</button>
        </div>
        {match && match.error && <p style={{ ...S.hint, color: '#B91C1C' }}>{match.error}</p>}
        {match && !match.error && !p && <p style={S.hint}>No similar past declaration found.</p>}
        {p && (
          <div style={{ marginTop: 10 }}>
            <p style={{ fontSize: 14, margin: '0 0 6px' }}>
              Suggests <b style={{ fontFamily: 'monospace' }}>{fmtCode(p.hsCode)}</b> · confidence {Math.round(p.confidence * 100)}% ·
              {' '}{Math.round(p.agreement * 100)}% of similar lines agree · {p.support} supporting declaration line(s) ·{' '}
              {match.would_be_used
                ? <span style={{ color: '#047857', fontWeight: 600 }}>would be offered to the classifier</span>
                : <span style={{ color: '#B45309', fontWeight: 600 }}>below the threshold — not used</span>}
            </p>
            <table style={S.table}>
              <thead><tr><th style={S.th}>Similar past description</th><th style={S.th}>HS code</th><th style={S.th}>Similarity</th><th style={S.th}>Times declared</th></tr></thead>
              <tbody>{(p.neighbours || []).map((n, i) => (
                <tr key={i}><td style={S.td}>{n.description}</td><td style={{ ...S.td, fontFamily: 'monospace' }}>{fmtCode(n.hsCode)}</td><td style={S.td}>{Math.round(n.similarity * 100)}%</td><td style={S.td}>{n.occurrences}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>

      <div style={S.card}>
        <h3 style={S.h3}>Accuracy test</h3>
        <p style={S.hint}>
          Holds back every 5th imported line, rebuilds the engine from the rest and checks what it would have predicted.
          Run this before relying on the engine, and again after large imports.
        </p>
        <button style={{ ...S.sec, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={evaluate}>Run accuracy test</button>
        {evalRes && evalRes.error && <p style={{ ...S.hint, color: '#B91C1C' }}>{evalRes.error}</p>}
        {evalRes && !evalRes.error && (
          <div style={{ marginTop: 10 }}>
            <p style={{ fontSize: 13, margin: '0 0 6px' }}>
              {evalRes.tested} test lines · answered {pct(evalRes.coverage_pct)} · of those, exact 8-digit code right {pct(evalRes.accuracy8_pct)},
              6-digit {pct(evalRes.accuracy6_pct)}, heading {pct(evalRes.accuracy4_pct)} · built-in keyword classifier (all lines) {pct(evalRes.keyword_accuracy8_pct)}
            </p>
            {evalRes.note && <p style={{ ...S.hint, color: '#B45309' }}>{evalRes.note}</p>}
            {evalRes.mistakes && evalRes.mistakes.length > 0 && (
              <table style={S.table}>
                <thead><tr><th style={S.th}>Description</th><th style={S.th}>Declared</th><th style={S.th}>Predicted</th></tr></thead>
                <tbody>{evalRes.mistakes.map((m, i) => (
                  <tr key={i}><td style={S.td}>{m.description}</td><td style={{ ...S.td, fontFamily: 'monospace' }}>{fmtCode(m.declared)}</td><td style={{ ...S.td, fontFamily: 'monospace' }}>{fmtCode(m.predicted)}</td></tr>
                ))}</tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {stats && stats.batches && stats.batches.length > 0 && (
        <div style={S.card}>
          <h3 style={S.h3}>Import batches</h3>
          <table style={S.table}>
            <thead><tr><th style={S.th}>#</th><th style={S.th}>Label</th><th style={S.th}>Type</th><th style={S.th}>Files</th><th style={S.th}>Read</th><th style={S.th}>New</th><th style={S.th}>Repeats</th><th style={S.th}>Skipped</th><th style={S.th}>When</th><th style={S.th}></th></tr></thead>
            <tbody>{stats.batches.map(b => (
              <tr key={b.id} style={{ opacity: b.status === 'undone' ? 0.5 : 1 }}>
                <td style={S.td}>{b.id}</td><td style={S.td}>{b.label || '—'}</td><td style={S.td}>{b.source_type}</td><td style={S.td}>{b.files}</td>
                <td style={S.td}>{b.rows_read}</td><td style={S.td}>{b.rows_added}</td><td style={S.td}>{b.rows_duplicate}</td><td style={S.td}>{b.rows_rejected}</td>
                <td style={S.td}>{b.created_at ? new Date(b.created_at).toLocaleString() : ''}</td>
                <td style={S.td}>{b.status === 'undone' ? 'withdrawn' : <button style={S.sec} onClick={() => undo(b.id)}>Undo</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}
