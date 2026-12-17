/* Dashboard "What's new" showcase: a card with a short looping video of a feature, a plain-language
   description and a button that takes you to it. Muted, plays only while on screen, and honours
   "reduce motion" (then it waits for a press on play). Each feature can be hidden with ✕
   (remembered in this browser). Entries live in ./features.js. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { FEATURES } from './features.js'

const KEY = 'lunarae_showcase_hidden'
const readHidden = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')) } catch { return new Set() } }

export default function FeatureShowcase({ onNavigate }) {
  const [hidden, setHidden] = useState(readHidden)
  const list = useMemo(() => FEATURES.filter(f => !hidden.has(f.key)), [hidden])
  const [i, setI] = useState(0)
  const f = list[Math.min(i, list.length - 1)]
  const vid = useRef(null)
  const box = useRef(null)
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const [playing, setPlaying] = useState(false)

  // Play only while the card is on screen (saves battery and data), never with reduced motion
  useEffect(() => {
    const v = vid.current, el = box.current
    if (!v || !el || reduce || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause() }, { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [f?.key, reduce])

  if (!f) return null
  const hide = () => {
    const next = new Set(hidden).add(f.key)
    setHidden(next); setI(0)
    try { localStorage.setItem(KEY, JSON.stringify([...next])) } catch { /* ignore */ }
  }
  const togglePlay = () => { const v = vid.current; if (!v) return; v.paused ? v.play().catch(() => {}) : v.pause() }

  return (
    <section ref={box} data-tour="feature-showcase" aria-label="What's new in Lunarae" className="fs-card fade-up" style={{
      position: 'relative', display: 'grid', gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,0.9fr)', alignItems: 'center',
      gap: 28, marginBottom: 28, padding: '26px 28px', borderRadius: 20, overflow: 'hidden',
      background: 'radial-gradient(120% 140% at 0% 0%, #F3EEFF 0%, #FFFFFF 55%), #fff',
      border: '1px solid #E7E1FA', boxShadow: '0 10px 40px rgba(106,69,245,0.08)', fontFamily: "'Inter',-apple-system,sans-serif",
    }}>
      <style>{`
        @media (max-width: 860px){ .fs-card{ grid-template-columns: 1fr !important; padding: 20px !important } .fs-media{ max-width: 380px; margin: 0 auto } }
        .fs-btn:focus-visible, .fs-x:focus-visible, .fs-dot:focus-visible, .fs-play:focus-visible { outline: 2px solid #6A45F5; outline-offset: 2px }
      `}</style>

      <button className="fs-x" onClick={hide} aria-label={`Hide “${f.title}”`} title="Hide" style={{
        position: 'absolute', top: 12, right: 12, zIndex: 2, width: 30, height: 30, borderRadius: 99, border: '1px solid #E7E1FA',
        background: 'rgba(255,255,255,0.9)', color: '#8A84A3', cursor: 'pointer', fontSize: 14, lineHeight: 1,
      }}>✕</button>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ background: '#6A45F5', color: '#fff', fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', borderRadius: 99, padding: '4px 10px' }}>{f.badge}</span>
          <span style={{ fontSize: 12.5, color: '#6B6785', fontWeight: 600 }}>What's new in Lunarae</span>
        </div>
        <h2 style={{ margin: '14px 0 0', fontSize: 28, lineHeight: 1.15, fontWeight: 800, letterSpacing: '-0.03em', color: '#15122B' }}>{f.title}</h2>
        <p style={{ margin: '10px 0 0', fontSize: 14.5, lineHeight: 1.65, color: '#4A4663', maxWidth: 520 }}>{f.text}</p>
        {f.points?.length > 0 && (
          <ul style={{ listStyle: 'none', padding: 0, margin: '14px 0 0', display: 'grid', gap: 7 }}>
            {f.points.map(p => (
              <li key={p} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: '#2E2A45', fontWeight: 500 }}>
                <span aria-hidden style={{ width: 18, height: 18, borderRadius: 99, background: '#EAF8F3', color: '#0F9D8A', display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 800 }}>✓</span>{p}
              </li>
            ))}
          </ul>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 20, flexWrap: 'wrap' }}>
          <button className="fs-btn" onClick={() => onNavigate?.(f.page)} style={{
            border: 'none', borderRadius: 12, padding: '11px 20px', fontWeight: 700, fontSize: 14, color: '#fff', cursor: 'pointer',
            background: 'linear-gradient(135deg,#6A45F5,#8B5CF6)', boxShadow: '0 6px 18px rgba(106,69,245,0.28)',
          }}>{f.cta} →</button>
          {list.length > 1 && (
            <div role="tablist" aria-label="More new features" style={{ display: 'flex', gap: 6 }}>
              {list.map((x, n) => (
                <button key={x.key} className="fs-dot" role="tab" aria-selected={x.key === f.key} aria-label={x.title} onClick={() => setI(n)}
                  style={{ width: x.key === f.key ? 22 : 8, height: 8, borderRadius: 99, border: 'none', padding: 0, cursor: 'pointer', background: x.key === f.key ? '#6A45F5' : '#D9D3F2', transition: 'width .2s' }} />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="fs-media">
        <div style={{ position: 'relative', width: '100%', maxWidth: 340, aspectRatio: '4 / 5', margin: '0 auto', borderRadius: 16, overflow: 'hidden', border: '1px solid #ECE8F7', background: '#F4F2EE', boxShadow: '0 18px 50px rgba(21,18,43,0.14)' }}>
          <video key={f.key} ref={vid} src={f.video} poster={f.poster} muted loop playsInline preload="metadata"
            autoPlay={!reduce} aria-label={`Short demo: ${f.title}`}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          <button className="fs-play" onClick={togglePlay} aria-label={playing ? 'Pause demo' : 'Play demo'} style={{
          position: 'absolute', left: 12, bottom: 12, width: 34, height: 34, borderRadius: 99, border: 'none', cursor: 'pointer',
          background: 'rgba(21,18,43,0.72)', color: '#fff', fontSize: 12, display: 'grid', placeItems: 'center',
          }}>{playing ? '❚❚' : '▶'}</button>
        </div>
      </div>
    </section>
  )
}
