import { useState, useEffect, useCallback } from 'react'
import { BookOpen, Plus, Trash2, RefreshCw, X, Search, Upload, AlertTriangle } from 'lucide-react'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd',
}
const card    = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }
const inp     = { background: 'rgba(6,9,15,0.7)', border: `1px solid ${C.border}`, borderRadius: 9, padding: '9px 13px', fontSize: 13, color: C.text, outline: 'none', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' }
const btnGold = { background: 'linear-gradient(135deg,#e9ba4c,#c8921a)', border: 'none', borderRadius: 9, padding: '8px 18px', fontSize: 12, fontWeight: 700, color: '#06090f', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }
const btnSec  = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: C.sub, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }
const btnDanger = { background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)', borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: C.red, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }

const DOC_TYPES = ['Tariff Book', 'CBCA List', 'MCAZ List', 'Import Licence List', 'SI Update', 'Trade Agreement', 'Customs Handbook', 'Other']
const TYPE_COLOR = { 'Tariff Book': C.gold, 'CBCA List': C.blue, 'MCAZ List': C.green, 'SI Update': '#a78bfa', 'Trade Agreement': '#fb923c', 'Other': C.sub }

function authHeaders() {
  const t = localStorage.getItem('lunarae_auth_token')
  return { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }
}
async function apiFetch(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { ...authHeaders(), ...(opts.headers || {}) } })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Request failed')
  return data
}

function splitIntoChunks(text, size = 500) {
  const chunks = []
  for (let i = 0; i < text.length; i += size) {
    chunks.push({ chunk_text: text.slice(i, i + size), chunk_type: 'text', chunk_index: chunks.length })
  }
  return chunks
}

function Modal({ title, onClose, children }) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 900, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div style={{ ...card, maxWidth: 520, width: '100%', maxHeight: '88vh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{title}</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: C.sub, cursor: 'pointer', padding: 4 }}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export default function KnowledgeBase() {
  const [docs,     setDocs]     = useState([])
  const [stats,    setStats]    = useState({})
  const [selected, setSelected] = useState(null)
  const [chunks,   setChunks]   = useState([])
  const [loading,  setLoading]  = useState(false)
  const [showUpload, setShowUpload] = useState(false)
  const [query,    setQuery]    = useState('')
  const [results,  setResults]  = useState(null)
  const [searching, setSearching] = useState(false)
  const [toast,    setToast]    = useState(null)
  const [uploadState, setUploadState] = useState({ step: '', pct: 0, error: '' })
  const [uploadForm,  setUploadForm]  = useState({ title: '', document_type: 'Tariff Book', file: null })
  const [preview,     setPreview]     = useState(null)

  function showToast(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 4000)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [dr, sr] = await Promise.all([
        apiFetch('/api/customs/intelligence/knowledge/documents'),
        apiFetch('/api/customs/intelligence/knowledge/stats'),
      ])
      setDocs(dr.data || [])
      setStats(sr.data || {})
    } catch (e) { showToast(e.message, true) }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function selectDoc(doc) {
    setSelected(doc)
    setResults(null)
    try {
      const res = await apiFetch(`/api/customs/intelligence/knowledge/documents/${doc.id}/chunks`)
      setChunks(res.data || [])
    } catch { setChunks([]) }
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this document and all its chunks?')) return
    try {
      await apiFetch(`/api/customs/intelligence/knowledge/documents/${id}`, { method: 'DELETE' })
      showToast('Document deleted')
      if (selected?.id === id) { setSelected(null); setChunks([]) }
      load()
    } catch (e) { showToast(e.message, true) }
  }

  async function handleSearch(e) {
    e.preventDefault()
    if (!query.trim()) return
    setSearching(true)
    setResults(null)
    try {
      const res = await apiFetch(`/api/customs/intelligence/knowledge/search?q=${encodeURIComponent(query)}`)
      setResults(res.data || [])
    } catch (e) { showToast(e.message, true) }
    setSearching(false)
  }

  async function handleExtractPreview(e) {
    e.preventDefault()
    if (!uploadForm.file) return
    try {
      setUploadState({ step: 'Extracting text…', pct: 20, error: '' })
      const fd = new FormData()
      fd.append('file', uploadForm.file)
      const token = localStorage.getItem('lunarae_auth_token')
      const extRes = await fetch('/api/extract', { method: 'POST', body: fd, headers: token ? { Authorization: `Bearer ${token}` } : {} })
      const extData = await extRes.json()
      if (!extRes.ok) throw new Error(extData.error || 'Extraction failed')
      if (!extData.text) throw new Error(extData.warning || 'No text extracted')
      const chunks = splitIntoChunks(extData.text, 500)
      setPreview({ text: extData.text, chunks })
      setUploadState({ step: '', pct: 0, error: '' })
    } catch (e) {
      setUploadState({ step: '', pct: 0, error: e.message })
    }
  }

  async function handleConfirmUpload() {
    if (!preview) return
    const user = JSON.parse(localStorage.getItem('lunarae_user') || '{}')
    try {
      setUploadState({ step: 'Creating document record…', pct: 45, error: '' })
      const docRes = await apiFetch('/api/customs/intelligence/knowledge/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: uploadForm.title || uploadForm.file.name,
          document_type: uploadForm.document_type,
          uploaded_by: user.email || user.full_name || 'admin',
          file_path: uploadForm.file.name,
          file_size: uploadForm.file.size,
        }),
      })
      const docId = docRes.data?.id
      if (!docId) throw new Error('Failed to create document record')

      setUploadState({ step: 'Indexing content…', pct: 70, error: '' })
      await apiFetch(`/api/customs/intelligence/knowledge/documents/${docId}/chunks`, {
        method: 'POST',
        body: JSON.stringify({ chunks: preview.chunks }),
      })

      setUploadState({ step: 'Done', pct: 100, error: '' })
      showToast(`Uploaded — ${preview.chunks.length} chunks indexed`)
      setTimeout(() => {
        setShowUpload(false)
        setUploadForm({ title: '', document_type: 'Tariff Book', file: null })
        setUploadState({ step: '', pct: 0, error: '' })
        setPreview(null)
        load()
      }, 800)
    } catch (e) {
      setUploadState({ step: '', pct: 0, error: e.message })
      showToast(e.message, true)
    }
  }

  return (
    <div style={{ color: C.text, fontFamily: "'DM Sans', sans-serif" }}>
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 999, background: toast.err ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.12)', border: `1px solid ${toast.err ? C.red : C.green}`, borderRadius: 10, padding: '10px 18px', fontSize: 13, color: toast.err ? C.red : C.green }}>{toast.msg}</div>
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <BookOpen size={18} color={C.gold} />
        <span style={{ fontSize: 16, fontWeight: 700 }}>Knowledge Base</span>
        <div style={{ flex: 1 }} />
        <button onClick={load} style={btnSec}><RefreshCw size={12} />Refresh</button>
        <button onClick={() => setShowUpload(true)} style={btnGold}><Upload size={13} />Upload Document</button>
      </div>

      {/* Stats */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        {[['Documents', stats.total_documents, C.blue], ['Total Chunks', stats.total_chunks, C.text]].map(([l, v, col]) => (
          <div key={l} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: '10px 18px' }}>
            <div style={{ fontSize: 11, color: C.sub }}>{l}</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: col }}>{v ?? '—'}</div>
          </div>
        ))}
      </div>

      {/* Search */}
      <form onSubmit={handleSearch} style={{ display: 'flex', gap: 8, marginBottom: 16, maxWidth: 480 }}>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0 12px', height: 38 }}>
          <Search size={13} color={C.muted} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search knowledge base…" style={{ flex: 1, background: 'none', border: 'none', outline: 'none', fontSize: 13, color: C.text, fontFamily: 'inherit' }} />
        </div>
        <button type="submit" style={{ ...btnSec, height: 38 }}>{searching ? '…' : 'Search'}</button>
      </form>

      {/* Search results */}
      {results && (
        <div style={{ ...card, marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 10 }}>Search Results ({results.length})</div>
          {results.length === 0 && <div style={{ color: C.muted, fontSize: 13 }}>No matches found</div>}
          {results.map((r, i) => (
            <div key={i} style={{ borderBottom: i < results.length - 1 ? `1px solid ${C.border}` : 'none', paddingBottom: 10, marginBottom: 10 }}>
              <div style={{ fontSize: 11, color: C.gold, marginBottom: 4 }}>{r.document_title || 'Unknown Document'}</div>
              <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.6 }}>{r.chunk_text?.slice(0, 300)}{r.chunk_text?.length > 300 ? '…' : ''}</div>
            </div>
          ))}
          <button onClick={() => setResults(null)} style={{ ...btnSec, marginTop: 8 }}>Clear Results</button>
        </div>
      )}

      {/* Main layout */}
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        {/* Doc list */}
        <div style={{ ...card, width: 260, flexShrink: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: C.sub, marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Documents</div>
          {loading && <div style={{ color: C.sub, fontSize: 13 }}>Loading…</div>}
          {docs.length === 0 && !loading && <div style={{ color: C.muted, fontSize: 13 }}>No documents uploaded yet</div>}
          {docs.map(d => (
            <div key={d.id} onClick={() => selectDoc(d)} style={{
              padding: '10px 12px', borderRadius: 9, cursor: 'pointer', marginBottom: 4,
              background: selected?.id === d.id ? 'rgba(233,186,76,0.08)' : 'transparent',
              border: `1px solid ${selected?.id === d.id ? 'rgba(233,186,76,0.2)' : 'transparent'}`,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 10, fontWeight: 600, color: TYPE_COLOR[d.document_type] || C.sub, background: `${TYPE_COLOR[d.document_type] || C.sub}22`, borderRadius: 4, padding: '1px 6px' }}>{d.document_type}</span>
                {d.version_number > 1 && <span style={{ fontSize: 10, fontWeight: 700, color: C.blue, background: 'rgba(96,165,250,0.15)', borderRadius: 4, padding: '1px 6px' }}>v{d.version_number}</span>}
                {d.is_current === 0 && <span style={{ fontSize: 10, color: C.muted, background: 'rgba(69,96,122,0.2)', borderRadius: 4, padding: '1px 6px' }}>old</span>}
              </div>
              <div style={{ fontSize: 12, fontWeight: 600, color: d.is_current === 0 ? C.muted : C.text, lineHeight: 1.3 }}>{d.title}</div>
              <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{d.chunk_count || 0} chunks · {new Date(d.created_at).toLocaleDateString()}</div>
            </div>
          ))}
        </div>

        {/* Doc detail */}
        {selected ? (
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ ...card, marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{selected.title}</div>
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <span>{selected.document_type}</span>
                    <span>·</span>
                    <span>{selected.chunk_count || 0} chunks</span>
                    {selected.version_number > 1 && <span style={{ color: C.blue, fontWeight: 600 }}>v{selected.version_number}</span>}
                    <span>· Uploaded by {selected.uploaded_by}</span>
                    <span>· {new Date(selected.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
                <button onClick={() => handleDelete(selected.id)} style={{ ...btnDanger, padding: '6px 12px' }}><Trash2 size={12} />Delete</button>
              </div>
            </div>
            <div style={{ ...card, maxHeight: 400, overflowY: 'auto' }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: C.sub, marginBottom: 10 }}>Content Chunks ({chunks.length})</div>
              {chunks.map((ch, i) => (
                <div key={ch.id} style={{ borderBottom: i < chunks.length - 1 ? `1px solid rgba(30,58,95,0.2)` : 'none', paddingBottom: 8, marginBottom: 8 }}>
                  <div style={{ fontSize: 10, color: C.muted, marginBottom: 3 }}>Chunk {ch.chunk_index + 1}</div>
                  <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.6 }}>{ch.chunk_text}</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: 14 }}>Select a document to view its chunks</div>
        )}
      </div>

      {/* Upload Modal */}
      {showUpload && (
        <Modal title="Upload Document" onClose={() => { setShowUpload(false); setUploadState({ step: '', pct: 0, error: '' }); setPreview(null) }}>
          {!preview ? (
            <form onSubmit={handleExtractPreview}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Document Title</div>
                  <input value={uploadForm.title} onChange={e => setUploadForm(p => ({ ...p, title: e.target.value }))} placeholder="Zimbabwe Tariff Book 2024" style={inp} />
                </div>
                <div>
                  <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>Document Type *</div>
                  <select value={uploadForm.document_type} onChange={e => setUploadForm(p => ({ ...p, document_type: e.target.value }))} style={inp}>
                    {DOC_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: C.sub, marginBottom: 5 }}>File * (PDF, DOCX, XLSX, CSV, TXT)</div>
                  <input type="file" accept=".pdf,.docx,.xlsx,.csv,.txt" onChange={e => setUploadForm(p => ({ ...p, file: e.target.files[0] }))} style={{ ...inp, cursor: 'pointer' }} required />
                </div>
                {uploadState.step && (
                  <div style={{ background: 'rgba(6,9,15,0.6)', borderRadius: 10, padding: '12px 14px' }}>
                    <div style={{ fontSize: 12, color: C.gold, marginBottom: 8 }}>{uploadState.step}</div>
                    <div style={{ background: 'rgba(30,45,71,0.9)', borderRadius: 4, height: 4, overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${uploadState.pct}%`, background: 'linear-gradient(90deg,#e9ba4c,#c8921a)', transition: 'width 0.4s ease', borderRadius: 4 }} />
                    </div>
                  </div>
                )}
                {uploadState.error && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)', borderRadius: 9, padding: '10px 14px' }}>
                    <AlertTriangle size={14} color={C.red} style={{ flexShrink: 0, marginTop: 1 }} />
                    <div style={{ fontSize: 12, color: C.red }}>{uploadState.error}</div>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                  <button type="button" onClick={() => { setShowUpload(false); setUploadState({ step: '', pct: 0, error: '' }) }} style={btnSec}>Cancel</button>
                  <button type="submit" disabled={!!uploadState.step} style={{ ...btnGold, opacity: uploadState.step ? 0.6 : 1 }}><Upload size={13} />{uploadState.step ? 'Extracting…' : 'Extract & Preview'}</button>
                </div>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ background: 'rgba(74,222,128,0.06)', border: '1px solid rgba(74,222,128,0.2)', borderRadius: 10, padding: '12px 14px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: C.green, marginBottom: 6 }}>Import Preview</div>
                <div style={{ display: 'flex', gap: 20, fontSize: 12, color: C.sub, marginBottom: 10 }}>
                  <span><span style={{ color: C.text, fontWeight: 600 }}>{preview.chunks.length}</span> chunks will be created</span>
                  <span><span style={{ color: C.text, fontWeight: 600 }}>{preview.text.length.toLocaleString()}</span> characters extracted</span>
                </div>
                <div style={{ fontSize: 11, color: C.sub, background: 'rgba(6,9,15,0.5)', borderRadius: 8, padding: 10, maxHeight: 140, overflowY: 'auto', lineHeight: 1.6 }}>
                  {preview.text.slice(0, 600)}{preview.text.length > 600 ? '…' : ''}
                </div>
              </div>
              {uploadState.step && (
                <div style={{ background: 'rgba(6,9,15,0.6)', borderRadius: 10, padding: '12px 14px' }}>
                  <div style={{ fontSize: 12, color: C.gold, marginBottom: 8 }}>{uploadState.step}</div>
                  <div style={{ background: 'rgba(30,45,71,0.9)', borderRadius: 4, height: 4, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${uploadState.pct}%`, background: 'linear-gradient(90deg,#e9ba4c,#c8921a)', transition: 'width 0.4s ease', borderRadius: 4 }} />
                  </div>
                </div>
              )}
              {uploadState.error && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)', borderRadius: 9, padding: '10px 14px' }}>
                  <AlertTriangle size={14} color={C.red} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div style={{ fontSize: 12, color: C.red }}>{uploadState.error}</div>
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setPreview(null)} style={btnSec}>Back</button>
                <button type="button" onClick={handleConfirmUpload} disabled={!!uploadState.step} style={{ ...btnGold, opacity: uploadState.step ? 0.6 : 1 }}><Upload size={13} />{uploadState.step ? 'Publishing…' : 'Confirm & Publish'}</button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
