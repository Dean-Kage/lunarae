/* Lunarae AI — Design System Tokens (Light Theme) */

export const colors = {
  /* Surfaces */
  bg:           '#F7F8FA',
  surface:      '#FFFFFF',
  surface2:     '#F7F8FA',
  surface3:     '#F1F3F7',
  border:       '#E8EAED',
  borderStrong: '#CBD5E1',

  /* Text */
  text:         '#0F172A',
  textSub:      '#64748B',
  textMuted:    '#94A3B8',

  /* Accent — Blue-Purple gradient */
  accent:       '#4F46E5',
  accentEnd:    '#7C3AED',
  accentBg:     'rgba(79,70,229,0.07)',
  accentGrad:   'linear-gradient(135deg,#4F46E5,#7C3AED)',

  /* Status */
  success:      '#10B981',
  successBg:    'rgba(16,185,129,0.08)',
  successBorder:'rgba(16,185,129,0.2)',

  warning:      '#F59E0B',
  warningBg:    'rgba(245,158,11,0.08)',
  warningBorder:'rgba(245,158,11,0.2)',

  danger:       '#EF4444',
  dangerBg:     'rgba(239,68,68,0.08)',
  dangerBorder: 'rgba(239,68,68,0.2)',

  info:         '#3B82F6',
  infoBg:       'rgba(59,130,246,0.08)',
  infoBorder:   'rgba(59,130,246,0.2)',

  /* Chart palette — CVD-safe, fixed order */
  chart: ['#4F46E5','#10B981','#F59E0B','#7C3AED','#3B82F6','#EF4444','#06B6D4'],
}

export const fonts = {
  sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono', 'Fira Code', monospace",
}

export const radius = {
  xs:   '7px',
  sm:   '10px',
  md:   '14px',
  lg:   '20px',
  xl:   '24px',
  pill: '9999px',
}

export const shadow = {
  card:   '0 10px 40px rgba(15,23,42,0.06)',
  hover:  '0 20px 60px rgba(15,23,42,0.10)',
  brand:  '0 8px 32px rgba(79,70,229,0.22)',
  sm:     '0 2px 8px rgba(15,23,42,0.06)',
  md:     '0 4px 16px rgba(15,23,42,0.08)',
  inner:  'inset 0 1px 0 rgba(255,255,255,0.8)',
}
