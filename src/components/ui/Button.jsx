import { forwardRef } from 'react'

const VARIANTS = {
  primary: {
    background: 'linear-gradient(135deg,#4F46E5,#7C3AED)',
    color: '#fff',
    border: 'none',
    boxShadow: '0 2px 12px rgba(79,70,229,0.25)',
  },
  secondary: {
    background: '#FFFFFF',
    color: '#0F172A',
    border: '1px solid #E8EAED',
    boxShadow: 'none',
  },
  ghost: {
    background: 'transparent',
    color: '#64748B',
    border: '1px solid #E8EAED',
    boxShadow: 'none',
  },
  danger: {
    background: 'rgba(239,68,68,0.08)',
    color: '#EF4444',
    border: '1px solid rgba(239,68,68,0.2)',
    boxShadow: 'none',
  },
  success: {
    background: 'rgba(16,185,129,0.08)',
    color: '#10B981',
    border: '1px solid rgba(16,185,129,0.2)',
    boxShadow: 'none',
  },
}

const SIZES = {
  sm:  { padding: '5px 12px',  fontSize: 12,   minHeight: 30, borderRadius: 8 },
  md:  { padding: '8px 16px',  fontSize: 13.5, minHeight: 38, borderRadius: 10 },
  lg:  { padding: '11px 22px', fontSize: 14,   minHeight: 44, borderRadius: 12 },
}

export const Button = forwardRef(function Button({
  variant = 'primary',
  size    = 'md',
  loading = false,
  icon: Icon,
  iconRight: IconRight,
  children,
  className,
  style,
  disabled,
  ...props
}, ref) {
  const v = VARIANTS[variant] || VARIANTS.primary
  const s = SIZES[size]       || SIZES.md

  const isDisabled = disabled || loading

  return (
    <button
      ref={ref}
      disabled={isDisabled}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        gap: 6, cursor: isDisabled ? 'not-allowed' : 'pointer',
        fontFamily: "'Inter',-apple-system,sans-serif",
        fontWeight: 600, transition: 'all 0.15s ease',
        opacity: isDisabled ? 0.5 : 1,
        ...v, ...s, ...style,
      }}
      onMouseEnter={e => {
        if (isDisabled) return
        if (variant === 'primary') {
          e.currentTarget.style.opacity = '0.9'
          e.currentTarget.style.transform = 'translateY(-1px)'
          e.currentTarget.style.boxShadow = '0 8px 32px rgba(79,70,229,0.22)'
        } else {
          e.currentTarget.style.background = '#F7F8FA'
          e.currentTarget.style.color = '#0F172A'
        }
      }}
      onMouseLeave={e => {
        if (isDisabled) return
        e.currentTarget.style.opacity = '1'
        e.currentTarget.style.transform = 'translateY(0)'
        e.currentTarget.style.background = v.background
        e.currentTarget.style.color = v.color
        e.currentTarget.style.boxShadow = v.boxShadow || 'none'
      }}
      {...props}
    >
      {loading ? (
        <span style={{
          width: 14, height: 14, borderRadius: '50%',
          border: '2px solid currentColor', borderTopColor: 'transparent',
          animation: 'spin 0.7s linear infinite', display: 'inline-block',
          flexShrink: 0,
        }} />
      ) : Icon ? (
        <Icon size={size === 'sm' ? 13 : 15} style={{ flexShrink: 0 }} />
      ) : null}
      {children}
      {IconRight && !loading && <IconRight size={size === 'sm' ? 13 : 15} style={{ flexShrink: 0 }} />}
    </button>
  )
})

export default Button
