import { InboxIcon } from 'lucide-react'

export function Empty({ icon: Icon = InboxIcon, title = 'Nothing here yet', description, action, style }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', textAlign: 'center',
      padding: '64px 24px',
      background: '#FFFFFF', border: '1px dashed #E8EAED',
      borderRadius: 20, ...style,
    }}>
      <div style={{
        width: 56, height: 56, borderRadius: 16,
        background: 'rgba(79,70,229,0.07)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#4F46E5', marginBottom: 16,
      }}>
        <Icon size={24} />
      </div>
      <p style={{ fontSize: 15, fontWeight: 600, color: '#0F172A', marginBottom: 6 }}>{title}</p>
      {description && (
        <p style={{ fontSize: 13.5, color: '#94A3B8', maxWidth: 320, lineHeight: 1.6, marginBottom: action ? 20 : 0 }}>
          {description}
        </p>
      )}
      {action}
    </div>
  )
}

export default Empty
