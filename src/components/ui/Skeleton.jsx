export function Skeleton({ width = '100%', height = 16, radius = 8, style }) {
  return (
    <div style={{
      width, height,
      borderRadius: radius,
      background: 'linear-gradient(90deg,#F1F3F7 25%,#E8EAED 50%,#F1F3F7 75%)',
      backgroundSize: '200% auto',
      animation: 'shimmer 1.5s linear infinite',
      ...style,
    }} />
  )
}

export function SkeletonCard({ lines = 3 }) {
  return (
    <div style={{ background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 20, padding: 24 }}>
      <Skeleton height={18} width="60%" radius={6} style={{ marginBottom: 12 }} />
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} height={13} width={i === lines - 1 ? '40%' : '100%'} radius={5} style={{ marginBottom: 8 }} />
      ))}
    </div>
  )
}

export function SkeletonStatCard() {
  return (
    <div style={{ background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 20, padding: '20px 24px' }}>
      <Skeleton height={12} width="50%" radius={5} style={{ marginBottom: 16 }} />
      <Skeleton height={32} width="60%" radius={8} style={{ marginBottom: 8 }} />
      <Skeleton height={12} width="40%" radius={5} />
    </div>
  )
}

export function SkeletonTable({ rows = 5 }) {
  return (
    <div style={{ background: '#FFFFFF', border: '1px solid #E8EAED', borderRadius: 20, overflow: 'hidden' }}>
      <div style={{ padding: '12px 16px', borderBottom: '1px solid #E8EAED', background: '#F7F8FA', display: 'flex', gap: 24 }}>
        {[40,20,20,20].map((w, i) => (
          <Skeleton key={i} height={10} width={`${w}%`} radius={4} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} style={{ padding: '14px 16px', borderBottom: i < rows - 1 ? '1px solid #F1F3F7' : 'none', display: 'flex', gap: 24 }}>
          {[40,20,20,20].map((w, j) => (
            <Skeleton key={j} height={12} width={`${w}%`} radius={4} />
          ))}
        </div>
      ))}
    </div>
  )
}

export default Skeleton
