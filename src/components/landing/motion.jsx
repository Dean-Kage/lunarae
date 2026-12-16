import { useEffect, useRef, useState } from 'react'
import { motion, useInView, useReducedMotion, animate } from 'framer-motion'

/* Shared easing — long, soft deceleration (matches the editorial reference). */
export const EASE = [0.22, 1, 0.36, 1]

/* ── useFinePointer — true only for mouse/trackpad devices ─────────────── */
export function useFinePointer() {
  const [fine, setFine] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)')
    const set = () => setFine(mq.matches)
    set()
    mq.addEventListener?.('change', set)
    return () => mq.removeEventListener?.('change', set)
  }, [])
  return fine
}

/* ── BlurText — word-by-word blur→sharp reveal ─────────────────────────────
   lines: array of strings or { text, className } objects, one per visual line.
   trigger 'mount' animates immediately (hero); 'view' waits for viewport.     */
export function BlurText({ lines, as: Tag = 'h2', className = '', delay = 0, stagger = 0.055, trigger = 'view', id }) {
  const reduce = useReducedMotion()
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, margin: '0px 0px -12% 0px' })
  const go = trigger === 'mount' ? true : inView
  const norm = lines.map(l => (typeof l === 'string' ? { text: l } : l))
  const label = norm.map(l => l.text).join(' ')

  let i = 0
  return (
    <Tag ref={ref} className={className} id={id} aria-label={label}>
      {norm.map((line, li) => (
        <span key={li} aria-hidden="true" className={line.className} style={{ display: 'block' }}>
          {line.text.split(' ').map((w, wi, arr) => {
            const idx = i++
            if (reduce) return <span key={wi}>{w}{wi < arr.length - 1 ? ' ' : ''}</span>
            return (
              <span key={wi}>
                <motion.span
                  className="lx-word"
                  initial={{ opacity: 0, filter: 'blur(14px)', y: '0.28em' }}
                  animate={go ? { opacity: 1, filter: 'blur(0px)', y: '0em' } : undefined}
                  transition={{ duration: 0.95, ease: EASE, delay: delay + idx * stagger }}
                >
                  {w}
                </motion.span>
                {wi < arr.length - 1 ? ' ' : ''}
              </span>
            )
          })}
        </span>
      ))}
    </Tag>
  )
}

/* ── Reveal — fade/slide/blur in when scrolled into view ───────────────── */
export function Reveal({ children, delay = 0, y = 26, blur = 8, scale = 1, className, style, as = 'div', amount = 0.2, ...rest }) {
  const reduce = useReducedMotion()
  const M = motion[as] || motion.div
  if (reduce) {
    const T = as
    return <T className={className} style={style} {...rest}>{children}</T>
  }
  return (
    <M
      className={className}
      style={style}
      initial={{ opacity: 0, y, filter: `blur(${blur}px)`, scale }}
      whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)', scale: 1 }}
      viewport={{ once: true, amount }}
      transition={{ duration: 0.9, ease: EASE, delay }}
      {...rest}
    >
      {children}
    </M>
  )
}

/* ── Stagger / StaggerItem — sequenced children ────────────────────────── */
const staggerParent = (gap, delay) => ({ hidden: {}, show: { transition: { staggerChildren: gap, delayChildren: delay } } })
export const itemVariants = {
  hidden: { opacity: 0, y: 28, filter: 'blur(6px)', scale: 0.985 },
  show:   { opacity: 1, y: 0,  filter: 'blur(0px)', scale: 1, transition: { duration: 0.85, ease: EASE } },
}
export function Stagger({ children, className, style, gap = 0.08, delay = 0, amount = 0.15, as = 'div' }) {
  const reduce = useReducedMotion()
  const M = motion[as] || motion.div
  if (reduce) { const T = as; return <T className={className} style={style}>{children}</T> }
  return (
    <M className={className} style={style} variants={staggerParent(gap, delay)} initial="hidden" whileInView="show" viewport={{ once: true, amount }}>
      {children}
    </M>
  )
}
export function StaggerItem({ children, className, style, as = 'div', ...rest }) {
  const reduce = useReducedMotion()
  const M = motion[as] || motion.div
  if (reduce) { const T = as; return <T className={className} style={style} {...rest}>{children}</T> }
  return <M className={className} style={style} variants={itemVariants} {...rest}>{children}</M>
}

/* ── MaskReveal — panel uncovers through a rounded clipping mask ───────── */
export function MaskReveal({ children, className, style, delay = 0, radius = 32 }) {
  const reduce = useReducedMotion()
  if (reduce) return <div className={className} style={style}>{children}</div>
  return (
    <motion.div
      className={className}
      style={style}
      initial={{ clipPath: `inset(14% 8% 14% 8% round ${radius}px)`, opacity: 0.4 }}
      whileInView={{ clipPath: `inset(0% 0% 0% 0% round ${radius}px)`, opacity: 1 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 1.25, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  )
}

/* ── CountUp — number eases to its value once visible ──────────────────── */
export function CountUp({ value, decimals = 0, prefix = '', suffix = '', duration = 1.6, delay = 0, className }) {
  const reduce = useReducedMotion()
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, amount: 0.6 })
  const fmt = n => prefix + Number(n).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix
  const [text, setText] = useState(fmt(reduce ? value : 0))
  const last = useRef(0) // value currently on screen — later changes animate from here
  useEffect(() => {
    if (reduce) { setText(fmt(value)); last.current = Number(value) || 0; return }
    if (!inView) return
    const from = last.current, first = from === 0
    const controls = animate(from, Number(value) || 0, {
      duration: first ? duration : 0.9, delay: first ? delay : 0, ease: EASE,
      onUpdate: v => { last.current = v; setText(fmt(v)) },
    })
    return () => controls.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, value, reduce])
  return <span ref={ref} className={className}>{text}</span>
}

/* ── useCycle — auto-advance an index while visible (paused when reduced) ─ */
export function useAutoCycle(length, ms, ref, paused) {
  const reduce = useReducedMotion()
  const inView = useInView(ref, { amount: 0.4 })
  const [i, setI] = useState(0)
  useEffect(() => {
    if (reduce || !inView || paused || length < 2) return
    const t = setInterval(() => setI(v => (v + 1) % length), ms)
    return () => clearInterval(t)
  }, [reduce, inView, paused, length, ms])
  return [i, setI]
}
