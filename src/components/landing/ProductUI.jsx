import { useRef } from 'react'
import { motion, useReducedMotion, useInView, AnimatePresence } from 'framer-motion'
import { CountUp, EASE } from './motion.jsx'

/* ───────────────────────────────────────────────────────────────────────────
   Product interface illustrations for the landing page.
   All HS codes, duty rates and compliance flags below are real records from
   data/lunarae_knowledge_base.json. Values are an ILLUSTRATIVE invoice; duty
   and VAT follow server/customs/vatRule.js (15.5%). None of the sample lines
   carries excise or surtax, so their VAT base is CIF + duty.
   ─────────────────────────────────────────────────────────────────────────── */

export const SAMPLE_LINES = [
  { desc: 'Smartphones',           hs: '8517.13.00', duty: 25, cif: 8000, status: 'CBCA',           rule: 'CBCA above USD 1,000 · SI 35/2024' },
  { desc: 'Laptop computers',      hs: '8471.30.00', duty: 0,  cif: 6400, status: 'CBCA',           rule: 'CBCA above USD 1,000 · SI 35/2024' },
  { desc: 'Lithium-ion batteries', hs: '8507.60.00', duty: 0,  cif: 2400, status: 'CBCA + LICENCE', rule: 'Import licence · SI 122/2017 s.19' },
  { desc: 'Plastic buckets',       hs: '3924.10.10', duty: 40, cif: 1200, status: 'CLEAR',          rule: 'No CBCA or licence flags' },
]
const VAT = 15.5
export const TOTALS = SAMPLE_LINES.reduce((t, l) => {
  const d = l.cif * l.duty / 100
  const v = (l.cif + d) * VAT / 100
  return { cif: t.cif + l.cif, duty: t.duty + d, vat: t.vat + v }
}, { cif: 0, duty: 0, vat: 0 })
TOTALS.total = TOTALS.duty + TOTALS.vat

/* Running totals for lines 0..k — drives the live hero "duties accumulate" state. */
export function totalsUpTo(k) {
  return SAMPLE_LINES.slice(0, k + 1).reduce((t, l) => {
    const d = l.cif * l.duty / 100
    const v = (l.cif + d) * VAT / 100
    return { cif: t.cif + l.cif, duty: t.duty + d, vat: t.vat + v, total: t.total + d + v }
  }, { cif: 0, duty: 0, vat: 0, total: 0 })
}
/* Illustrative classifier confidence per sample line (example values). */
export const SAMPLE_CONFIDENCE = [92, 94, 88, 96]

export const STATUS_STYLE = {
  'CLEAR':          'lx-pill--green',
  'CBCA':           'lx-pill--amber',
  'LICENCE':        'lx-pill--orange',
  'CBCA + LICENCE': 'lx-pill--violet',
}

/* ── Icons ─────────────────────────────────────────────────────────────── */
const I = {
  file:  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>,
  check: <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>,
  flag:  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 22V4h12l-2 4 2 4H4"/></svg>,
  dl:    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m0 0 5-5m-5 5-5-5M4 21h16"/></svg>,
}
export const Icons = I

/* ── Animated progress ring ────────────────────────────────────────────── */
export function Ring({ value, size = 74, stroke = 7, color = '#6A45F5' }) {
  const reduce = useReducedMotion()
  const ref = useRef(null)
  const inView = useInView(ref, { once: true })
  const r = (size - stroke) / 2, c = 2 * Math.PI * r
  const target = c * (1 - value / 100)
  return (
    <div ref={ref} className="lx-ring-wrap" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} style={{ width: size, height: size }} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EEEAF8" strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: reduce ? target : c }}
          animate={{ strokeDashoffset: inView || reduce ? target : c }}
          transition={{ duration: 1.2, ease: EASE, delay: 0.2 }} />
      </svg>
      <div className="lx-ring-val"><CountUp value={value} suffix="%" delay={0.3} /></div>
    </div>
  )
}

/* ── Hero widgets (float over the landscape cards) ─────────────────────── */
/* `active` (0-3) is the line currently being processed in the live hero loop.
   Left undefined, the widgets render their static full-invoice state. */
export function InvoiceWidget({ active }) {
  return (
    <div className="lx-ui">
      <div className="lx-ui-head">
        <span className="lx-ui-title">Invoice extracted</span>
        <span className="lx-pill lx-pill--violet">4 line items</span>
      </div>
      {SAMPLE_LINES.map((l, i) => (
        <div key={l.hs} className="lx-row" style={{ gridTemplateColumns: '1fr auto', margin: '0 -6px', padding: '7px 6px', borderRadius: 8, background: i === active ? '#F2EEFF' : 'transparent', transition: 'background .45s ease' }}>
          <span style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: i === active ? 'var(--lx-violet-d)' : undefined, transition: 'color .45s ease' }}>{l.desc}</span>
          <span className="lx-tabnum" style={{ color: 'var(--lx-muted)' }}>${l.cif.toLocaleString('en-US')}</span>
        </div>
      ))}
    </div>
  )
}

export function ClassifyWidget({ active = 0 }) {
  const reduce = useReducedMotion()
  const l = SAMPLE_LINES[active]
  return (
    <div className="lx-ui" style={{ padding: 16 }}>
      <div className="lx-ui-head">
        <span className="lx-ui-title">HS classification</span>
        <span className="lx-pill lx-pill--green lx-pill--live">Classifying</span>
      </div>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <Ring value={SAMPLE_CONFIDENCE[active]} />
        <div style={{ minWidth: 0, flex: 1, position: 'relative', height: 52 }}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={active} style={{ position: 'absolute', inset: 0 }}
              initial={reduce ? false : { opacity: 0, y: 6, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, filter: 'blur(4px)' }}
              transition={{ duration: 0.35, ease: EASE }}>
              <div style={{ fontSize: 10.5, color: 'var(--lx-muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.desc}</div>
              <div className="lx-mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--lx-ink)', marginTop: 2 }}>{l.hs}</div>
              <div style={{ fontSize: 10.5, color: 'var(--lx-muted)', marginTop: 3 }}>Duty {l.duty ? `${l.duty}%` : 'free'} · Chapter {l.hs.slice(0, 2)}</div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
      <div className="lx-tiles" style={{ marginTop: 12 }}>
        {SAMPLE_LINES.map((s, i) => (
          <div key={s.hs} className={`lx-tile ${s.status === 'CLEAR' ? 'lx-tile--ok' : 'lx-tile--flag'}`} title={`${s.desc} — ${s.status}`}
            style={{ boxShadow: i === active ? 'inset 0 0 0 2px currentColor' : 'none', transform: i === active ? 'scale(1.06)' : 'none', transition: 'box-shadow .4s, transform .4s' }}><i /></div>
        ))}
      </div>
      <div style={{ fontSize: 10.5, color: 'var(--lx-muted)', marginTop: 8, textAlign: 'center' }}>
        <span className={`lx-pill ${STATUS_STYLE[l.status]}`} style={{ marginRight: 6 }}>{l.status}</span>
        line {active + 1} of {SAMPLE_LINES.length}
      </div>
    </div>
  )
}

export function DutyWidget({ active }) {
  const t = active === undefined ? TOTALS : totalsUpTo(active)
  return (
    <div className="lx-ui">
      <div className="lx-ui-head">
        <span className="lx-ui-title">Duties &amp; taxes</span>
        <span className="lx-pill lx-pill--grey">Example</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <div style={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.03em' }} className="lx-tabnum">
            <CountUp value={t.total} decimals={2} prefix="USD " />
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--lx-muted)' }}>
            on CIF USD {t.cif.toLocaleString('en-US')}{active !== undefined ? ` · lines 1–${active + 1} of ${SAMPLE_LINES.length}` : ''}
          </div>
        </div>
        <svg width="74" height="30" viewBox="0 0 74 30" aria-hidden="true">
          <defs><linearGradient id="lxspark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#B49CFF" stopOpacity=".55"/><stop offset="1" stopColor="#B49CFF" stopOpacity="0"/></linearGradient></defs>
          <path d="M0 26 C10 22 14 12 24 15 S38 4 48 9 S62 2 74 3 L74 30 L0 30Z" fill="url(#lxspark)" />
          <path d="M0 26 C10 22 14 12 24 15 S38 4 48 9 S62 2 74 3" fill="none" stroke="#8C6CFF" strokeWidth="2" />
        </svg>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 10 }}>
        <div className="lx-kv"><small>Import duty</small><strong><CountUp value={t.duty} decimals={2} prefix="$" duration={1.2} /></strong></div>
        <div className="lx-kv"><small>VAT 15.5%</small><strong><CountUp value={t.vat} decimals={2} prefix="$" duration={1.2} /></strong></div>
      </div>
    </div>
  )
}

/* ── Bento demos — each animates once when it scrolls into view ────────── */
const seq = (i, base = 0.25, gap = 0.14) => ({ duration: 0.7, ease: EASE, delay: base + i * gap })
function In({ i = 0, base, gap, x = 0, y = 10, children, className, style }) {
  const reduce = useReducedMotion()
  if (reduce) return <div className={className} style={style}>{children}</div>
  return (
    <motion.div className={className} style={style} initial={{ opacity: 0, x, y }} whileInView={{ opacity: 1, x: 0, y: 0 }}
      viewport={{ once: true, amount: 0.5 }} transition={seq(i, base, gap)}>{children}</motion.div>
  )
}
function Bar({ pct, color = 'var(--lx-violet)', delay = 0.4 }) {
  const reduce = useReducedMotion()
  return (
    <div style={{ height: 6, borderRadius: 6, background: '#ECE9F4', overflow: 'hidden' }}>
      <motion.div style={{ height: '100%', borderRadius: 6, background: color, transformOrigin: 'left', width: `${pct}%` }}
        initial={{ scaleX: reduce ? 1 : 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }}
        transition={{ duration: 1.2, ease: EASE, delay }} />
    </div>
  )
}

export function UploadDemo() {
  return (
    <div style={{ width: '100%', maxWidth: 360 }}>
      <In i={0} className="lx-ui" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 12 }}>
        <span style={{ width: 32, height: 32, borderRadius: 9, background: '#EFEAFF', color: 'var(--lx-violet)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{I.file}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 12 }}>supplier-invoice.pdf</div>
          <div style={{ marginTop: 6 }}><Bar pct={100} delay={0.35} /></div>
        </div>
        <span className="lx-pill lx-pill--green">Parsed</span>
      </In>
      <div className="lx-ui" style={{ marginTop: 8, padding: '6px 14px' }}>
        {SAMPLE_LINES.map((l, i) => (
          <In key={l.hs} i={i} base={0.9} y={6} className="lx-row" style={{ gridTemplateColumns: '1fr 44px 70px' }}>
            <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.desc}</span>
            <span style={{ color: 'var(--lx-muted)' }}>×{[20, 8, 40, 300][i]}</span>
            <span className="lx-tabnum" style={{ textAlign: 'right' }}>${l.cif.toLocaleString('en-US')}</span>
          </In>
        ))}
      </div>
    </div>
  )
}

export function ClassifyDemo() {
  const cands = [
    { hs: '8517.13.00', d: 'Smartphones', p: 92 },
    { hs: '8517.14.10', d: 'Cellular telephone handsets', p: 6 },
    { hs: '8517.18.00', d: 'Other telephone apparatus', p: 2 },
  ]
  return (
    <div className="lx-ui" style={{ width: '100%', maxWidth: 360, padding: 14 }}>
      <In i={0} className="lx-kv" style={{ background: '#F7F6FA', border: '1px solid var(--lx-line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 12, fontWeight: 600 }}>“Smartphones, 128 GB, dual SIM”</span>
        <span className="lx-pill lx-pill--violet">AI</span>
      </In>
      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {cands.map((c, i) => (
          <In key={c.hs} i={i} base={0.45}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 5 }}>
              <span><b className="lx-mono" style={{ fontSize: 11.5 }}>{c.hs}</b> <span style={{ color: 'var(--lx-muted)' }}>{c.d}</span></span>
              <b className="lx-tabnum">{c.p}%</b>
            </div>
            <Bar pct={c.p} color={i === 0 ? 'linear-gradient(90deg,#6A45F5,#2F5BFF)' : '#CFC7EA'} delay={0.6 + i * 0.12} />
          </In>
        ))}
      </div>
      <In i={4} base={0.5} style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 7, fontSize: 11, color: 'var(--lx-muted)' }}>
        <span className="lx-pill lx-pill--green">{I.check} Approved by reviewer</span>
      </In>
    </div>
  )
}

export function ComplianceDemo() {
  return (
    <div className="lx-ui" style={{ width: '100%', maxWidth: 380, padding: '8px 14px' }}>
      {SAMPLE_LINES.map((l, i) => (
        <In key={l.hs} i={i} x={-12} y={0} className="lx-row" style={{ gridTemplateColumns: '1fr auto' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 650, fontSize: 12 }}>{l.desc}</div>
            <div style={{ fontSize: 10.5, color: 'var(--lx-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.rule}</div>
          </div>
          <span className={`lx-pill ${STATUS_STYLE[l.status]}`}>{l.status}</span>
        </In>
      ))}
    </div>
  )
}

export function CalcDemo() {
  const rows = [
    ['CIF value', TOTALS.cif],
    ['Import duty', TOTALS.duty],
    ['VAT 15.5%', TOTALS.vat],
  ]
  return (
    <div className="lx-ui" style={{ width: '100%', maxWidth: 340, padding: 16 }}>
      {rows.map(([k, v], i) => (
        <In key={k} i={i} className="lx-row" style={{ gridTemplateColumns: '1fr auto' }}>
          <span style={{ color: 'var(--lx-muted)', fontWeight: 600 }}>{k}</span>
          <b className="lx-tabnum"><CountUp value={v} decimals={2} prefix="$" delay={0.3 + i * 0.12} /></b>
        </In>
      ))}
      <In i={3} style={{ marginTop: 8, padding: '12px 12px', borderRadius: 12, background: 'linear-gradient(135deg,#1D1745,#3A2A9A)', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={{ fontSize: 11.5, opacity: 0.8 }}>Total duties &amp; taxes</span>
        <b style={{ fontSize: 18, letterSpacing: '-0.02em' }} className="lx-tabnum"><CountUp value={TOTALS.total} decimals={2} prefix="$" delay={0.7} /></b>
      </In>
      <div style={{ fontSize: 10.5, color: 'var(--lx-muted)', marginTop: 8 }}>Example invoice · calculated by the Lunarae customs engine</div>
    </div>
  )
}

export function BoeDemo() {
  const fields = [
    ['Office of entry', 'Beitbridge · ZWBB'],
    ['Declaration', 'IM 4 — Home use'],
    ['Mode of transport', 'Road'],
    ['Exchange rate', 'RBZ rate of the day'],
    ['Items', '4'],
    ['Status', null],
  ]
  return (
    <div className="lx-ui" style={{ width: '100%', maxWidth: 380, padding: 14 }}>
      <div className="lx-ui-head"><span className="lx-ui-title">Bill of Entry · draft</span><span className="lx-pill lx-pill--grey">SAD</span></div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {fields.map(([k, v], i) => (
          <In key={k} i={i} base={0.3} gap={0.1} className="lx-kv" style={{ padding: '7px 9px' }}>
            <small>{k}</small>
            {v ? <strong style={{ fontSize: 12, fontWeight: 700 }}>{v}</strong>
               : <span className="lx-pill lx-pill--amber" style={{ marginTop: 3 }}>Ready for review</span>}
          </In>
        ))}
      </div>
    </div>
  )
}

export function XmlDemo() {
  const L = [
    ['p', '<?xml version="1.0" encoding="UTF-8"?>'],
    ['t', '<ASYCUDA>'],
    ['t', '  <Identification>'],
    ['a', '    <Customs_clearance_office_code>', 'ZWBB', '</…>'],
    ['a', '    <Type_of_declaration>', 'IM', '</…>'],
    ['t', '  </Identification>'],
    ['t', '  <Item>'],
    ['a', '    <Commodity_code>', '85171300', '</…>'],
    ['t', '  </Item>'],
    ['t', '</ASYCUDA>'],
  ]
  return (
    <div style={{ width: '100%', maxWidth: 380, borderRadius: 16, background: '#17142E', boxShadow: '0 18px 40px -18px rgba(21,18,43,.6)', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 12px', borderBottom: '1px solid rgba(255,255,255,.08)' }}>
        <span style={{ fontSize: 11, color: 'rgba(255,255,255,.65)', fontWeight: 600 }} className="lx-mono">worksheet-export.xml</span>
        <span className="lx-pill" style={{ background: 'rgba(255,255,255,.1)', color: '#fff' }}>{I.dl} XML</span>
      </div>
      <div className="lx-mono" style={{ padding: '10px 12px 12px', fontSize: 10.5, lineHeight: 1.7, overflow: 'hidden' }}>
        {L.map((l, i) => (
          <In key={i} i={i} base={0.2} gap={0.07} x={-8} y={0} style={{ whiteSpace: 'pre', color: l[0] === 'p' ? '#8E89B5' : '#C9BCFF' }}>
            {l[0] === 'a' ? <>{l[1]}<span style={{ color: '#9EF0C8' }}>{l[2]}</span>{l[3]}</> : l[1]}
          </In>
        ))}
      </div>
    </div>
  )
}
