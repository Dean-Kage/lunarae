import { memo, useId, useMemo } from 'react'

/* ───────────────────────────────────────────────────────────────────────────
   Savanna — an original, art-directed Zimbabwean landscape (pure SVG).
   Rolling highveld hills, balancing-rock kopjes, baobab and msasa trees and a
   freight road towards the border. Deterministic (seeded) so it never shifts.
   Used instead of stock photography for the panoramic / card backdrops.
   ─────────────────────────────────────────────────────────────────────────── */

const PALETTES = {
  day: {
    sky: ['#A6D6FF', '#DCE5FF', '#FFE6D4'], sun: '#FFF3CF',
    far: '#C9C1F2', far2: '#B4D0F4', kopje: ['#F0D6BC', '#CFA98A'],
    mid: ['#B4E3C8', '#8FCCAA'], tree: '#5D977B',
    near: ['#F4D98A', '#9ED7A6', '#F7BD93', '#BBA6F6'], road: '#F7ECE1', dash: '#FFFFFF',
    flowers: ['#B49CFF', '#FFE27A', '#FFFFFF', '#FFC7A6', '#9FD9FF'],
  },
  dawn: {
    sky: ['#BFE6FF', '#E8F4FF', '#F3FBEF'], sun: '#FFFBE6',
    far: '#CFD2F6', far2: '#BFE0F0', kopje: ['#F2DCC6', '#D4B49A'],
    mid: ['#C5EBD6', '#9FD7BA'], tree: '#6AA387',
    near: ['#C9EBA8', '#A8E0C2', '#F9D7A6', '#C9B8FA'], road: '#F8F1E8', dash: '#FFFFFF',
    flowers: ['#C3B0FF', '#FFF09A', '#FFFFFF', '#A8E6FF'],
  },
  dusk: {
    sky: ['#C8B6FF', '#F5C9E2', '#FFD7B8'], sun: '#FFE3B6',
    far: '#B8A5E8', far2: '#DDB5D8', kopje: ['#EDC0A0', '#C7917A'],
    mid: ['#C5CFA8', '#A3B98F'], tree: '#6E8A73',
    near: ['#F2C27E', '#B9D39A', '#F3A27F', '#A88EF0'], road: '#F6E4DA', dash: '#FFF7F0',
    flowers: ['#A88EF0', '#FFE08A', '#FFFFFF', '#FFB894'],
  },
}

function lighten(hex, t) {
  const n = parseInt(hex.slice(1), 16)
  const mix = c => Math.round(c + (255 - c) * t)
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`
}

function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* Smooth hill silhouette through seeded control points (Catmull-Rom → Bézier). */
function hill(seed, baseY, amp, step) {
  const r = rng(seed)
  const pts = []
  for (let x = -120; x <= 1720; x += step) pts.push([x, baseY - amp * (0.25 + r() * 0.75)])
  let d = `M ${pts[0][0]} ${pts[0][1]}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C ${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0]} ${p2[1].toFixed(1)}`
  }
  return d + ' L 1720 700 L -120 700 Z'
}

function Baobab({ x, y, s = 1, fill }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill={fill}>
      <path d="M-15 0 C-13 -22 -19 -44 -12 -62 C-8 -70 8 -70 12 -62 C19 -44 13 -22 15 0 Z" />
      <path d="M-9 -60 C-20 -72 -30 -76 -40 -88 M-4 -64 C-8 -80 -6 -92 -12 -104 M4 -64 C8 -80 14 -90 12 -104 M9 -60 C20 -70 30 -74 42 -84"
        stroke={fill} strokeWidth="5" strokeLinecap="round" fill="none" />
      <ellipse cx="-42" cy="-92" rx="15" ry="8" /><ellipse cx="-13" cy="-108" rx="14" ry="8" />
      <ellipse cx="13" cy="-108" rx="13" ry="7" /><ellipse cx="44" cy="-88" rx="16" ry="8" />
    </g>
  )
}
function Msasa({ x, y, s = 1, fill }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill={fill}>
      <path d="M-2 0 L-1.5 -26 L1.5 -26 L2 0 Z" />
      <path d="M0 -24 L-12 -34 M0 -24 L12 -36" stroke={fill} strokeWidth="2.4" strokeLinecap="round" />
      <ellipse cx="0" cy="-40" rx="34" ry="11" /><ellipse cx="-14" cy="-46" rx="18" ry="8" /><ellipse cx="14" cy="-47" rx="20" ry="8" />
    </g>
  )
}

function Savanna({ variant = 'day', view = '0 0 1600 600', className, style, title }) {
  const raw = useId()
  const id = 'sv' + raw.replace(/[^a-zA-Z0-9]/g, '')
  const P = PALETTES[variant] || PALETTES.day

  const geo = useMemo(() => {
    const r = rng(variant === 'dusk' ? 77 : variant === 'dawn' ? 41 : 19)
    const flowers = []
    for (let i = 0; i < 210; i++) {
      const x = r() * 1600, y = 470 + r() * 130
      if (y < 545 && x > 820 && x < 1010) continue // keep the road clear
      flowers.push({ x, y, rr: 1.4 + r() * 2.8 * ((y - 440) / 160), c: P.flowers[Math.floor(r() * P.flowers.length)], o: 0.55 + r() * 0.45 })
    }
    const clouds = Array.from({ length: 5 }, () => ({ x: r() * 1600, y: 60 + r() * 140, w: 120 + r() * 170 }))
    return {
      far: hill(3, 335, 80, 170), far2: hill(8, 372, 60, 150),
      mid: hill(13, 430, 80, 210),
      n1: hill(21, 492, 120, 250), n2: hill(34, 530, 115, 230), n3: hill(55, 580, 100, 270), n4: hill(89, 616, 70, 300),
      flowers, clouds,
    }
  }, [variant, P.flowers])

  return (
    <svg viewBox={view} preserveAspectRatio="xMidYMid slice" className={className} style={{ display: 'block', width: '100%', height: '100%', ...style }}
      role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={P.sky[0]} /><stop offset=".55" stopColor={P.sky[1]} /><stop offset="1" stopColor={P.sky[2]} />
        </linearGradient>
        <radialGradient id={`${id}g`} cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor={P.sun} stopOpacity=".95" /><stop offset=".35" stopColor={P.sun} stopOpacity=".55" /><stop offset="1" stopColor={P.sun} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}c`} cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#fff" stopOpacity=".85" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".55" stopColor="#fff" stopOpacity=".55" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}k`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={P.kopje[0]} /><stop offset="1" stopColor={P.kopje[1]} />
        </linearGradient>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={P.mid[0]} /><stop offset="1" stopColor={P.mid[1]} />
        </linearGradient>
        {P.near.map((c, i) => (
          <linearGradient key={i} id={`${id}n${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={lighten(c, 0.38)} /><stop offset=".22" stopColor={lighten(c, 0.12)} /><stop offset="1" stopColor={c} />
          </linearGradient>
        ))}
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={P.road} stopOpacity=".7" /><stop offset="1" stopColor={P.road} />
        </linearGradient>
      </defs>

      <rect x="-200" y="-50" width="2000" height="760" fill={`url(#${id}s)`} />
      <circle cx="1185" cy="175" r="270" fill={`url(#${id}g)`} />
      <circle cx="1185" cy="175" r="54" fill={P.sun} opacity=".9" />
      {geo.clouds.map((c, i) => <ellipse key={i} cx={c.x} cy={c.y} rx={c.w} ry={c.w * 0.22} fill={`url(#${id}c)`} />)}

      <path d={geo.far} fill={P.far} opacity=".85" />
      <path d={geo.far2} fill={P.far2} opacity=".9" />
      <rect x="-200" y="280" width="2000" height="160" fill={`url(#${id}h)`} />

      {/* Balancing-rock kopje */}
      <g fill={`url(#${id}k)`}>
        <ellipse cx="1210" cy="392" rx="96" ry="42" />
        <ellipse cx="1150" cy="374" rx="60" ry="40" />
        <ellipse cx="1262" cy="372" rx="48" ry="34" />
        <ellipse cx="1196" cy="344" rx="40" ry="30" />
        <ellipse cx="1200" cy="306" rx="26" ry="16" />
        <ellipse cx="1206" cy="282" rx="18" ry="12" />
        <ellipse cx="420"  cy="398" rx="64" ry="26" opacity=".9" />
        <ellipse cx="452"  cy="376" rx="30" ry="22" opacity=".9" />
      </g>

      <path d={geo.mid} fill={`url(#${id}m)`} />
      <Baobab x={330} y={420} s={1.05} fill={P.tree} />
      <Baobab x={1440} y={424} s={0.78} fill={P.tree} />
      <Msasa x={190} y={430} s={0.9} fill={P.tree} />
      <Msasa x={620} y={418} s={0.7} fill={P.tree} />
      <Msasa x={720} y={426} s={0.55} fill={P.tree} />
      <Msasa x={1320} y={432} s={0.8} fill={P.tree} />

      <path d={geo.n1} fill={`url(#${id}n0)`} />
      <path d={geo.n2} fill={`url(#${id}n1)`} />

      {/* Freight road to the border */}
      <path d="M 700 700 C 790 590 900 500 978 416 L 992 416 C 960 500 930 590 980 700 Z" fill={`url(#${id}r)`} />
      <path d="M 840 700 C 880 600 935 505 985 418" stroke={P.dash} strokeWidth="3" strokeDasharray="14 16" fill="none" opacity=".9" />
      <g transform="translate(944 452) scale(.9)">
        <rect x="-18" y="-15" width="30" height="13" rx="2" fill="#2F5BFF" />
        <rect x="12" y="-12" width="10" height="10" rx="2" fill="#FFFFFF" />
        <rect x="14" y="-10" width="5" height="4" rx="1" fill="#9FD9FF" />
        <circle cx="-12" cy="-1" r="2.6" fill="#2B2745" /><circle cx="2" cy="-1" r="2.6" fill="#2B2745" /><circle cx="17" cy="-1" r="2.6" fill="#2B2745" />
      </g>

      <path d={geo.n3} fill={`url(#${id}n2)`} />
      <path d={geo.n4} fill={`url(#${id}n3)`} />
      {geo.flowers.map((f, i) => <circle key={i} cx={f.x.toFixed(1)} cy={f.y.toFixed(1)} r={f.rr.toFixed(2)} fill={f.c} opacity={f.o.toFixed(2)} />)}
    </svg>
  )
}

export default memo(Savanna)
