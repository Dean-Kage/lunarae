import { TrendingUp, TrendingDown, Minus } from 'lucide-react'

export function StatCard({
  label,
  value,
  sub,
  change,        // e.g. +12.5 (positive = green, negative = red)
  changeLabel,   // e.g. "vs last month"
  icon: Icon,
  iconBg,        // e.g. 'rgba(79,70,229,0.08)'
  iconColor,     // e.g. '#4F46E5'
  accent,        // left border color
  style,
  onClick,
}) {
  const clk = !!onClick
  const chgColor = change > 0 ? '#10B981' : change < 0 ? '#EF4444' : '#94A3B8'
  const ChgIcon  = change > 0 ? TrendingUp : change < 0 ? TrendingDown : Minus

  return (
    <div
      onClick={onClick}
      style={{
        background: '#FFFFFF',
        border: '1px solid #E8EAED',
        borderRadius: 20,
        borderLeft: accent ? `3px solid ${accent}` : undefined,
        padding: '20px 24px',
        boxShadow: '0 10px 40px rgba(15,23,42,0.06)',
        display: 'flex', flexDirection: 'column', gap: 12,
        cursor: clk ? 'pointer' : 'default',
        transition: 'box-shadow 0.2s ease, transform 0.2s ease',
        ...style,
      }}
      onMouseEnter={clk ? e => {
        e.currentTarget.style.boxShadow = '0 20px 60px rgba(15,23,42,0.10)'
        e.currentTarget.style.transform = 'translateY(-2px)'
      } : undefined}
      onMouseLeave={clk ? e => {
        e.currentTarget.style.boxShadow = '0 10px 40px rgba(15,23,42,0.06)'
        e.currentTarget.style.transform = 'translateY(0)'
      } : undefined}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 12.5, fontWeight: 500, color: '#64748B', lineHeight: 1.3 }}>{label}</span>
        {Icon && (
          <div style={{
            width: 34, height: 34, borderRadius: 9, flexShrink: 0,
            background: iconBg || 'rgba(79,70,229,0.07)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: iconColor || '#4F46E5',
          }}>
            <Icon size={16} />
          </div>
        )}
      </div>

      <div>
        <div style={{ fontSize: 28, fontWeight: 700, color: '#0F172A', letterSpacing: '-0.03em', lineHeight: 1 }}>
          {value ?? '—'}
        </div>
        {sub && (
          <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 4 }}>{sub}</div>
        )}
      </div>

      {change !== undefined && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <ChgIcon size={12} style={{ color: chgColor }} />
          <span style={{ fontSize: 12, fontWeight: 600, color: chgColor }}>
            {change > 0 ? '+' : ''}{change}%
          </span>
          {changeLabel && (
            <span style={{ fontSize: 12, color: '#94A3B8' }}>{changeLabel}</span>
          )}
        </div>
      )}
    </div>
  )
}

export default StatCard
