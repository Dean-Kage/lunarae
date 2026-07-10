export function Spinner({ size = 22, color = '#4F46E5', thickness = 2.5 }) {
  return (
    <span style={{
      display: 'inline-block',
      width: size, height: size,
      borderRadius: '50%',
      border: `${thickness}px solid #E8EAED`,
      borderTopColor: color,
      animation: 'spin 0.8s linear infinite',
      flexShrink: 0,
    }} />
  )
}

export function PageSpinner({ label = 'Loading…' }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', minHeight: 320, gap: 14,
    }}>
      <Spinner size={36} thickness={3} />
      {label && <p style={{ fontSize: 13, color: '#94A3B8' }}>{label}</p>}
    </div>
  )
}

export default Spinner
