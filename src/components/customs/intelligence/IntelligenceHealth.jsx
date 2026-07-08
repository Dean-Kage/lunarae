import { useState, useEffect, useCallback } from 'react'
import { Database, RefreshCw, CheckCircle, XCircle, AlertTriangle, Wrench, Clock } from 'lucide-react'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd',
}
const card    = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20 }
const btnGold = { background: 'linear-gradient(135deg,#e9ba4c,#c8921a)', border: 'none', borderRadius: 9, padding: '8px 18px', fontSize: 12, fontWeight: 700, color: '#06090f', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }
const btnSec  = { background: C.panel, border: `1px solid ${C.border}`, borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: C.sub, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }

const STATUS_CONFIG = {
  GREEN:  { color: C.green, bg: 'rgba(74,222,128,0.12)',  border: 'rgba(74,222,128,0.3)',  label: 'Healthy' },
  YELLOW: { color: C.gold,  bg: 'rgba(233,186,76,0.10)',  border: 'rgba(233,186,76,0.3)',  label: 'Warning' },
  RED:    { color: C.red,   bg: 'rgba(248,113,113,0.10)', border: 'rgba(248,113,113,0.3)', label: 'Degraded' },
}

const COUNT_LABELS = {
  learned_classifications:  'Learned Rules',
  statutory_instruments:    'Statutory Instruments',
  tariff_rules:             'Tariff Rules',
  tariff_history:           'Tariff History Records',
  tariff_versions:          'Tariff Versions',
  licence_rules:            'Licence Rules',
  cbca_rules:               'CBCA Rules',
  knowledge_documents:      'Knowledge Documents',
  knowledge_chunks:         'Knowledge Chunks',
  knowledge_timeline:       'Timeline Events',
  classification_feedback:  'Classification Feedback',
  classification_training:  'Training Records',
  classification_patterns:  'Classification Patterns',
}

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

function fmt(n) {
  if (n === null || n === undefined) return '—'
  return Number(n).toLocaleString()
}

export default function IntelligenceHealth() {
  const [health,    setHealth]    = useState(null)
  const [loading,   setLoading]   = useState(false)
  const [repairing, setRepairing] = useState(false)
  const [repairLog, setRepairLog] = useState(null)
  const [toast,     setToast]     = useState(null)

  function showToast(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 4000)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch('/api/customs/intelligence/health')
      setHealth(res)
    } catch (e) { showToast(e.message, true) }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function handleRepair() {
    if (!window.confirm('Re-run the Intelligence installer? This is safe and non-destructive.')) return
    setRepairing(true)
    setRepairLog(null)
    try {
      const res = await apiFetch('/api/customs/intelligence/health/repair', { method: 'POST' })
      setRepairLog(res)
      showToast(`Repair complete — ${res.tables_now_present} tables present`)
      await load()
    } catch (e) { showToast(e.message, true) }
    setRepairing(false)
  }

  const cfg = health ? (STATUS_CONFIG[health.status] || STATUS_CONFIG.RED) : null

  return (
    <div style={{ color: C.text, fontFamily: "'DM Sans', sans-serif" }}>
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 999, background: toast.err ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.12)', border: `1px solid ${toast.err ? C.red : C.green}`, borderRadius: 10, padding: '10px 18px', fontSize: 13, color: toast.err ? C.red : C.green }}>{toast.msg}</div>
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
        <Database size={18} color={C.gold} />
        <span style={{ fontSize: 16, fontWeight: 700 }}>Intelligence Database Health</span>
        <div style={{ flex: 1 }} />
        {health && (
          <span style={{ fontSize: 11, color: C.muted, display: 'flex', alignItems: 'center', gap: 4 }}>
            <Clock size={11} />Checked {new Date(health.checked_at).toLocaleTimeString()} ({health.check_ms}ms)
          </span>
        )}
        <button onClick={load} disabled={loading} style={{ ...btnSec, opacity: loading ? 0.6 : 1 }}>
          <RefreshCw size={12} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
          {loading ? 'Checking…' : 'Refresh'}
        </button>
        <button onClick={handleRepair} disabled={repairing} style={{ ...btnGold, opacity: repairing ? 0.6 : 1 }}>
          <Wrench size={13} />{repairing ? 'Repairing…' : 'Repair Database'}
        </button>
      </div>

      {!health && !loading && (
        <div style={{ ...card, color: C.muted, textAlign: 'center', padding: 40 }}>Loading health status…</div>
      )}

      {health && (
        <>
          {/* Status banner */}
          <div style={{ ...card, marginBottom: 20, background: cfg.bg, border: `1px solid ${cfg.border}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {health.status === 'GREEN'
                  ? <CheckCircle size={22} color={C.green} />
                  : health.status === 'YELLOW'
                  ? <AlertTriangle size={22} color={C.gold} />
                  : <XCircle size={22} color={C.red} />
                }
                <div>
                  <div style={{ fontSize: 17, fontWeight: 800, color: cfg.color }}>{cfg.label}</div>
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>
                    {health.total_present} / {health.total_required} tables installed
                    {health.missing_tables.length > 0 && ` — ${health.missing_tables.length} missing`}
                  </div>
                </div>
              </div>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 24 }}>
                <div>
                  <div style={{ fontSize: 10, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Version</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: cfg.color }}>{health.version}</div>
                </div>
                <div>
                  <div style={{ fontSize: 10, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Tables</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: cfg.color }}>{health.total_present}/{health.total_required}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Missing tables alert */}
          {health.missing_tables.length > 0 && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)', borderRadius: 12, padding: '14px 18px', marginBottom: 18 }}>
              <XCircle size={16} color={C.red} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.red, marginBottom: 5 }}>Missing Tables</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {health.missing_tables.map(t => (
                    <span key={t} style={{ fontSize: 11, fontFamily: 'monospace', background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.3)', borderRadius: 5, padding: '2px 8px', color: C.red }}>{t}</span>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: C.sub, marginTop: 8 }}>Click <strong style={{ color: C.text }}>Repair Database</strong> to install missing tables.</div>
              </div>
            </div>
          )}

          {/* Missing indexes alert */}
          {health.missing_indexes.length > 0 && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: 'rgba(233,186,76,0.08)', border: '1px solid rgba(233,186,76,0.25)', borderRadius: 12, padding: '14px 18px', marginBottom: 18 }}>
              <AlertTriangle size={16} color={C.gold} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.gold, marginBottom: 5 }}>Missing Indexes</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {health.missing_indexes.map(idx => (
                    <span key={idx} style={{ fontSize: 11, fontFamily: 'monospace', background: 'rgba(233,186,76,0.12)', border: '1px solid rgba(233,186,76,0.3)', borderRadius: 5, padding: '2px 8px', color: C.gold }}>{idx}</span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Two-column layout */}
          <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            {/* Table status */}
            <div style={{ ...card, flex: '1 1 320px' }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 14, color: C.text }}>Table Status</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {[
                  ['AI Classification',  ['learned_classifications', 'classification_feedback', 'classification_training', 'classification_patterns']],
                  ['Statutory Instruments', ['statutory_instruments', 'si_hs_changes']],
                  ['Tariff Engine',      ['tariff_rules', 'tariff_history', 'tariff_versions']],
                  ['Compliance',         ['licence_rules', 'cbca_rules']],
                  ['Knowledge Base',     ['knowledge_documents', 'knowledge_chunks', 'knowledge_embeddings']],
                  ['Platform',           ['knowledge_timeline', 'system_versions']],
                ].map(([section, tables]) => (
                  <div key={section} style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 10, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700, marginBottom: 5 }}>{section}</div>
                    {tables.map(t => {
                      const present = health.installed_tables.includes(t)
                      return (
                        <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', borderBottom: `1px solid rgba(30,58,95,0.15)` }}>
                          {present
                            ? <CheckCircle size={13} color={C.green} />
                            : <XCircle size={13} color={C.red} />
                          }
                          <span style={{ fontSize: 12, fontFamily: 'monospace', color: present ? C.text : C.red, flex: 1 }}>{t}</span>
                          {health.counts[t] !== undefined && (
                            <span style={{ fontSize: 11, color: C.muted }}>{fmt(health.counts[t])} rows</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>

            {/* Key metrics */}
            <div style={{ flex: '1 1 280px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ ...card }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 14, color: C.text }}>Key Metrics</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {Object.entries(COUNT_LABELS).map(([key, label]) => {
                    const val = health.counts[key]
                    if (val === undefined) return null
                    return (
                      <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: `1px solid rgba(30,58,95,0.15)` }}>
                        <span style={{ fontSize: 12, color: C.sub }}>{label}</span>
                        <span style={{ fontSize: 14, fontWeight: 700, color: val > 0 ? C.text : C.muted }}>{fmt(val)}</span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Repair log */}
              {repairLog && (
                <div style={{ ...card, background: 'rgba(74,222,128,0.06)', border: '1px solid rgba(74,222,128,0.2)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: C.green, marginBottom: 10 }}>Last Repair Result</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: C.sub }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Statements executed</span>
                      <span style={{ color: C.text, fontWeight: 600 }}>{repairLog.install_report?.executed ?? '—'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Statements skipped</span>
                      <span style={{ color: C.text, fontWeight: 600 }}>{repairLog.install_report?.skipped ?? '—'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Execution time</span>
                      <span style={{ color: C.text, fontWeight: 600 }}>{repairLog.install_report?.ms ?? '—'}ms</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Tables present after</span>
                      <span style={{ color: C.green, fontWeight: 600 }}>{repairLog.tables_now_present}</span>
                    </div>
                    {repairLog.install_report?.tablesCreated?.length > 0 && (
                      <div style={{ marginTop: 6, padding: '8px 10px', background: 'rgba(6,9,15,0.4)', borderRadius: 7 }}>
                        <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Tables created</div>
                        {repairLog.install_report.tablesCreated.map(t => (
                          <div key={t} style={{ fontSize: 11, fontFamily: 'monospace', color: C.green }}>{t}</div>
                        ))}
                      </div>
                    )}
                    {repairLog.install_report?.warnings?.length > 0 && (
                      <div style={{ marginTop: 6, padding: '8px 10px', background: 'rgba(248,113,113,0.06)', border: '1px solid rgba(248,113,113,0.15)', borderRadius: 7 }}>
                        <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Warnings ({repairLog.install_report.warnings.length})</div>
                        {repairLog.install_report.warnings.slice(0, 5).map((w, i) => (
                          <div key={i} style={{ fontSize: 10, fontFamily: 'monospace', color: C.red, marginBottom: 2 }}>{w}</div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <style>{`@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}
