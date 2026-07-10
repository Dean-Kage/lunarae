const VARIANTS = {
  success:  { bg: 'rgba(16,185,129,0.1)',   text: '#059669',  dot: '#10B981' },
  warning:  { bg: 'rgba(245,158,11,0.1)',   text: '#B45309',  dot: '#F59E0B' },
  danger:   { bg: 'rgba(239,68,68,0.1)',    text: '#DC2626',  dot: '#EF4444' },
  info:     { bg: 'rgba(59,130,246,0.1)',   text: '#1D4ED8',  dot: '#3B82F6' },
  neutral:  { bg: '#F1F3F7',                text: '#64748B',  dot: '#94A3B8' },
  brand:    { bg: 'rgba(79,70,229,0.08)',   text: '#4F46E5',  dot: '#7C3AED' },
  purple:   { bg: 'rgba(124,58,237,0.08)',  text: '#7C3AED',  dot: '#7C3AED' },
  orange:   { bg: 'rgba(249,115,22,0.1)',   text: '#EA580C',  dot: '#F97316' },
}

export function Badge({ variant = 'neutral', dot, children, style }) {
  const v = VARIANTS[variant] || VARIANTS.neutral
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 9px', borderRadius: 999,
      fontSize: 11.5, fontWeight: 600, letterSpacing: '0.01em',
      background: v.bg, color: v.text,
      whiteSpace: 'nowrap',
      ...style,
    }}>
      {dot && (
        <span style={{ width: 5, height: 5, borderRadius: '50%', background: v.dot, flexShrink: 0 }} />
      )}
      {children}
    </span>
  )
}

/* Convenience wrappers for common status values */
export function StatusBadge({ status }) {
  const map = {
    approved:       { variant: 'success',  label: 'Approved'         },
    auto_approved:  { variant: 'success',  label: 'Auto-Approved'    },
    rejected:       { variant: 'danger',   label: 'Rejected'         },
    pending_review: { variant: 'warning',  label: 'Pending Review'   },
    pending_warning:{ variant: 'warning',  label: 'Warning'          },
    active:         { variant: 'success',  label: 'Active'           },
    inactive:       { variant: 'neutral',  label: 'Inactive'         },
    paid:           { variant: 'success',  label: 'Paid'             },
    pending:        { variant: 'warning',  label: 'Pending'          },
    failed:         { variant: 'danger',   label: 'Failed'           },
    draft:          { variant: 'neutral',  label: 'Draft'            },
    generated:      { variant: 'brand',    label: 'Generated'        },
    processing:     { variant: 'info',     label: 'Processing'       },
  }
  const cfg = map[status] || { variant: 'neutral', label: status }
  return <Badge variant={cfg.variant} dot>{cfg.label}</Badge>
}

export default Badge
