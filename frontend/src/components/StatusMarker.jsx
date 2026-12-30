const TONE_MAP = {
  verified: {
    border: 'border-verified',
    text: 'text-verified',
  },
  needs_review: {
    border: 'border-warning',
    text: 'text-warning',
  },
  warning: {
    border: 'border-warning',
    text: 'text-warning',
  },
  uncertain: {
    border: 'border-warning',
    text: 'text-warning',
  },
  duplicate: {
    border: 'border-light-error',
    text: 'text-light-error',
  },
  error: {
    border: 'border-light-error',
    text: 'text-light-error',
  },
  corrected: {
    border: 'border-light-primary',
    text: 'text-light-on-surface',
  },
  pending: {
    border: 'border-light-outline',
    text: 'text-light-on-surface-variant',
  },
}

export function StatusMarker({
  tone = 'pending',
  label,
  detail,
  compact = false,
  className = '',
}) {
  const styles = TONE_MAP[tone] || TONE_MAP.pending

  if (compact) {
    return (
      <span
        className={`border-l-2 ${styles.border} pl-gutter-xs font-label text-label-sm ${styles.text} whitespace-nowrap shrink-0 ${className}`}
      >
        {label}
      </span>
    )
  }

  return (
    <div className={`border-l-2 ${styles.border} pl-gutter-sm flex flex-col ${className}`}>
      <span className={`font-label text-label-sm ${styles.text} whitespace-nowrap`}>
        {label}
      </span>
      {detail ? (
        <span className="font-body text-body-md text-light-on-surface-variant">{detail}</span>
      ) : null}
    </div>
  )
}
