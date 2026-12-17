/* Admin → Email campaigns.
   Feature announcements to registered users (e.g. "Chinese invoice? No worries.").
   Order of use: look at the preview → send a test to yourself → send to everyone.
   Each person gets a campaign once; people who unsubscribe are skipped; sending is throttled
   because the mailbox has an hourly limit. Nothing is sent until you confirm. */
import { useCallback, useEffect, useRef, useState } from 'react'

const C = { text: '#0F172A', sub: '#475569', muted: '#94A3B8', line: '#E8EAED', brand: '#6A45F5', green: '#0F9D8A', amber: '#B45309', red: '#DC2626' }
const api = (url, body) => fetch(url, { method: body ? 'POST' : 'GET', credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || d.message || `Request failed (${r.status})`); return d })
const btn = (bg, color = '#fff', border = 'none') => ({ border, background: bg, color, borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' })

function Stat({ label, value, color = C.text }) {
  return (
    <div style={{ flex: '1 1 110px', background: '#F8FAFC', border: `1px solid ${C.line}`, borderRadius: 12, padding: '10px 14px' }}>
      <div style={{ fontSize: 11.5, color: C.sub, fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color, marginTop: 2 }}>{value ?? '—'}</div>
    </div>
  )
}

function Campaign({ c, info, reload }) {
  const [preview, setPreview] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [job, setJob] = useState(c.job)
  const timer = useRef(null)
  const counts = c.counts || {}
  const running = job && !job.finished

  useEffect(() => { api(`/api/admin/campaigns/${c.key}/preview`).then(setPreview).catch(e => setNote(e.message)) }, [c.key])

  const poll = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      try {
        const d = await api(`/api/admin/campaigns/${c.key}/job`)
        setJob(d.job)
        if (d.job && !d.job.finished) poll()
        else { reload(); if (d.job) setNote(d.job.reason ? `Stopped: ${d.job.reason}` : `Finished — ${d.job.sent} sent${d.job.failed ? `, ${d.job.failed} failed` : ''}.`) }
      } catch { poll() }
    }, 2000)
  }, [c.key, reload])
  useEffect(() => { if (running) poll(); return () => clearTimeout(timer.current) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const test = async () => {
    setBusy('test'); setNote('')
    try { const d = await api(`/api/admin/campaigns/${c.key}/test`, {}); setNote(d.message) } catch (e) { setNote(e.message) }
    setBusy('')
  }
  const send = async () => {
    const n = Math.min(counts.waiting || 0, info.maxPerRun)
    const mins = Math.ceil(n * info.delaySeconds / 60)
    if (!window.confirm(
      `Send "${c.subject}" to ${n} ${n === 1 ? 'person' : 'people'} now?\n\n` +
      `• One email every ${info.delaySeconds} seconds — about ${mins} minute${mins === 1 ? '' : 's'}. You can leave this page open or come back later.\n` +
      `• Nobody gets it twice, and people who unsubscribed are skipped.\n` +
      (counts.waiting > info.maxPerRun ? `• ${counts.waiting - n} more will be left for the next run (max ${info.maxPerRun} per run, to stay under the mailbox's hourly limit).\n` : '') +
      `\nThis cannot be undone once emails have gone out.`)) return
    setBusy('send'); setNote('')
    try { const d = await api(`/api/admin/campaigns/${c.key}/send`, { confirm: c.key }); setJob(d.job); poll() } catch (e) { setNote(e.message) }
    setBusy('')
  }
  const stop = async () => { await api(`/api/admin/campaigns/${c.key}/stop`, {}).catch(() => {}); setNote('Stopping after the current email…') }

  return (
    <div style={{ background: '#fff', border: `1px solid ${C.line}`, borderRadius: 16, padding: 20, display: 'grid', gridTemplateColumns: 'minmax(280px,1fr) minmax(300px,420px)', gap: 24 }} className="ec-grid">
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: C.brand, textTransform: 'uppercase', letterSpacing: '.06em' }}>{c.name}</div>
        <div style={{ fontSize: 19, fontWeight: 800, marginTop: 4 }}>{c.subject}</div>
        <div style={{ fontSize: 13, color: C.sub, marginTop: 4 }}>Inbox preview line: “{c.preheader}”</div>

        {counts && c.counts ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
            <Stat label="Registered people" value={counts.audience} />
            <Stat label="Already sent" value={counts.sent} color={C.green} />
            <Stat label="Waiting" value={counts.waiting} color={C.brand} />
            <Stat label="Unsubscribed" value={counts.optedOut} color={C.muted} />
          </div>
        ) : null}

        {running && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Sending… {job.done} of {job.total} ({job.sent} sent{job.failed ? `, ${job.failed} failed` : ''})</div>
            <div style={{ height: 8, borderRadius: 99, background: '#EEF0F4', marginTop: 6, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${job.total ? (job.done / job.total) * 100 : 0}%`, background: C.brand, transition: 'width .4s' }} />
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 18 }}>
          <button style={btn('#fff', C.text, `1px solid ${C.line}`)} disabled={!!busy || !info.emailConfigured} onClick={test}>
            {busy === 'test' ? 'Sending test…' : '1 · Send a test to me'}
          </button>
          {running
            ? <button style={btn('#fff', C.red, `1px solid #FCA5A5`)} onClick={stop}>Stop sending</button>
            : <button style={{ ...btn(C.brand), opacity: (!counts.waiting || !info.emailConfigured || busy) ? 0.5 : 1 }} disabled={!counts.waiting || !info.emailConfigured || !!busy} onClick={send}>
                {busy === 'send' ? 'Starting…' : `2 · Send to ${Math.min(counts.waiting || 0, info.maxPerRun)} ${counts.waiting === 1 ? 'person' : 'people'}`}
              </button>}
        </div>
        {note && <div role="status" style={{ marginTop: 12, fontSize: 13, color: /could not|failed|Stopped|not set up/i.test(note) ? C.amber : C.green, fontWeight: 600 }}>{note}</div>}

        <ul style={{ margin: '18px 0 0', paddingLeft: 18, fontSize: 12.5, color: C.sub, lineHeight: 1.7 }}>
          <li>Goes to active accounts with an email address (not super admins). Nobody gets it twice.</li>
          <li>Each email has an <b>Unsubscribe</b> link; Gmail also shows its own unsubscribe button.</li>
          <li>The animated picture loads from <b>{info.siteUrl}</b> — it only shows once the latest update is live there.</li>
          <li>Up to {info.maxPerRun} people per run, one every {info.delaySeconds} s. If your mailbox's hourly limit is hit, sending stops by itself — run it again later and it carries on where it stopped.</li>
        </ul>
      </div>

      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: C.sub, marginBottom: 6 }}>What people will see</div>
        <div style={{ border: `1px solid ${C.line}`, borderRadius: 14, overflow: 'hidden', background: '#F4F2EE' }}>
          {preview
            ? <iframe title={`Preview: ${c.subject}`} srcDoc={preview.html} sandbox="" style={{ width: '100%', height: 640, border: 0, display: 'block' }} />
            : <div style={{ height: 640, display: 'grid', placeItems: 'center', color: C.muted, fontSize: 13 }}>Loading preview…</div>}
        </div>
      </div>
    </div>
  )
}

export default function EmailCampaignsAdmin() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const load = useCallback(() => { api('/api/admin/campaigns').then(d => { setData(d); setErr('') }).catch(e => setErr(e.message)) }, [])
  useEffect(() => { load() }, [load])

  return (
    <div style={{ fontFamily: "'Inter',-apple-system,sans-serif", color: C.text }}>
      <style>{`@media (max-width: 900px){ .ec-grid{ grid-template-columns: 1fr !important } }`}</style>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Email campaigns</h2>
        <p style={{ margin: '6px 0 0', color: C.sub, fontSize: 13.5, lineHeight: 1.6, maxWidth: 820 }}>
          Announce one feature at a time to everyone who registered. Check the preview, <b>send a test to yourself</b>, then send it to everyone.
        </p>
      </div>
      {err && <div style={{ color: C.red, fontSize: 13.5, marginBottom: 12 }}>{err}</div>}
      {data?.needsMigration && (
        <div style={{ background: '#FFF7ED', border: '1px solid #FDBA74', color: C.amber, borderRadius: 12, padding: '12px 14px', fontSize: 13.5, marginBottom: 14 }}>
          The database needs migration <b>0014 (email_campaigns)</b> before campaigns can be sent.
        </div>
      )}
      {data && !data.emailConfigured && (
        <div style={{ background: '#FFF7ED', border: '1px solid #FDBA74', color: C.amber, borderRadius: 12, padding: '12px 14px', fontSize: 13.5, marginBottom: 14 }}>
          Email is not set up on this server (SMTP settings missing in server/.env), so nothing can be sent yet. You can still look at the preview.
        </div>
      )}
      {!data && !err && <div style={{ color: C.muted, fontSize: 13.5 }}>Loading…</div>}
      <div style={{ display: 'grid', gap: 18 }}>
        {(data?.campaigns || []).map(c => <Campaign key={c.key} c={c} info={data} reload={load} />)}
      </div>
    </div>
  )
}
