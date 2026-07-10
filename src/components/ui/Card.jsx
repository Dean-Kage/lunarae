/* Card, CardHeader, CardBody, CardFooter */

const base = {
  background: '#FFFFFF',
  border: '1px solid #E8EAED',
  borderRadius: 20,
  boxShadow: '0 10px 40px rgba(15,23,42,0.06)',
  overflow: 'hidden',
}

export function Card({ children, style, hover, padding, onClick, ...props }) {
  const clickable = !!onClick
  return (
    <div
      onClick={onClick}
      style={{
        ...base,
        padding: padding ? (typeof padding === 'number' ? padding : 24) : 0,
        cursor: clickable ? 'pointer' : 'default',
        transition: hover || clickable ? 'box-shadow 0.2s ease, transform 0.2s ease' : undefined,
        ...style,
      }}
      onMouseEnter={hover || clickable ? e => {
        e.currentTarget.style.boxShadow = '0 20px 60px rgba(15,23,42,0.10)'
        e.currentTarget.style.transform = 'translateY(-2px)'
      } : undefined}
      onMouseLeave={hover || clickable ? e => {
        e.currentTarget.style.boxShadow = '0 10px 40px rgba(15,23,42,0.06)'
        e.currentTarget.style.transform = 'translateY(0)'
      } : undefined}
      {...props}
    >
      {children}
    </div>
  )
}

export function CardHeader({ title, subtitle, action, icon: Icon, style }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
      padding: '18px 24px 0', gap: 12, ...style,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {Icon && (
          <div style={{
            width: 34, height: 34, borderRadius: 9,
            background: 'rgba(79,70,229,0.07)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#4F46E5', flexShrink: 0,
          }}>
            <Icon size={16} />
          </div>
        )}
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: '#0F172A', letterSpacing: '-0.01em' }}>{title}</div>
          {subtitle && <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 2 }}>{subtitle}</div>}
        </div>
      </div>
      {action && <div style={{ flexShrink: 0 }}>{action}</div>}
    </div>
  )
}

export function CardBody({ children, style }) {
  return (
    <div style={{ padding: '16px 24px 24px', ...style }}>
      {children}
    </div>
  )
}

export function CardFooter({ children, style }) {
  return (
    <div style={{
      padding: '12px 24px',
      borderTop: '1px solid #E8EAED',
      ...style,
    }}>
      {children}
    </div>
  )
}

export default Card
