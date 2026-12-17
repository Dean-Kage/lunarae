/* Duty tracker — ZIMRA Public Notice 72 of 2026 (Payment After Assessment).
   Duty must be paid on the day of assessment or within 7 days (weekends and holidays count);
   paying within 3 days is encouraged. After 7 days unpaid, ZIMRA may automatically suspend the clearing
   agent's profile unless the station was told about the client's challenges.
   The agent enters the assessment date (Lunarae is not connected to ASYCUDA); the server works out
   the target day, the last day and today's status in Zimbabwe time. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'

const C = { text: '#0F172A', sub: '#475569', muted: '#94A3B8', line: '#E8EAED', bg: '#F7F8FA', brand: '#6A45F5', green: '#0F9D8A', amber: '#B45309', red: '#B91C1C' }
const STATE = {
  overdue:   { label: 'Overdue',        fg: '#B91C1C', bg: '#FEF2F2', bar: '#DC2626' },
  due_today: { label: 'Last day today', fg: '#B91C1C', bg: '#FEF2F2', bar: '#DC2626' },
  due_soon:  { label: 'Due soon',       fg: '#B45309', bg: '#FFFBEB', bar: '#F59E0B' },
  on_track:  { label: 'On track',       fg: '#0F766E', bg: '#F0FDFA', bar: '#14B8A6' },
  paid:      { label: 'Paid',           fg: '#15803D', bg: '#F0FDF4', bar: '#22C55E' },
  paid_late: { label: 'Paid late',      fg: '#9A3412', bg: '#FFF7ED', bar: '#FB923C' },
}
const api = (url, method = 'GET', body) => fetch(url, { method, credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || d.message || `Request failed (${r.status})`); return d })
const btn = (bg, color = '#fff', border = 'none') => ({ border, background: bg, color, borderRadius: 10, padding: '8px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' })
const input = { width: '100%', boxSizing: 'border-box', padding: '9px 11px', border: `1px solid ${C.line}`, borderRadius: 9, fontSize: 13.5, fontFamily: 'inherit', background: '#fff' }
const card = { background: '#fff', border: `1px solid ${C.line}`, borderRadius: 14, padding: '14px 16px' }
const money = (a, c) => (a == null ? '—' : `${c || 'ZWG'} ${Number(a).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const fmt = d => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')
const todayLocal = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Harare' }).format(new Date())

function Label({ children, htmlFor }) {
  return <label htmlFor={htmlFor} style={{ display: 'block', fontSize: 12, fontWeight: 700, color: C.sub, marginBottom: 4 }}>{children}</label>
}

/* 7-day strip: day 0 … day 7, target marker at day 3 */
function DayStrip({ item }) {
  const s = STATE[item.state]
  const day = Math.max(0, Math.min(8, item.day))
  const paid = item.state === 'paid' || item.state === 'paid_late'
  return (
    <div aria-hidden style={{ display: 'flex', gap: 3, marginTop: 8 }}>
      {Array.from({ length: 8 }, (_, d) => (
        <div key={d} title={d === 3 ? '3-day target' : d === 7 ? 'Last day' : `Day ${d}`}
          style={{ flex: 1, height: 7, borderRadius: 4, background: !paid && d <= day ? s.bar : paid ? '#BBF7D0' : '#E2E8F0',
            outline: d === 3 ? `2px solid ${C.green}` : d === 7 ? `2px solid ${C.red}` : 'none', outlineOffset: 1 }}/>
      ))}
    </div>
  )
}

function AssessmentForm({ initial, boes, onSave, onCancel }) {
  const [f, setF] = useState(() => ({ assessment_date: todayLocal(), currency: 'ZWG', ...initial }))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const fromBoe = e => {
    const b = boes.find(x => String(x.id) === e.target.value)
    setF(x => ({ ...x, boe_id: b ? b.id : '', client_name: b ? (x.client_name || b.importer || '') : x.client_name }))
  }
  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await onSave({ ...f, boe_id: f.boe_id || null, amount: f.amount === '' ? null : f.amount }) } catch (x) { setErr(x.message) }
    setBusy(false)
  }
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }
  return (
    <form onSubmit={submit} style={{ ...card, marginBottom: 16, borderColor: '#C7D2FE' }}>
      <div style={{ fontSize: 15, fontWeight: 800, color: C.text, marginBottom: 12 }}>{initial?.id ? 'Edit assessment' : 'Add an assessment'}</div>
      {!initial?.id && boes.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <Label htmlFor="dt-boe">From a BOE in Lunarae (optional)</Label>
          <select id="dt-boe" value={f.boe_id || ''} onChange={fromBoe} style={input}>
            <option value="">— Not linked —</option>
            {boes.map(b => <option key={b.id} value={b.id} disabled={!!b.tracked_id}>
              {`${b.importer || 'BOE'} · #${b.id} · ${new Date(b.created_at).toLocaleDateString('en-GB')}${b.total_payable != null ? ` · est. US$${Number(b.total_payable).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : ''}${b.tracked_id ? ' (already tracked)' : ''}`}
            </option>)}
          </select>
        </div>
      )}
      <div style={grid}>
        <div><Label htmlFor="dt-date">Assessment date *</Label><input id="dt-date" type="date" required max={todayLocal()} value={f.assessment_date || ''} onChange={set('assessment_date')} style={input}/></div>
        <div><Label htmlFor="dt-client">Importer / client</Label><input id="dt-client" value={f.client_name || ''} onChange={set('client_name')} maxLength={255} style={input} placeholder="e.g. Acme Hardware"/></div>
        <div><Label htmlFor="dt-amt">Amount assessed</Label>
          <div style={{ display: 'flex', gap: 6 }}>
            <select aria-label="Currency" value={f.currency} onChange={set('currency')} style={{ ...input, width: 78 }}><option>ZWG</option><option>USD</option></select>
            <input id="dt-amt" type="number" min="0" step="0.01" inputMode="decimal" value={f.amount ?? ''} onChange={set('amount')} style={input} placeholder="0.00"/>
          </div>
        </div>
        <div><Label htmlFor="dt-decl">Declaration ref (C no.)</Label><input id="dt-decl" value={f.declaration_ref || ''} onChange={set('declaration_ref')} maxLength={60} style={input}/></div>
        <div><Label htmlFor="dt-ass">Assessment ref</Label><input id="dt-ass" value={f.assessment_ref || ''} onChange={set('assessment_ref')} maxLength={60} style={input}/></div>
        <div><Label htmlFor="dt-st">Station</Label><input id="dt-st" value={f.station || ''} onChange={set('station')} maxLength={100} style={input} placeholder="e.g. Beitbridge"/></div>
      </div>
      <div style={{ marginTop: 12 }}><Label htmlFor="dt-notes">Notes</Label><input id="dt-notes" value={f.notes || ''} onChange={set('notes')} maxLength={500} style={input}/></div>
      {initial?.id && (
        <div style={{ marginTop: 12, maxWidth: 260 }}>
          <Label htmlFor="dt-inf">Station told about the client's challenges on</Label>
          <input id="dt-inf" type="date" max={todayLocal()} value={f.station_informed_on || ''} onChange={set('station_informed_on')} style={input}/>
        </div>
      )}
      {err && <div role="alert" style={{ color: C.red, fontSize: 13, marginTop: 10 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        <button type="submit" disabled={busy} style={btn(C.brand)}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onCancel} style={btn('#fff', C.text, `1px solid ${C.line}`)}>Cancel</button>
      </div>
    </form>
  )
}

function whatsappText(it, company) {
  return [
    `Hello${it.client_name ? ` ${it.client_name}` : ''},`,
    `ZIMRA assessed duty${it.amount != null ? ` of ${money(it.amount, it.currency)}` : ''}${it.declaration_ref ? ` on ${it.declaration_ref}` : ''} on ${fmt(it.assessment_date)}.`,
    `Under ZIMRA Public Notice 72 of 2026 it must be paid by ${fmt(it.due_date)} (weekends included). Paying by ${fmt(it.target_date)} speeds up clearance.`,
    'Please send proof of payment once done. Thank you.',
    company ? `— ${company}` : '',
  ].filter(Boolean).join('\n')
}
function stationNote(it, company) {
  return [
    'Dear [Station] team,',
    '',
    `We are the clearing agent for ${it.client_name || '[importer]'}${it.declaration_ref ? `, declaration ${it.declaration_ref}` : ''}${it.assessment_ref ? ` (assessment ${it.assessment_ref})` : ''}, assessed on ${fmt(it.assessment_date)}${it.amount != null ? ` for ${money(it.amount, it.currency)}` : ''}.`,
    'Our client is facing the following challenge in paying within the 7 days set out in Public Notice 72 of 2026: [describe the challenge].',
    'Expected payment date: [date].',
    '',
    'Kind regards,',
    company || '[Your company]',
  ].join('\n')
}

function Row({ it, company, onPaid, onUnpaid, onEdit, onDelete }) {
  const s = STATE[it.state]
  const [paying, setPaying] = useState(false)
  const [ref, setRef] = useState('')
  const [note, setNote] = useState('')
  const open = it.state !== 'paid' && it.state !== 'paid_late'
  const copy = async text => { try { await navigator.clipboard.writeText(text); setNote('Copied — paste it into your email to the station (copy the regional office).') } catch { setNote('Could not copy — select and copy the text below.') } }
  return (
    <div style={{ ...card, borderLeft: `4px solid ${s.bar}` }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.text, wordBreak: 'break-word' }}>{it.client_name || 'Assessment'}</div>
          <div style={{ fontSize: 12.5, color: C.sub, marginTop: 2 }}>
            {[it.declaration_ref, it.assessment_ref, it.station].filter(Boolean).join(' · ') || 'No references yet'} · assessed {fmt(it.assessment_date)}
          </div>
        </div>
        <div style={{ textAlign: 'right', flex: '0 0 auto' }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{money(it.amount, it.currency)}</div>
          <span style={{ display: 'inline-block', marginTop: 4, fontSize: 11.5, fontWeight: 800, color: s.fg, background: s.bg, borderRadius: 999, padding: '3px 9px' }}>{s.label}</span>
        </div>
      </div>
      <DayStrip item={it}/>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: C.muted, marginTop: 3 }}>
        <span>Day 0</span><span style={{ color: C.green, fontWeight: 700 }}>Target {fmt(it.target_date)}</span><span style={{ color: C.red, fontWeight: 700 }}>Last day {fmt(it.due_date)}</span>
      </div>
      <div style={{ fontSize: 13, fontWeight: 650, color: s.fg, marginTop: 8 }}>{it.label}{it.paid_on ? ` · paid ${fmt(it.paid_on)}${it.payment_ref ? ` (${it.payment_ref})` : ''}` : ''}</div>
      {it.notes && <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4 }}>{it.notes}</div>}

      {paying ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <input aria-label="Payment reference" value={ref} onChange={e => setRef(e.target.value)} maxLength={80} placeholder="Receipt / payment ref (optional)" style={{ ...input, flex: '1 1 200px', width: 'auto' }}/>
          <button onClick={async () => { await onPaid(it, ref); setPaying(false) }} style={btn(C.green)}>Paid today</button>
          <button onClick={() => setPaying(false)} style={btn('#fff', C.text, `1px solid ${C.line}`)}>Cancel</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {open && <button onClick={() => setPaying(true)} style={btn(C.green)}>Mark paid</button>}
          {open && <a href={`https://wa.me/?text=${encodeURIComponent(whatsappText(it, company))}`} target="_blank" rel="noopener noreferrer" style={{ ...btn('#25D366'), textDecoration: 'none' }}>Remind client on WhatsApp</a>}
          {open && (it.state === 'overdue' || it.state === 'due_today' || it.day >= 5) && <button onClick={() => copy(stationNote(it, company))} style={btn('#fff', C.text, `1px solid ${C.line}`)}>Copy note to station</button>}
          {!open && <button onClick={() => onUnpaid(it)} style={btn('#fff', C.text, `1px solid ${C.line}`)}>Undo paid</button>}
          <button onClick={() => onEdit(it)} style={btn('#fff', C.text, `1px solid ${C.line}`)}>Edit</button>
          <button onClick={() => onDelete(it)} style={btn('#fff', C.red, `1px solid ${C.line}`)}>Delete</button>
        </div>
      )}
      {note && <div role="status" style={{ fontSize: 12.5, color: C.sub, marginTop: 8 }}>{note}</div>}
    </div>
  )
}

export default function DutyTracker() {
  const [data, setData] = useState(null)
  const [show, setShow] = useState('open')
  const [boes, setBoes] = useState([])
  const [form, setForm] = useState(null)       // null | {} | item
  const [error, setError] = useState('')
  const { user } = useAuth()
  const company = user?.company_name || ''

  const load = useCallback(async (which = show) => {
    try { setData(await api(`/api/duty-tracker?show=${which}`)); setError('') } catch (e) { setError(e.message) }
  }, [show])
  useEffect(() => { load(show) }, [show]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api('/api/duty-tracker/boes').then(d => setBoes(d.boes || [])).catch(() => {})
  }, [])

  const save = async v => {
    if (form && form.id) await api(`/api/duty-tracker/${form.id}`, 'PUT', v)
    else await api('/api/duty-tracker', 'POST', v)
    setForm(null); load(); api('/api/duty-tracker/boes').then(d => setBoes(d.boes || [])).catch(() => {})
  }
  const act = fn => async (...a) => { try { await fn(...a); load() } catch (e) { setError(e.message) } }
  const onPaid = act((it, ref) => api(`/api/duty-tracker/${it.id}/paid`, 'POST', { payment_ref: ref || null }))
  const onUnpaid = act(it => api(`/api/duty-tracker/${it.id}/unpaid`, 'POST', {}))
  const onDelete = act(async it => { if (window.confirm(`Delete the assessment for ${it.client_name || 'this client'}?`)) await api(`/api/duty-tracker/${it.id}`, 'DELETE') })
  const toggleEmail = act(on => api('/api/duty-tracker/prefs', 'PUT', { email_reminders: on }))

  const s = data?.summary
  const tiles = useMemo(() => s ? [
    ['Overdue', s.overdue, '#B91C1C'], ['Last day today', s.due_today, '#B91C1C'], ['Due soon', s.due_soon, '#B45309'], ['On track', s.on_track, '#0F766E'],
  ] : [], [s])

  return (
    <div style={{ padding: 'clamp(16px, 3vw, 24px)', boxSizing: 'border-box' }}>
    <div style={{ maxWidth: 980, margin: '0 auto' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ flex: '1 1 320px' }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: 0 }}>Duty tracker</h1>
          <div style={{ fontSize: 13.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
            ZIMRA Public Notice 72 of 2026: duty is due on the day of assessment or within <b>7 days</b>, weekends and holidays included.
            Paying within <b>3 days</b> is encouraged. After 7 days, the clearing agent's profile can be suspended automatically.
          </div>
        </div>
        <button onClick={() => setForm({})} style={btn(C.brand)}>+ Add assessment</button>
      </div>

      {error && <div role="alert" style={{ ...card, color: C.red, marginBottom: 14 }}>{error}</div>}
      {form && <AssessmentForm initial={form.id ? form : null} boes={boes} onSave={save} onCancel={() => setForm(null)}/>}

      {s && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 14 }}>
          {tiles.map(([label, n, color]) => (
            <div key={label} style={{ ...card, padding: '10px 14px' }}>
              <div style={{ fontSize: 12, color: C.sub, fontWeight: 650 }}>{label}</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: n ? color : C.muted }}>{n}</div>
            </div>
          ))}
          <div style={{ ...card, padding: '10px 14px' }}>
            <div style={{ fontSize: 12, color: C.sub, fontWeight: 650 }}>Still to pay</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: C.text, marginTop: 4 }}>
              {Object.keys(s.open_amounts).length ? Object.entries(s.open_amounts).map(([c, a]) => <div key={c}>{money(a, c)}</div>) : '—'}
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <div role="tablist" style={{ display: 'inline-flex', background: '#EEF0F3', borderRadius: 10, padding: 3 }}>
          {[['open', 'To pay'], ['paid', 'Paid'], ['all', 'All']].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={show === k} onClick={() => setShow(k)}
              style={{ border: 'none', borderRadius: 8, padding: '6px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', background: show === k ? '#fff' : 'transparent', color: show === k ? C.text : C.sub }}>{l}</button>
          ))}
        </div>
        <div style={{ flex: 1 }}/>
        {data && (
          <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontSize: 13, color: C.sub, cursor: 'pointer' }}>
            <input type="checkbox" checked={data.prefs.email_reminders} onChange={e => toggleEmail(e.target.checked)}/>
            Email reminders on day 3, 5, 6, 7 and 8 (owners + whoever added it)
          </label>
        )}
      </div>

      {!data && !error && <div style={{ ...card, color: C.sub }}>Loading…</div>}
      {data && data.items.length === 0 && (
        <div style={{ ...card, textAlign: 'center', padding: '28px 16px', color: C.sub }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.text }}>{show === 'paid' ? 'Nothing marked paid yet' : 'No unpaid assessments'}</div>
          <div style={{ fontSize: 13, marginTop: 4 }}>When ZIMRA assesses a declaration, add it here with the assessment date. Lunarae counts the 7 days for you.</div>
        </div>
      )}
      <div style={{ display: 'grid', gap: 10 }}>
        {data?.items.map(it => <Row key={it.id} it={it} company={company} onPaid={onPaid} onUnpaid={onUnpaid} onEdit={x => { setForm(x); window.scrollTo({ top: 0, behavior: 'smooth' }) }} onDelete={onDelete}/>)}
      </div>

      {data && (
        <div style={{ fontSize: 11.5, color: C.muted, marginTop: 16, lineHeight: 1.5 }}>
          Source: {data.rule.title} (issued {fmt(data.rule.issued)}); {data.rule.law}. Lunarae counts 7 calendar days from the assessment date
          in Zimbabwe time — check with ZIMRA if a case is unclear. Today: {fmt(data.today)}.
        </div>
      )}
    </div>
    </div>
  )
}
