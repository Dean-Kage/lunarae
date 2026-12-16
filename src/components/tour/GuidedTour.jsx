/* Guided tour — dims the page, highlights one real control at a time and explains it in plain words.
   No library. Tours are defined in ./tours.js.

   <TourManager user suspended navigate />  (mount once, inside the router)
     • starts a page's tour automatically the first time a user opens that page
     • shows a "?" help button on pages that have a tour, to replay it any time
     • a tour's last step can walk the user to another page and carry on there
   "Seen" is remembered per user in this browser (localStorage). */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { TOURS, tourForPath } from './tours.js'

const KEY = (uid, id) => `lunarae_tour_v1:${uid ?? 'anon'}:${id}`
const PAD = 8
const isSeen = (uid, id) => { try { return localStorage.getItem(KEY(uid, id)) === 'done' } catch { return false } }
const markSeen = (uid, id) => { try { localStorage.setItem(KEY(uid, id), 'done') } catch { /* private mode */ } }

function visibleEl(selector) {
  const list = Array.isArray(selector) ? selector : selector ? [selector] : []
  for (const sel of list) {
    let nodes = []
    try { nodes = document.querySelectorAll(sel) } catch { continue }
    for (const el of nodes) {
      const r = el.getBoundingClientRect()
      const cs = window.getComputedStyle(el)
      if (r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05
          && r.right > 0 && r.left < window.innerWidth) return el
    }
  }
  return null
}

/* ── One tour run ─────────────────────────────────────────────────────── */
export function GuidedTour({ tourId, onClose, onNext }) {
  const tour = TOURS[tourId]
  const [i, setI] = useState(0)
  const [rect, setRect] = useState(null)
  const [ready, setReady] = useState(false)
  const elRef = useRef(null)
  const cardRef = useRef(null)
  const [cardH, setCardH] = useState(200)
  const step = tour?.steps[i]
  const last = tour ? i === tour.steps.length - 1 : true

  // Find the step's element (pages load lazily — keep looking for a moment)
  useEffect(() => {
    if (!step) return
    let cancelled = false, tries = 0
    setReady(false); elRef.current = null; setRect(null)
    const look = () => {
      if (cancelled) return
      const el = step.target ? visibleEl(step.target) : null
      if (el || !step.target || tries >= 20) {
        elRef.current = el
        if (el) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
        setReady(true)
        return
      }
      tries++; setTimeout(look, 200)
    }
    look()
    return () => { cancelled = true }
  }, [step])

  // Follow the element while the page scrolls, resizes or animates
  useEffect(() => {
    if (!ready) return
    let raf
    const tick = () => {
      const el = elRef.current
      if (el && el.isConnected) {
        const r = el.getBoundingClientRect()
        setRect(p => (p && Math.abs(p.top - r.top) < 0.5 && Math.abs(p.left - r.left) < 0.5 && Math.abs(p.width - r.width) < 0.5 && Math.abs(p.height - r.height) < 0.5) ? p
          : { top: r.top, left: r.left, width: r.width, height: r.height })
      } else setRect(null)
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [ready])

  useLayoutEffect(() => { if (cardRef.current) setCardH(cardRef.current.offsetHeight) }, [i, ready, rect?.width])

  const go = useCallback(d => setI(x => Math.max(0, Math.min((tour?.steps.length || 1) - 1, x + d))), [tour])
  const finish = useCallback(() => onClose(true), [onClose])

  useEffect(() => {
    const k = e => {
      if (e.key === 'Escape') onClose(true)
      else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); last ? (step?.next ? onNext(step.next) : finish()) : go(1) }
      else if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [go, last, step, onClose, onNext, finish])

  if (!tour || !step) return null

  // Card position: under the element, else above it; centred when there is no element; bottom sheet on phones
  const vw = window.innerWidth, vh = window.innerHeight
  const phone = vw < 640
  const W = Math.min(380, vw - 24)
  let cardStyle
  if (phone) cardStyle = { left: 12, right: 12, bottom: 12 }
  else if (!rect) cardStyle = { left: (vw - W) / 2, top: Math.max(24, (vh - cardH) / 2), width: W }
  else {
    const below = rect.top + rect.height + PAD + 14
    const above = rect.top - PAD - 14 - cardH
    const top = below + cardH < vh - 12 ? below : above > 12 ? above : Math.max(12, vh - cardH - 12)
    const left = Math.max(12, Math.min(vw - W - 12, rect.left + rect.width / 2 - W / 2))
    cardStyle = { top, left, width: W }
  }

  return (
    <div className="lt-root" role="dialog" aria-modal="true" aria-label={`${tour.title} — step ${i + 1} of ${tour.steps.length}`}>
      <style>{CSS}</style>
      {/* click-catcher: the page underneath can't be clicked during the tour */}
      <div className="lt-catch" onClick={e => e.stopPropagation()} />
      {rect
        ? <div className="lt-spot" style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }} />
        : <div className="lt-dim" />}
      <div ref={cardRef} className={`lt-card${phone ? ' phone' : ''}`} style={{ ...cardStyle, opacity: ready ? 1 : 0 }} key={i}>
        <div className="lt-top">
          <span className="lt-count">Step {i + 1} of {tour.steps.length}</span>
          <button className="lt-x" onClick={() => onClose(true)} aria-label="Close the guide">✕</button>
        </div>
        <div className="lt-title">{step.title}</div>
        <div className="lt-text">{step.text}</div>
        <div className="lt-dots" aria-hidden="true">{tour.steps.map((_, n) => <i key={n} className={n === i ? 'on' : n < i ? 'done' : ''} />)}</div>
        <div className="lt-btns">
          {i > 0 ? <button className="lt-back" onClick={() => go(-1)}>Back</button> : <button className="lt-back" onClick={() => onClose(true)}>Skip the guide</button>}
          {!last && <button className="lt-next" onClick={() => go(1)} autoFocus>Next →</button>}
          {last && step.next && <button className="lt-next" onClick={() => onNext(step.next)} autoFocus>{step.next.label} →</button>}
          {last && !step.next && <button className="lt-next" onClick={finish} autoFocus>Finish ✓</button>}
        </div>
        {last && step.next && <button className="lt-later" onClick={finish}>Not now</button>}
      </div>
    </div>
  )
}

/* ── Floating "?" button ──────────────────────────────────────────────── */
export function HelpButton({ onClick, raised }) {
  return (
    <button data-tour="help-button" className={`lt-help${raised ? ' raised' : ''}`} onClick={onClick} title="Show me how this page works" aria-label="Show me how this page works">
      <style>{CSS}</style>
      <span>?</span><em>Show me how</em>
    </button>
  )
}

/* ── Manager: auto-start, replay, cross-page hand-off ─────────────────── */
export function TourManager({ user, suspended, navigate }) {
  const location = useLocation()
  const tourId = tourForPath(location.pathname)
  const [active, setActive] = useState(null)
  const pending = useRef(null)          // tour to start after navigating
  const uid = user?.id

  useEffect(() => { setActive(null) }, [location.pathname])

  useEffect(() => {
    if (!user || suspended || !tourId) return
    const forced = pending.current === tourId
    if (!forced && isSeen(uid, tourId)) return
    // Wait until the page has really drawn (pages load lazily): at least one of the tour's
    // highlighted controls must be on screen, then give it a short moment to settle.
    const targets = TOURS[tourId].steps.flatMap(s => s.target ? [].concat(s.target) : [])
    let cancelled = false, tries = 0, timer
    const wait = () => {
      if (cancelled) return
      if (visibleEl(targets) || tries >= 50) {
        timer = setTimeout(() => { if (!cancelled) { pending.current = null; setActive(tourId) } }, forced ? 400 : 800)
        return
      }
      tries++; timer = setTimeout(wait, 200)
    }
    wait()
    return () => { cancelled = true; clearTimeout(timer) }
  }, [user, uid, suspended, tourId])

  const close = useCallback((seen) => { if (seen && active) markSeen(uid, active); setActive(null) }, [active, uid])
  const next = useCallback((n) => {
    if (active) markSeen(uid, active)
    setActive(null)
    pending.current = n.tour
    navigate(n.to)
  }, [active, uid, navigate])

  if (!user || !tourId) return null
  return (
    <>
      {!suspended && <HelpButton onClick={() => setActive(tourId)} raised={tourId === 'workspace'} />}
      {active && <GuidedTour tourId={active} onClose={close} onNext={next} />}
    </>
  )
}

const CSS = `
.lt-root{position:fixed;inset:0;z-index:10000;font-family:Inter,-apple-system,'Segoe UI',sans-serif}
.lt-catch{position:fixed;inset:0}
.lt-dim{position:fixed;inset:0;background:rgba(15,27,51,.55);animation:ltfade .25s ease}
.lt-spot{position:fixed;border-radius:14px;box-shadow:0 0 0 9999px rgba(15,27,51,.55),0 0 0 3px #f4c84f;transition:all .3s cubic-bezier(.3,.7,.2,1);pointer-events:none;animation:ltfade .25s ease}
.lt-spot:after{content:"";position:absolute;inset:-6px;border-radius:18px;border:2px solid rgba(244,200,79,.8);animation:ltpulse 1.6s ease-out infinite}
.lt-card{position:fixed;background:#fff;color:#0f1b33;border-radius:18px;padding:18px 18px 14px;box-shadow:0 24px 60px rgba(15,27,51,.35);transition:opacity .2s,top .3s,left .3s;animation:ltpop .25s ease}
.lt-card.phone{border-radius:20px;padding:18px}
.lt-top{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.lt-count{font-size:12px;font-weight:700;color:#6d5dfc;background:#efedff;border-radius:999px;padding:3px 10px}
.lt-x{margin-left:auto;border:none;background:none;color:#94a3b8;font-size:16px;cursor:pointer;padding:4px 6px;border-radius:8px}
.lt-x:hover{background:#f1f4f8;color:#334155}
.lt-title{font-size:18px;font-weight:700;letter-spacing:-.01em;margin-bottom:6px;line-height:1.3}
.lt-text{font-size:15px;line-height:1.55;color:#334155}
.lt-dots{display:flex;gap:5px;margin:14px 0 12px}
.lt-dots i{width:7px;height:7px;border-radius:9px;background:#e2e8f0;transition:all .25s}
.lt-dots i.done{background:#a9a2ff} .lt-dots i.on{width:22px;background:#6d5dfc}
.lt-btns{display:flex;gap:8px;align-items:center}
.lt-back{border:1px solid #e2e8f0;background:#fff;color:#475569;border-radius:12px;padding:10px 14px;font-size:14px;font-weight:600;cursor:pointer}
.lt-next{margin-left:auto;border:none;border-radius:12px;padding:11px 18px;font-size:15px;font-weight:700;color:#fff;cursor:pointer;background:linear-gradient(135deg,#5b4cf0,#7a5cff);box-shadow:0 8px 20px rgba(91,76,240,.3)}
.lt-next:focus-visible,.lt-back:focus-visible,.lt-help:focus-visible{outline:3px solid #f4c84f;outline-offset:2px}
.lt-later{display:block;margin:10px auto 0;border:none;background:none;color:#64748b;font-size:13px;cursor:pointer;text-decoration:underline}
.lt-help{position:fixed;right:18px;bottom:18px;z-index:9000;display:flex;align-items:center;gap:8px;border:none;border-radius:999px;padding:8px 14px 8px 8px;background:#0f1b33;color:#fff;cursor:pointer;box-shadow:0 10px 28px rgba(15,27,51,.35);font-family:Inter,-apple-system,sans-serif;transition:transform .15s}
.lt-help:hover{transform:translateY(-2px)}
.lt-help span{width:28px;height:28px;border-radius:50%;background:#f4c84f;color:#0f1b33;display:grid;place-items:center;font-weight:800;font-size:15px}
.lt-help em{font-style:normal;font-size:13px;font-weight:600}
@media (max-width:640px){ .lt-help em{display:none} .lt-help{padding:6px} .lt-help.raised{bottom:92px} }
@keyframes ltfade{from{opacity:0}to{opacity:1}}
@keyframes ltpop{from{opacity:0;transform:translateY(6px) scale(.98)}to{opacity:1;transform:none}}
@keyframes ltpulse{0%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.06)}}
@media (prefers-reduced-motion:reduce){.lt-root *,.lt-help{animation:none!important;transition:none!important}}
`
