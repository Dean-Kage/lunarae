import '@fontsource-variable/plus-jakarta-sans/wght.css'
import '@fontsource-variable/plus-jakarta-sans/wght-italic.css'
import '../components/landing/landing.css'

import { useEffect, useRef, useState, useCallback } from 'react'
import {
  motion, AnimatePresence, MotionConfig, useReducedMotion,
  useScroll, useTransform, useSpring, useMotionValue, useInView,
} from 'framer-motion'
import { API } from '../config/api.js'
import Savanna from '../components/landing/Savanna.jsx'
import {
  BlurText, Reveal, Stagger, StaggerItem, MaskReveal, CountUp, EASE, useFinePointer, useAutoCycle,
} from '../components/landing/motion.jsx'
import {
  InvoiceWidget, ClassifyWidget, DutyWidget,
  UploadDemo, ClassifyDemo, ComplianceDemo, CalcDemo, BoeDemo, XmlDemo,
  STATUS_STYLE, Icons,
} from '../components/landing/ProductUI.jsx'

/* ───────────────────────────────────────────────────────────────────────────
   Lunarae AI — public landing page.
   Admin-managed content (SuperAdmin → Public Site, GET /api/site-content) still
   drives hero copy, section visibility, stats, testimonials, pricing, contact
   and the announcement bar. Built-in fallbacks contain only verified claims.
   ─────────────────────────────────────────────────────────────────────────── */

const SITE = 'ai.lumora.co.zw'
const FALLBACK_CONTACT = { whatsapp: '+263 78 523 6363', email: '', website: SITE }

/* ── Small icons ─────────────────────────────────────────────────────────── */
const Arrow = ({ s = 15 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
)
const Check = ({ s = 14 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
)
const Ico = {
  users:  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
  log:    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 8v4l3 3"/><circle cx="12" cy="12" r="9"/></svg>,
  calc:   <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h8"/></svg>,
  fx:     <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/></svg>,
  chat:   <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5z"/></svg>,
  truck:  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M1 3h15v13H1zM16 8h4l3 3v5h-7z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
  plug:   <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4"/></svg>,
  shield: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
  doc:    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>,
  grid:   <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>,
  menu:   <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 8h16M4 16h16"/></svg>,
  close:  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>,
}
const srOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function useMedia(query) {
  const [m, setM] = useState(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false))
  useEffect(() => {
    if (!window.matchMedia) return
    const mq = window.matchMedia(query)
    const f = () => setM(mq.matches)
    f(); mq.addEventListener?.('change', f)
    return () => mq.removeEventListener?.('change', f)
  }, [query])
  return m
}
function useJump() {
  const reduce = useReducedMotion()
  return useCallback(id => {
    const el = document.getElementById(id)
    if (!el) return
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true })
  }, [reduce])
}

/* ════════════════════════════════════════════════════════════════════════
   Navigation — transparent at the top, condenses into a floating glass pill
   ═══════════════════════════════════════════════════════════════════════ */
function LandingNav({ links, onNavigate, jump, announcement }) {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  const reduce = useReducedMotion()
  const closeRef = useRef(null)

  useEffect(() => {
    const f = () => setScrolled(window.scrollY > 24)
    f(); window.addEventListener('scroll', f, { passive: true })
    return () => window.removeEventListener('scroll', f)
  }, [])
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = e => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    closeRef.current?.focus()
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [open])

  const go = id => { const wasOpen = open; setOpen(false); setTimeout(() => jump(id), wasOpen ? 220 : 0) }

  return (
    <>
      <div className="lx-nav-wrap">
        {announcement && !scrolled && (
          <div className="lx-announce" style={{ borderRadius: 999, maxWidth: 980, margin: '0 auto 8px', pointerEvents: 'auto' }}>
            {announcement.text}
            {announcement.link_url && <a href={announcement.link_url} target="_blank" rel="noopener noreferrer">{announcement.link_label || 'Learn more'} →</a>}
          </div>
        )}
        <nav className={`lx-nav${scrolled ? ' is-scrolled' : ''}`} aria-label="Primary">
          <button className="lx-brand" onClick={() => window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })} aria-label="Lunarae AI — back to top">
            <img src="/media/landing/lunarae-mark-64.png" alt="" width="30" height="30" />
            <span>Lunarae<sup>AI</sup></span>
          </button>
          <div className="lx-nav-links">
            {links.map(l => <button key={l.id} className="lx-nav-link" onClick={() => go(l.id)}>{l.label}</button>)}
          </div>
          <div className="lx-nav-actions">
            <button className="lx-nav-link lx-hide-sm" onClick={() => onNavigate('login')}>Sign in</button>
            <button className="lx-btn lx-btn--primary lx-btn--sm lx-hide-sm" onClick={() => onNavigate('register')}>Start free</button>
            <button className="lx-menu-btn" aria-label="Open menu" aria-expanded={open} aria-controls="lx-mobile-menu" onClick={() => setOpen(true)}>{Ico.menu}</button>
          </div>
        </nav>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            id="lx-mobile-menu" className="lx-mobile-sheet" role="dialog" aria-modal="true" aria-label="Menu"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.98 }}
            transition={{ duration: 0.38, ease: EASE }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span className="lx-brand"><img src="/media/landing/lunarae-mark-64.png" alt="" width="30" height="30" /><span>Lunarae<sup>AI</sup></span></span>
              <button ref={closeRef} className="lx-menu-btn" style={{ display: 'inline-flex' }} aria-label="Close menu" onClick={() => setOpen(false)}>{Ico.close}</button>
            </div>
            <div style={{ flex: 1 }}>
              {links.map((l, i) => (
                <motion.button key={l.id} className="lx-mobile-link" onClick={() => go(l.id)}
                  initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, ease: EASE, delay: 0.06 + i * 0.05 }}>
                  {l.label}
                </motion.button>
              ))}
            </div>
            <div style={{ display: 'grid', gap: 10, marginTop: 24 }}>
              <button className="lx-btn lx-btn--primary lx-btn--block" onClick={() => onNavigate('register')}>Start free <Arrow /></button>
              <button className="lx-btn lx-btn--ghost lx-btn--block" onClick={() => onNavigate('login')}>Sign in</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Hero — ambient gradient, blur-reveal headline, floating product scenes
   ═══════════════════════════════════════════════════════════════════════ */
function HeroScene({ variant, view, side, children, mx, my, depth, delay, label }) {
  const reduce = useReducedMotion()
  const rotY = useTransform(mx, v => v * (side ? 7 : 4))
  const rotX = useTransform(my, v => v * (side ? -6 : -3))
  const x    = useTransform(mx, v => v * depth)
  const uiX  = useTransform(mx, v => v * depth * 1.8)
  const uiY  = useTransform(my, v => v * Math.abs(depth) * 1.4)
  return (
    <motion.div
      className={`lx-scene ${side ? 'lx-scene--side' : 'lx-scene--center'}`}
      style={reduce ? undefined : { rotateX: rotX, rotateY: rotY, x }}
      initial={reduce ? false : { opacity: 0, y: 70, scale: 0.93, filter: 'blur(12px)' }}
      animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
      transition={{ duration: 1.3, ease: EASE, delay }}
      role="img" aria-label={label}
    >
      <Savanna variant={variant} view={view} />
      <motion.div className="lx-scene-ui" style={reduce ? undefined : { x: uiX, y: uiY }}>
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 24, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 1, ease: EASE, delay: delay + 0.45 }}
        >
          <div className={side ? 'lx-float-2' : 'lx-float'}>{children}</div>
        </motion.div>
      </motion.div>
    </motion.div>
  )
}

function Hero({ c, onNavigate, jump }) {
  const reduce = useReducedMotion()
  const fine = useFinePointer()
  const ref = useRef(null)
  const stageRef = useRef(null)
  // Live hero: one shared tick walks the example invoice line by line while the
  // panels are on screen (paused off-screen; disabled for reduced motion).
  const [live] = useAutoCycle(4, 3400, stageRef, false)
  const mxRaw = useMotionValue(0), myRaw = useMotionValue(0)
  const mx = useSpring(mxRaw, { stiffness: 55, damping: 18, mass: 0.6 })
  const my = useSpring(myRaw, { stiffness: 55, damping: 18, mass: 0.6 })
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] })
  const yCenter = useTransform(scrollYProgress, [0, 1], [0, -70])
  const ySides  = useTransform(scrollYProgress, [0, 1], [0, -20])
  const copyOpacity = useTransform(scrollYProgress, [0, 0.55], [1, 0.25])

  const onMove = e => {
    if (!fine || reduce) return
    const r = e.currentTarget.getBoundingClientRect()
    mxRaw.set((e.clientX - r.left) / r.width - 0.5)
    myRaw.set((e.clientY - r.top) / r.height - 0.5)
  }
  const onLeave = () => { mxRaw.set(0); myRaw.set(0) }

  const eyebrow   = c?.eyebrow || 'Zimbabwe customs intelligence'
  const lines     = (Array.isArray(c?.title_lines) && c.title_lines.length) ? c.title_lines : ['Customs clearing.']
  const highlight = c?.title_highlight || 'Made intelligent.'
  const subtitle  = c?.subtitle || 'Lunarae AI brings Zimbabwean customs intelligence, tariff classification and Bill of Entry preparation into one intelligent platform.'
  const badges    = (Array.isArray(c?.badges) && c.badges.length) ? c.badges : ['5 free Bills of Entry a month', 'No credit card required', 'ASYCUDA World XML export']
  const stats     = (Array.isArray(c?.stats) && c.stats.length) ? c.stats : [
    { value: 6731, suffix: '', label: 'Tariff lines' },
    { value: 97,   suffix: '', label: 'Tariff chapters' },
    { value: 1411, suffix: '', label: 'CBCA-flagged lines' },
    { value: 637,  suffix: '', label: 'Licence-controlled lines' },
  ]

  return (
    <header ref={ref} className="lx-hero" onPointerMove={onMove} onPointerLeave={onLeave}>
      <div className="lx-aurora" aria-hidden="true">
        <div className="lx-blob lx-blob--1" /><div className="lx-blob lx-blob--2" />
        <div className="lx-blob lx-blob--3" /><div className="lx-blob lx-blob--4" />
        <div className="lx-grain" />
      </div>

      <div className="lx-container">
        <motion.div className="lx-hero-copy" style={reduce ? undefined : { opacity: copyOpacity }}>
          <motion.span className="lx-eyebrow"
            initial={reduce ? false : { opacity: 0, y: 12, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ duration: 0.8, ease: EASE, delay: 0.05 }}>
            <span className="lx-eyebrow-dot" />{eyebrow}
          </motion.span>

          <BlurText as="h1" trigger="mount" delay={0.18} stagger={0.08} className="lx-display" id="lx-hero-title"
            lines={[...lines.map(t => ({ text: t })), { text: highlight, className: 'lx-italic lx-accent' }]}
          />

          <motion.p className="lx-lead"
            initial={reduce ? false : { opacity: 0, y: 16, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ duration: 0.9, ease: EASE, delay: 0.62 }}>
            {subtitle}
          </motion.p>

          <motion.div className="lx-hero-ctas"
            initial={reduce ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.78 }}>
            <button className="lx-btn lx-btn--primary" onClick={() => onNavigate('register')}>Start free <Arrow /></button>
            <button className="lx-btn lx-btn--ghost" onClick={() => jump('platform')}>Explore the platform</button>
          </motion.div>

          <motion.div className="lx-hero-note"
            initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1, delay: 1 }}>
            {badges.map(b => <span key={b}><span style={{ color: 'var(--lx-green)' }}><Check s={12} /></span>{b}</span>)}
          </motion.div>
        </motion.div>

        <div className="lx-hero-stage" ref={stageRef}>
          <div className="lx-hero-row">
            <motion.div style={reduce ? undefined : { y: ySides }}>
              <HeroScene variant="dawn" view="0 140 820 460" side mx={mx} my={my} depth={-10} delay={0.55}
                label="Illustration: invoice line items extracted by Lunarae AI">
                <InvoiceWidget active={live} />
              </HeroScene>
            </motion.div>
            <motion.div style={reduce ? undefined : { y: yCenter }}>
              <HeroScene variant="day" view="360 70 1000 530" mx={mx} my={my} depth={6} delay={0.42}
                label="Illustration: AI HS classification of a smartphone line as 8517.13.00">
                <ClassifyWidget active={live} />
              </HeroScene>
            </motion.div>
            <motion.div style={reduce ? undefined : { y: ySides }}>
              <HeroScene variant="dusk" view="780 140 820 460" side mx={mx} my={my} depth={12} delay={0.68}
                label="Illustration: duty and VAT estimate for the example invoice">
                <DutyWidget active={live} />
              </HeroScene>
            </motion.div>
          </div>
        </div>

        <Stagger className="lx-hero-stats" gap={0.08} delay={0.2}>
          {stats.slice(0, 4).map(s => (
            <StaggerItem key={s.label} className="lx-hero-stat">
              <b><CountUp value={Number(s.value)} decimals={String(s.value).includes('.') ? 1 : 0} suffix={s.suffix || ''} /></b>
              <span>{s.label}</span>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </header>
  )
}

/* ── Trust marquee — the sources the knowledge base is built on ────────── */
function SourcesMarquee() {
  const items = ['Zimbabwe Customs Tariff — 6,731 lines', 'SI 35/2024 · CBCA', 'SI 122/2017 · Import licences', 'SI 59/2026 · Import & export licensing', 'SI 54/2024 · Second-hand vehicles', 'SI 50A/2025 · Surtax', 'RBZ exchange rates', 'ASYCUDA World XML']
  const group = hidden => (
    <div className="lx-marquee-group" aria-hidden={hidden || undefined}>
      {items.map(t => <span key={t} className="lx-marquee-item"><i />{t}</span>)}
    </div>
  )
  return (
    <section aria-label="Sources referenced by the Lunarae knowledge base" style={{ padding: '6px 0 10px' }}>
      <div className="lx-container">
        <Reveal y={10} blur={4}>
          <div style={{ textAlign: 'center', fontSize: 12.5, fontWeight: 650, color: 'var(--lx-muted)', marginBottom: 14, letterSpacing: '.02em' }}>Grounded in Zimbabwe’s tariff and statutory instruments</div>
          <div className="lx-marquee"><div className="lx-marquee-track">{group(false)}{group(true)}</div></div>
        </Reveal>
      </div>
    </section>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Platform — six capabilities, each with a live interface demonstration
   ═══════════════════════════════════════════════════════════════════════ */
function Platform() {
  const cards = [
    { span: 'lx-span-7', k: 'A · Invoice intelligence', t: 'Upload an invoice. Get its line items.', d: 'PDF, Word, CSV, XML or plain text. Descriptions, quantities and values are extracted into an editable grid.', Demo: UploadDemo },
    { span: 'lx-span-5', k: 'B · AI HS classification', t: 'Tariff codes, suggested with confidence.', d: 'Candidate Harmonized System codes from the Zimbabwe Tariff Book. Low-confidence lines go to a reviewer.', Demo: ClassifyDemo },
    { span: 'lx-span-5', k: 'C · Customs compliance', t: 'CBCA and licences, flagged per line.', d: 'Each line is checked for CBCA conditions and import-licence requirements, with the governing SI.', Demo: ComplianceDemo },
    { span: 'lx-span-7', k: 'D · Customs calculations', t: 'Duties and VAT from verified rules.', d: 'Import duty from the tariff line, excise where it applies and VAT at 15.5%, calculated by the Lunarae customs engine at the RBZ rate.', Demo: CalcDemo },
    { span: 'lx-span-7', k: 'E · Bill of Entry preparation', t: 'Every field visible before you submit.', d: 'Prepare and review the customs entry — office, declaration type, transport mode, items and totals.', Demo: BoeDemo },
    { span: 'lx-span-5', k: 'F · ASYCUDA XML export', t: 'Export in the platform’s ASYCUDA format.', d: 'Generate the supported ASYCUDA World XML from reviewed or approved worksheets.', Demo: XmlDemo },
  ]
  return (
    <section id="platform" className="lx-section" aria-labelledby="lx-platform-title">
      <div className="lx-container">
        <div className="lx-head">
          <div>
            <Reveal><span className="lx-eyebrow"><span className="lx-eyebrow-dot" />The platform</span></Reveal>
            <BlurText id="lx-platform-title" className="lx-h2" lines={['From invoice to entry,', { text: 'in one considered flow.', className: 'lx-italic' }]} />
          </div>
          <Reveal delay={0.15}><p className="lx-lead">Six capabilities that already work together inside Lunarae AI — and every result stays reviewable by your team before anything leaves the platform.</p></Reveal>
        </div>
        <Stagger className="lx-bento" gap={0.09}>
          {cards.map(({ span, k, t, d, Demo }) => (
            <StaggerItem key={k} as="article" className={`lx-card ${span}`}>
              <div className="lx-card-stage">
                <Demo />
              </div>
              <div className="lx-card-body">
                <div className="lx-card-kicker">{k}</div>
                <h3 className="lx-card-title">{t}</h3>
                <p className="lx-body">{d}</p>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
        <Reveal><p className="lx-fineprint" style={{ textAlign: 'left', marginTop: 14 }}>Interface illustrations use real HS codes, duty rates and compliance flags from the Lunarae knowledge base with example invoice values.</p></Reveal>
      </div>
    </section>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Zimbabwe customs intelligence — prism panel with the tariff chapter map
   ═══════════════════════════════════════════════════════════════════════ */
const CHAPTERS = Array.from({ length: 98 }, (_, i) => String(i + 1).padStart(2, '0')).filter(c => c !== '77')
const CBCA_CH = new Set(['09','15','17','18','19','20','22','25','27','31','33','34','38','39','40','45','48','56','57','61','62','63','64','65','68','69','70','72','73','74','75','76','79','80','82','83','84','85','87','90','94','95','96'])
const LIC_CH  = new Set(['01','02','04','07','11','17','19','25','27','28','30','31','39','40','44','48','49','60','61','62','63','64','69','72','73','76','83','84','85','86','94'])
const DEFAULT_STATS = {
  heading: 'Every chapter of the Tariff Book.',
  items: [
    { value: 6731, suffix: '', label: 'Tariff lines',                    desc: 'Across all 97 chapters of the Zimbabwe Customs Tariff' },
    { value: 1411, suffix: '', label: 'Lines with CBCA conditions',      desc: 'Always, or above USD 1,000 — SI 35/2024' },
    { value: 637,  suffix: '', label: 'Lines needing an import licence', desc: 'With the issuing authority, e.g. MCAZ' },
    { value: 595,  suffix: '', label: 'Lines carrying excise',           desc: 'Excise flagged per tariff line' },
  ],
}

function Intelligence({ c, onNavigate }) {
  const reduce = useReducedMotion()
  const [mode, setMode] = useState('cbca')
  const set = mode === 'cbca' ? CBCA_CH : LIC_CH
  const heading = c?.heading || DEFAULT_STATS.heading
  const items = (Array.isArray(c?.items) && c.items.length) ? c.items : DEFAULT_STATS.items
  const ofAt = heading.indexOf(' of ')
  const headLines = ofAt > 0 ? [heading.slice(0, ofAt), { text: heading.slice(ofAt + 1), className: 'lx-italic' }] : [heading]
  return (
    <section id="intelligence" className="lx-section lx-section--tight" aria-labelledby="lx-intel-title">
      <div className="lx-container">
        <MaskReveal className="lx-prism" radius={40}>
          <div className="lx-prism-inner">
            <Reveal className="lx-split-card" y={40} blur={10} scale={0.98}>
              <div className="lx-split-copy">
                <span className="lx-eyebrow" style={{ background: 'var(--lx-mist)' }}><span className="lx-eyebrow-dot" />Zimbabwe customs intelligence</span>
                <BlurText id="lx-intel-title" className="lx-h2" lines={headLines} />
                <p className="lx-body" style={{ marginTop: 18, maxWidth: 400 }}>
                  The Lunarae knowledge base holds the Zimbabwe Customs Tariff line by line — duty, VAT, excise, CBCA and licensing attributes, each referenced to the statutory instrument it comes from.
                </p>
                <button className="lx-btn lx-btn--primary" style={{ marginTop: 26 }} onClick={() => onNavigate('register')}>Explore the intelligence <Arrow /></button>
              </div>
              <div className="lx-split-panel">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 750, fontSize: 16, letterSpacing: '-0.01em' }}>Tariff chapter coverage</div>
                    <div style={{ fontSize: 12.5, color: 'var(--lx-muted)', marginTop: 2 }}>Chapters 01–98 · highlighted where lines carry the selected requirement</div>
                  </div>
                  <div role="group" aria-label="Highlight requirement" style={{ display: 'inline-flex', background: '#fff', borderRadius: 999, padding: 3, border: '1px solid var(--lx-line)' }}>
                    {[['cbca', 'CBCA'], ['lic', 'Import licence']].map(([k, l]) => (
                      <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}
                        style={{ border: 0, borderRadius: 999, padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', background: mode === k ? 'var(--lx-ink)' : 'transparent', color: mode === k ? '#fff' : 'var(--lx-muted)', transition: 'all .25s' }}>{l}</button>
                    ))}
                  </div>
                </div>
                <motion.div className="lx-chapters" style={{ marginTop: 18 }} aria-hidden="true"
                  initial={reduce ? false : 'hidden'} whileInView="show" viewport={{ once: true, amount: 0.3 }}
                  variants={{ hidden: {}, show: { transition: { staggerChildren: 0.006 } } }}>
                  {CHAPTERS.map(ch => (
                    <motion.div key={ch} className={`lx-ch${set.has(ch) ? (mode === 'cbca' ? ' is-hot' : ' is-mint') : ''}`}
                      variants={{ hidden: { opacity: 0, scale: 0.6 }, show: { opacity: 1, scale: 1, transition: { duration: 0.4, ease: EASE } } }}
                      title={`Chapter ${ch}`}>{ch}</motion.div>
                  ))}
                  <motion.div className="lx-ch is-total" variants={{ hidden: { opacity: 0, scale: 0.8 }, show: { opacity: 1, scale: 1, transition: { duration: 0.6, ease: EASE } } }}>
                    <b><CountUp value={97} duration={1.4} /></b>chapters
                  </motion.div>
                </motion.div>
                <div style={{ display: 'flex', gap: 16, marginTop: 14, fontSize: 12, color: 'var(--lx-muted)', flexWrap: 'wrap' }} aria-live="polite">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: mode === 'cbca' ? '#E3DBFF' : '#D3F2E2' }} />{set.size} of 97 chapters have {mode === 'cbca' ? 'CBCA-flagged' : 'licence-controlled'} lines</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: '#fff', border: '1px solid var(--lx-line)' }} />Other chapters</span>
                </div>
              </div>
            </Reveal>

            <Stagger className="lx-stats" gap={0.1}>
              {items.slice(0, 4).map(s => (
                <StaggerItem key={s.label} className="lx-stat">
                  <b><CountUp value={Number(s.value)} decimals={String(s.value).includes('.') ? 1 : 0} suffix={s.suffix || ''} /></b>
                  <span>{s.label}</span>
                  {s.desc && <small>{s.desc}</small>}
                </StaggerItem>
              ))}
            </Stagger>
            <p className="lx-fineprint">Lunarae AI is independent and is not affiliated with or endorsed by ZIMRA. Always confirm rates and requirements against current official publications.</p>
          </div>
        </MaskReveal>
      </div>
    </section>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Compliance — feature list + interactive status card
   ═══════════════════════════════════════════════════════════════════════ */
const STATUS_EXAMPLES = [
  { id: 'CLEAR',          desc: 'Plastic buckets',           hs: '3924.10.10', duty: '40%',  line: 'No CBCA or import-licence requirement on this line.',  auth: 'Proceed to assessment',          variant: 'dawn' },
  { id: 'CBCA',           desc: 'Smartphones',               hs: '8517.13.00', duty: '25%',  line: 'CBCA applies above USD 1,000 (SI 35/2024).',           auth: 'ZIMRA / SAZ (CBCA)',             variant: 'day' },
  { id: 'LICENCE',        desc: 'Chronic-illness medicines', hs: '3004.90.10', duty: 'Free', line: 'Import licence required (SI 122/2017 s.16).',          auth: 'MCAZ',                           variant: 'dusk' },
  { id: 'CBCA + LICENCE', desc: 'Lithium-ion batteries',     hs: '8507.60.00', duty: 'Free', line: 'Licence (SI 122/2017 s.19) and CBCA above USD 1,000.', auth: 'Ministry of Industry & Commerce', variant: 'day' },
]

function Compliance() {
  const ref = useRef(null)
  const [hover, setHover] = useState(false)
  const [active, setActive] = useAutoCycle(STATUS_EXAMPLES.length, 3600, ref, hover)
  const reduce = useReducedMotion()
  const ex = STATUS_EXAMPLES[active]
  const feats = [
    { ico: Ico.shield, bg: '#EFEAFF', fg: 'var(--lx-violet)', t: 'CBCA conditions, per line', d: 'Lines that always need CBCA, and lines that need it above USD 1,000, are flagged with their SI 35/2024 reference.' },
    { ico: Ico.doc,    bg: '#E3F6EC', fg: '#157A51',          t: 'Import-licence requirements', d: 'The licensing authority is shown per HS code — for example MCAZ for medicines, or the Ministry of Industry & Commerce for lithium batteries.' },
    { ico: Ico.grid,   bg: '#FDF1D8', fg: '#8E5B10',          t: 'Four clear statuses', d: 'Every line resolves to CLEAR, CBCA, LICENCE or CBCA + LICENCE, so nothing is missed at review.' },
  ]
  return (
    <section id="compliance" className="lx-section" aria-labelledby="lx-comp-title">
      <div className="lx-container lx-twocol">
        <div>
          <Reveal><span className="lx-eyebrow"><span className="lx-eyebrow-dot" />Customs compliance</span></Reveal>
          <BlurText id="lx-comp-title" className="lx-h2" lines={['Every line checked', { text: 'before it reaches the border.', className: 'lx-italic' }]} />
          <Stagger className="lx-feature-list" gap={0.12}>
            {feats.map(f => (
              <StaggerItem key={f.t} className="lx-feature">
                <h4><span className="lx-feature-ico" style={{ background: f.bg, color: f.fg }}>{f.ico}</span>{f.t}</h4>
                <p>{f.d}</p>
              </StaggerItem>
            ))}
          </Stagger>
        </div>

        <Reveal y={40} blur={10} delay={0.1}>
          <div ref={ref} className="lx-panel" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
            <div className="lx-status-tabs" role="tablist" aria-label="Compliance status examples">
              {STATUS_EXAMPLES.map((s, i) => (
                <button key={s.id} role="tab" aria-selected={active === i} aria-controls="lx-status-panel" className="lx-status-tab"
                  onClick={() => setActive(i)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}>
                  {s.id === 'CBCA + LICENCE' ? 'BOTH' : s.id}
                </button>
              ))}
            </div>
            <div id="lx-status-panel" role="tabpanel">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div className="lx-kv" style={{ background: '#fff' }}><small>Line item</small><strong style={{ fontSize: 15 }}>{ex.desc}</strong></div>
                <div className="lx-kv" style={{ background: '#fff' }}><small>HS code · duty</small><strong style={{ fontSize: 14 }} className="lx-mono">{ex.hs} · {ex.duty}</strong></div>
              </div>
              <div className="lx-photo-tile" style={{ marginTop: 8 }} aria-live="polite">
                <Savanna variant={ex.variant} view="300 120 1100 480" />
                <AnimatePresence mode="wait">
                  <motion.div key={ex.id}
                    initial={reduce ? false : { opacity: 0, y: 10, filter: 'blur(8px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, filter: 'blur(8px)' }}
                    transition={{ duration: 0.5, ease: EASE }}
                    style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '100%', minHeight: 114, gap: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.9 }}>Compliance status</span>
                      <span className={`lx-pill ${STATUS_STYLE[ex.id]}`}>{ex.id}</span>
                    </div>
                    <div>
                      <div className="lx-serif" style={{ fontSize: 'clamp(22px,2.4vw,30px)', lineHeight: 1.08 }}>{ex.line}</div>
                      <div style={{ fontSize: 12, opacity: 0.85, marginTop: 6 }}>{ex.auth}</div>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
            <div className="lx-check"><i><Check s={11} /></i>Checked against the Lunarae knowledge base.</div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Workflow — scroll-driven steps with a sticky, changing product visual
   ═══════════════════════════════════════════════════════════════════════ */
function DropDemo() {
  return (
    <div className="lx-ui" style={{ width: '100%', maxWidth: 360, padding: 16 }}>
      <div style={{ border: '1.5px dashed #CFC7EA', borderRadius: 14, padding: '22px 14px', textAlign: 'center', background: '#FAF9FD' }}>
        <div style={{ width: 40, height: 40, margin: '0 auto', borderRadius: 12, background: '#EFEAFF', color: 'var(--lx-violet)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>
        </div>
        <div style={{ fontWeight: 700, fontSize: 13, marginTop: 10 }}>Drop a supplier invoice</div>
        <div style={{ fontSize: 11, color: 'var(--lx-muted)', marginTop: 3 }}>PDF · Word · CSV · XML · text</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 11.5 }}>
        <span style={{ color: 'var(--lx-violet)' }}>{Icons.file}</span><b>supplier-invoice.pdf</b><span style={{ marginLeft: 'auto' }} className="lx-pill lx-pill--violet lx-pill--live">Uploading</span>
      </div>
    </div>
  )
}
const STEPS = [
  { t: 'Upload invoice',               d: 'Drop in the supplier invoice — PDF, Word, CSV, XML or text.',                                        V: DropDemo,       v: 'dawn' },
  { t: 'Extract product line items',   d: 'Descriptions, quantities and values are parsed into an editable grid you can correct.',              V: UploadDemo,     v: 'day' },
  { t: 'Review AI classification',     d: 'Suggested HS codes arrive with confidence scores; low-confidence lines are routed to a reviewer.',  V: ClassifyDemo,   v: 'dawn' },
  { t: 'Check tariff & compliance',    d: 'Duty, VAT, excise, CBCA and import-licence requirements come straight from the knowledge base.',    V: ComplianceDemo, v: 'day' },
  { t: 'Calculate import charges',     d: 'Import duty, excise where it applies and VAT at 15.5%, converted at the RBZ exchange rate.',                V: CalcDemo,       v: 'dusk' },
  { t: 'Review the Bill of Entry',     d: 'Every field of the entry is visible and editable before anything is exported.',                     V: BoeDemo,        v: 'day' },
  { t: 'Export supported ASYCUDA XML', d: 'Download the declaration in the platform’s supported ASYCUDA World XML format.',                     V: XmlDemo,        v: 'dusk' },
]
function Step({ i, step, active, setActive, mobile }) {
  const ref = useRef(null)
  const inView = useInView(ref, { margin: '-45% 0px -50% 0px' })
  useEffect(() => { if (inView) setActive(i) }, [inView, i, setActive])
  const V = step.V
  return (
    <div ref={ref} className={`lx-step${active === i ? ' is-active' : ''}`}>
      <span className="lx-step-num" aria-hidden="true">{i + 1}</span>
      <h3><span style={srOnly}>Step {i + 1}: </span>{step.t}</h3>
      <p>{step.d}</p>
      {mobile && <div className="lx-step-mobile-ui"><div className="lx-panel" style={{ display: 'flex', justifyContent: 'center' }}><V /></div></div>}
    </div>
  )
}
function Workflow() {
  const reduce = useReducedMotion()
  const mobile = useMedia('(max-width: 900px)')
  const [active, setActive] = useState(0)
  const listRef = useRef(null)
  const { scrollYProgress } = useScroll({ target: listRef, offset: ['start 55%', 'end 55%'] })
  const fill = useSpring(scrollYProgress, { stiffness: 120, damping: 24 })
  const S = STEPS[active]
  return (
    <section id="workflow" className="lx-section" aria-labelledby="lx-flow-title" style={{ background: 'linear-gradient(180deg, var(--lx-ivory) 0%, #F5F2FF 50%, var(--lx-ivory) 100%)' }}>
      <div className="lx-container">
        <div className="lx-head" style={{ marginBottom: 'clamp(24px,4vw,48px)' }}>
          <div>
            <Reveal><span className="lx-eyebrow"><span className="lx-eyebrow-dot" />How it works</span></Reveal>
            <BlurText id="lx-flow-title" className="lx-h2" lines={['Seven steps.', { text: 'One reviewed declaration.', className: 'lx-italic' }]} />
          </div>
          <Reveal delay={0.15}><p className="lx-lead">The workflow mirrors how clearing agents already work — the AI does the reading, looking up and arithmetic; you make the decisions.</p></Reveal>
        </div>
        <div className="lx-flow">
          {!mobile && (
            <div className="lx-flow-sticky">
              <div className="lx-flow-visual">
                <AnimatePresence initial={false}>
                  <motion.div key={S.v} style={{ position: 'absolute', inset: 0 }}
                    initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.9 }}>
                    <Savanna variant={S.v} view="200 60 1200 540" />
                  </motion.div>
                </AnimatePresence>
                <div className="lx-flow-visual-ui">
                  <AnimatePresence mode="wait">
                    <motion.div key={active} style={{ width: '100%', display: 'flex', justifyContent: 'center' }}
                      initial={reduce ? false : { opacity: 0, y: 24, scale: 0.96, filter: 'blur(10px)' }}
                      animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -18, scale: 0.98, filter: 'blur(8px)' }}
                      transition={{ duration: 0.55, ease: EASE }}>
                      <div className="lx-float" style={{ width: '100%', display: 'flex', justifyContent: 'center' }}><S.V /></div>
                    </motion.div>
                  </AnimatePresence>
                </div>
                <div style={{ position: 'absolute', left: 18, top: 16, zIndex: 3 }}>
                  <span className="lx-pill" style={{ background: 'rgba(255,255,255,.88)', color: 'var(--lx-ink)' }}>Step {active + 1} of 7</span>
                </div>
              </div>
            </div>
          )}
          <div ref={listRef} className="lx-steps">
            <div className="lx-steps-rail" aria-hidden="true">
              <motion.div className="lx-steps-fill" style={reduce ? undefined : { scaleY: fill }} />
            </div>
            {STEPS.map((s, i) => <Step key={s.t} i={i} step={s} active={active} setActive={setActive} mobile={mobile} />)}
          </div>
        </div>
      </div>
    </section>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Built for Zimbabwe — authentic border imagery + ports of entry
   ═══════════════════════════════════════════════════════════════════════ */
const PORTS = [
  { code: 'ZWBB', name: 'Beitbridge' },
  { code: 'ZWCH', name: 'Chirundu' },
  { code: 'ZWPL', name: 'Plumtree' },
  { code: 'ZWMT', name: 'Forbes / Mutare' },
  { code: 'ZWVF', name: 'Victoria Falls' },
  { code: 'ZWHA', name: 'Harare Airport' },
]
function Zimbabwe() {
  const ref = useRef(null)
  const reduce = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] })
  const y = useTransform(scrollYProgress, [0, 1], ['-7%', '7%'])
  return (
    <section id="zimbabwe" className="lx-section" aria-labelledby="lx-zw-title">
      <div className="lx-container">
        <div className="lx-head">
          <div>
            <Reveal><span className="lx-eyebrow"><span className="lx-eyebrow-dot" />Built for Zimbabwe</span></Reveal>
            <BlurText id="lx-zw-title" className="lx-h2" lines={['Made for the borders', { text: 'you clear every day.', className: 'lx-italic' }]} />
          </div>
          <Reveal delay={0.15}><p className="lx-lead">Port-of-entry offices, USD and ZiG totals at the RBZ rate, and Zimbabwe-specific rules — shaped around how local clearing agents actually work.</p></Reveal>
        </div>

        <div ref={ref}>
          <MaskReveal className="lx-pano" radius={36}>
            <motion.img src="/media/landing/beitbridge-aerial.webp" alt="Aerial view of the Beitbridge border post at night, with freight trucks queued at the processing terminals"
              width="1067" height="722" loading="lazy" decoding="async" style={reduce ? undefined : { y }} />
            <div className="lx-pano-cap"><b>Beitbridge Border Post</b><span>Zimbabwe’s busiest road gateway to the south</span></div>
          </MaskReveal>
        </div>

        <Stagger className="lx-ports" gap={0.06}>
          {PORTS.map(p => (
            <StaggerItem key={p.code} className="lx-port">
              <small>{p.code}</small>
              <b>{p.name}</b>
            </StaggerItem>
          ))}
        </Stagger>
        <Stagger className="lx-local" gap={0.08}>
          {[
            ['Office codes on every entry', 'The selected port of entry carries its customs office code into the Bill of Entry and XML.'],
            ['USD and ZiG at the RBZ rate', 'Totals are converted at the Reserve Bank of Zimbabwe exchange rate captured for the entry.'],
            ['Local rules, referenced', 'CBCA, import licensing, surtax and second-hand vehicle rules are linked to their statutory instruments.'],
          ].map(([t, d]) => <StaggerItem key={t}><h4>{t}</h4><p>{d}</p></StaggerItem>)}
        </Stagger>
      </div>
    </section>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Teams & roadmap — what is live now vs. coming soon (honest status)
   ═══════════════════════════════════════════════════════════════════════ */
function Teams() {
  const now = [
    { ico: Ico.users, bg: '#EFEAFF', fg: 'var(--lx-violet)', t: 'Team accounts & roles', d: 'Invite clearing agents and clerks to your company, and manage their roles and access.' },
    { ico: Ico.log,   bg: '#E3F6EC', fg: '#157A51',          t: 'Audit trail',           d: 'Key actions on Bills of Entry and worksheets are logged with who did what, and when.' },
    { ico: Ico.calc,  bg: '#FDF1D8', fg: '#8E5B10',          t: 'Import cost simulator', d: 'Estimate landed cost before goods ship, using the same tariff data.' },
    { ico: Ico.fx,    bg: '#E2F1FF', fg: '#1F5FBF',          t: 'RBZ exchange rates',    d: 'Reserve Bank of Zimbabwe rates are synced so conversions use the official rate.' },
  ]
  const soon = [
    { ico: Ico.chat,  t: 'WhatsApp Business assistant', d: 'Organisation-specific WhatsApp notifications and queries.' },
    { ico: Ico.truck, t: 'Shipment tracking',           d: 'Follow consignments and share tracking links with clients.' },
    { ico: Ico.plug,  t: 'ERP & API integrations',      d: 'Connect Lunarae AI to your accounting and freight systems.' },
  ]
  return (
    <section id="teams" className="lx-section" aria-labelledby="lx-teams-title" style={{ paddingTop: 0 }}>
      <div className="lx-container">
        <div className="lx-head">
          <div>
            <Reveal><span className="lx-eyebrow"><span className="lx-eyebrow-dot" />For agencies</span></Reveal>
            <BlurText id="lx-teams-title" className="lx-h2" lines={['Built for teams.', { text: 'Growing with you.', className: 'lx-italic' }]} />
          </div>
        </div>
        <Reveal><div className="lx-subhead">Available now</div></Reveal>
        <Stagger className="lx-grid-3" gap={0.07}>
          {now.map(f => (
            <StaggerItem key={f.t} className="lx-mini">
              <span className="lx-mini-ico" style={{ background: f.bg, color: f.fg }}>{f.ico}</span>
              <h4>{f.t}</h4><p>{f.d}</p>
            </StaggerItem>
          ))}
        </Stagger>
        <Reveal><div className="lx-subhead" style={{ marginTop: 34 }}>Coming soon</div></Reveal>
        <Stagger className="lx-grid-3" gap={0.07}>
          {soon.map(f => (
            <StaggerItem key={f.t} className="lx-mini lx-mini--soon">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="lx-mini-ico" style={{ background: 'var(--lx-mist)', color: 'var(--lx-muted)' }}>{f.ico}</span>
                <span className="lx-pill lx-pill--grey">Coming soon</span>
              </div>
              <h4>{f.t}</h4><p>{f.d}</p>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  )
}

/* ── Testimonials (only verified, published items from the admin) ──────── */
function Testimonials({ items }) {
  const list = (Array.isArray(items) ? items : []).filter(t => t && t.quote)
  const ref = useRef(null)
  const [i, setI] = useAutoCycle(list.length, 6000, ref, false)
  const reduce = useReducedMotion()
  if (!list.length) return null
  const t = list[i % list.length]
  return (
    <section className="lx-section" aria-label="What clearing agents say" style={{ paddingTop: 0 }}>
      <div className="lx-container" ref={ref}>
        <Reveal><span className="lx-eyebrow"><span className="lx-eyebrow-dot" />From clearing agents</span></Reveal>
        <div style={{ minHeight: 220, marginTop: 26 }}>
          <AnimatePresence mode="wait">
            <motion.figure key={i} initial={reduce ? false : { opacity: 0, y: 14, filter: 'blur(8px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10, filter: 'blur(8px)' }} transition={{ duration: 0.6, ease: EASE }} style={{ margin: 0 }}>
              <blockquote className="lx-quote">“{t.quote}”</blockquote>
              <figcaption style={{ marginTop: 22, fontSize: 14, color: 'var(--lx-muted)' }}><b style={{ color: 'var(--lx-ink)' }}>{t.name}</b>{t.role ? ` · ${t.role}` : ''}{t.company ? ` · ${t.company}` : ''}</figcaption>
            </motion.figure>
          </AnimatePresence>
        </div>
        {list.length > 1 && (
          <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
            {list.map((_, k) => (
              <button key={k} aria-label={`Show testimonial ${k + 1}`} aria-current={k === i} onClick={() => setI(k)}
                style={{ width: k === i ? 26 : 8, height: 8, borderRadius: 8, border: 0, padding: 0, cursor: 'pointer', background: k === i ? 'var(--lx-ink)' : 'var(--lx-line-2)', transition: 'all .3s' }} />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Pricing — plan data from admin content (prices from config/plans.js)
   ═══════════════════════════════════════════════════════════════════════ */
const PRICING_FALLBACK = {
  heading: 'Simple. Transparent. No surprises.', subheading: 'Start free. Scale as your business grows. No contracts.',
  plans: {
    free:         { name: 'Free', price: 0, visible: true, highlight: false, desc: 'For individual clearing agents getting started.', features: ['5 BOEs per month', 'Up to 5 users', 'AI HS classification', 'ASYCUDA XML export', 'CBCA compliance flags'], cta: 'Start Free' },
    starter:      { name: 'Starter', price: 49.99, visible: true, highlight: false, desc: 'For active clearing agents.', features: ['50 BOEs per month', 'Up to 10 users', 'Everything in Free', 'Import Cost Simulator', 'Email support'], cta: 'Choose Starter' },
    professional: { name: 'Professional', price: 149, visible: true, highlight: true, desc: 'For busy agents and small agencies.', features: ['Unlimited BOEs', 'Up to 25 users', 'Everything in Starter', 'BOE history & audit trail', 'Priority support'], cta: 'Choose Professional' },
    enterprise:   { name: 'Enterprise', price: 499, visible: true, highlight: false, desc: 'For clearing houses and freight forwarders.', features: ['Unlimited BOEs', 'Unlimited users', 'Team role management', 'Dedicated onboarding', 'Priority support'], cta: 'Choose Enterprise' },
  },
  custom: { visible: true, name: 'Enterprise Custom', price_label: 'Custom', desc: 'Tailored terms for large organisations and integrations.', features: ['Everything in Enterprise', 'Custom integrations (ERP / TMS)', 'Service-level agreement', 'Volume pricing'], cta: 'Contact Sales', contact_url: 'https://wa.me/263785236363' },
}
function Pricing({ c, onNavigate }) {
  const pc = (c && c.plans) ? c : PRICING_FALLBACK
  const names = { free: 'Free', starter: 'Starter', professional: 'Professional', enterprise: 'Enterprise' }
  const plans = ['free', 'starter', 'professional', 'enterprise']
    .map(k => ({ key: k, ...(pc.plans[k] || {}) }))
    .filter(p => p.visible && p.price !== undefined && p.price !== null)
    .map(p => ({ key: p.key, name: p.name || names[p.key], price: Number(p.price), desc: p.desc, features: p.features || [], cta: p.cta || 'Get started', hl: !!p.highlight }))
  const custom = pc.custom && pc.custom.visible ? pc.custom : null
  return (
    <section id="pricing" className="lx-section" aria-labelledby="lx-price-title">
      <div className="lx-container">
        <div className="lx-head">
          <div>
            <Reveal><span className="lx-eyebrow"><span className="lx-eyebrow-dot" />Pricing</span></Reveal>
            <BlurText id="lx-price-title" className="lx-h2" lines={[pc.heading || PRICING_FALLBACK.heading]} />
          </div>
          <Reveal delay={0.15}><p className="lx-lead">{pc.subheading || PRICING_FALLBACK.subheading} All prices in USD per month.</p></Reveal>
        </div>
        <Stagger className="lx-plans" gap={0.08}>
          {plans.map(p => (
            <StaggerItem key={p.key} as="article" className={`lx-plan${p.hl ? ' lx-plan--hl' : ''}`} aria-label={`${p.name} plan`}>
              {p.hl && <span className="lx-plan-badge lx-pill" style={{ background: 'rgba(255,255,255,.16)', color: '#fff' }}>Most popular</span>}
              <div className="lx-plan-name">{p.name}</div>
              <div className="lx-plan-price">
                <b>{p.price === 0 ? 'USD 0' : `$${p.price % 1 ? p.price.toFixed(2) : p.price}`}</b>
                <span>{p.price === 0 ? 'forever' : '/month'}</span>
              </div>
              <p className="lx-plan-desc">{p.desc}</p>
              <ul>{p.features.map(f => <li key={f}><Check />{f}</li>)}</ul>
              <button className={`lx-btn ${p.key === 'free' && !p.hl ? 'lx-btn--primary' : 'lx-btn--ghost'} lx-btn--block`} onClick={() => onNavigate('register')}>
                {p.cta} <Arrow s={13} />
              </button>
            </StaggerItem>
          ))}
          {custom && (
            <StaggerItem as="article" className="lx-plan" aria-label={`${custom.name} plan`} style={{ background: 'transparent', borderStyle: 'dashed' }}>
              <div className="lx-plan-name">{custom.name}</div>
              <div className="lx-plan-price"><b>{custom.price_label || 'Custom'}</b></div>
              <p className="lx-plan-desc">{custom.desc}</p>
              <ul>{(custom.features || []).map(f => <li key={f}><Check />{f}</li>)}</ul>
              <a className="lx-btn lx-btn--ghost lx-btn--block" href={custom.contact_url || 'https://wa.me/263785236363'} target="_blank" rel="noopener noreferrer">
                {custom.cta || 'Contact Sales'} <Arrow s={13} />
              </a>
            </StaggerItem>
          )}
        </Stagger>
        <Reveal><p className="lx-fineprint">No credit card is needed for the Free plan. Paid plans are billed in USD.</p></Reveal>
      </div>
    </section>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Final CTA + panoramic horizon + footer
   ═══════════════════════════════════════════════════════════════════════ */
function FinalCTA({ onNavigate }) {
  const ref = useRef(null)
  const reduce = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end end'] })
  const y = useTransform(scrollYProgress, [0, 1], ['8%', '-2%'])
  const scale = useTransform(scrollYProgress, [0, 1], [1.12, 1])
  return (
    <section className="lx-section" aria-labelledby="lx-final-title" style={{ paddingBottom: 0 }}>
      <div className="lx-container lx-final">
        <BlurText id="lx-final-title" className="lx-h2" lines={['The future of customs', { text: 'is intelligent.', className: 'lx-italic lx-accent' }]} />
        <Reveal delay={0.2}><p className="lx-lead">Free plan: 5 Bills of Entry a month, up to 5 users, AI HS classification and ASYCUDA XML export. No credit card.</p></Reveal>
        <Reveal delay={0.3} style={{ marginTop: 30, display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button className="lx-btn lx-btn--primary" onClick={() => onNavigate('register')}>Start free with Lunarae AI <Arrow /></button>
          <button className="lx-btn lx-btn--ghost" onClick={() => onNavigate('login')}>Sign in</button>
        </Reveal>
      </div>
      <div className="lx-container" ref={ref}>
        <MaskReveal className="lx-horizon" radius={36}>
          <motion.div style={reduce ? undefined : { y, scale }}>
            <Savanna variant="day" title="Illustrated Zimbabwean landscape with kopjes, baobabs and a freight road" />
          </motion.div>
        </MaskReveal>
      </div>
    </section>
  )
}

function Footer({ onNavigate, jump, contact }) {
  const ct = { ...FALLBACK_CONTACT }
  for (const k of ['whatsapp', 'email', 'website']) if (contact && contact[k]) ct[k] = contact[k]
  const wa = ct.whatsapp ? `https://wa.me/${String(ct.whatsapp).replace(/[^0-9]/g, '')}` : null
  const site = ct.website ? String(ct.website).replace(/^https?:\/\//, '') : ''
  return (
    <footer className="lx-footer">
      <div className="lx-container">
        <div className="lx-footer-top">
          <div style={{ maxWidth: 340 }}>
            <span className="lx-brand"><img src="/media/landing/lunarae-mark-64.png" alt="" width="30" height="30" /><span>Lunarae<sup>AI</sup></span></span>
            <p style={{ marginTop: 12, lineHeight: 1.6 }}>Zimbabwe customs intelligence — tariff classification, compliance checks and Bill of Entry preparation in one platform.</p>
          </div>
          <nav className="lx-footer-links" aria-label="Footer">
            <button onClick={() => jump('platform')}>Platform</button>
            <button onClick={() => jump('workflow')}>How it works</button>
            <button onClick={() => jump('pricing')}>Pricing</button>
            <button onClick={() => onNavigate('login')}>Sign in</button>
            <button onClick={() => onNavigate('register')}>Start free</button>
          </nav>
          <address style={{ fontStyle: 'normal', display: 'grid', gap: 6 }}>
            {site && <a href={`https://${site}`}>{site}</a>}
            {wa && <a href={wa} target="_blank" rel="noopener noreferrer">WhatsApp {ct.whatsapp}</a>}
            {ct.email && <a href={`mailto:${ct.email}`}>{ct.email}</a>}
          </address>
        </div>
        <div className="lx-footer-bottom">
          <span>© {new Date().getFullYear()} Lunarae AI. All rights reserved.</span>
          <span>For use by clearing agents · Not affiliated with or endorsed by ZIMRA · <a href="/privacy" style={{ color: 'inherit', textDecoration: 'underline' }}>Privacy Policy</a> · <a href="/terms" style={{ color: 'inherit', textDecoration: 'underline' }}>Terms and Conditions</a></span>
        </div>
      </div>
    </footer>
  )
}

/* ════════════════════════════════════════════════════════════════════════
   Page root
   ═══════════════════════════════════════════════════════════════════════ */
export default function Landing({ onNavigate }) {
  const [content, setContent] = useState(null)
  useEffect(() => {
    let alive = true
    fetch(`${API}/api/site-content`).then(r => (r.ok ? r.json() : null)).then(d => { if (alive && d) setContent(d) }).catch(() => {})
    return () => { alive = false }
  }, [])
  const on = key => !content || !content.sections || content.sections[key] !== false
  const jump = useJump()
  const nav = onNavigate || (() => {})

  const links = [
    on('features')  && { id: 'platform',     label: 'Platform' },
    on('stats')     && { id: 'intelligence', label: 'Intelligence' },
    on('workflow')  && { id: 'workflow',     label: 'How it works' },
    on('coverage')  && { id: 'zimbabwe',     label: 'Zimbabwe' },
    on('pricing')   && { id: 'pricing',      label: 'Pricing' },
  ].filter(Boolean)
  const ann = content?.announcement?.enabled && content.announcement.text ? content.announcement : null

  return (
    <MotionConfig reducedMotion="user">
      <div className="lx-root">
        <a href="#lx-main" className="lx-skip">Skip to content</a>
        <LandingNav links={links} onNavigate={nav} jump={jump} announcement={ann} />
        <main id="lx-main">
          <Hero c={content?.hero} onNavigate={nav} jump={jump} />
          {on('trust_strip')  && <SourcesMarquee />}
          {on('features')     && <Platform />}
          {on('stats')        && <Intelligence c={content?.stats} onNavigate={nav} />}
          {on('compliance')   && <Compliance />}
          {on('workflow')     && <Workflow />}
          {on('coverage')     && <Zimbabwe />}
          {on('feature_grid') && <Teams />}
          {on('testimonials') && <Testimonials items={content ? content.testimonials : []} />}
          {on('pricing')      && <Pricing c={content?.pricing} onNavigate={nav} />}
          {on('final_cta')    && <FinalCTA onNavigate={nav} />}
        </main>
        <Footer onNavigate={nav} jump={jump} contact={content?.contact} />
      </div>
    </MotionConfig>
  )
}
