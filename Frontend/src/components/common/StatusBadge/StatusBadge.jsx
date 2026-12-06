const STATUS_VARIANT_MAP = {
  live: 'success',
  approved: 'success',
  active: 'success',
  sent: 'success',
  graded: 'success',
  submitted: 'success',
  scheduled: 'warning',
  pending: 'warning',
  changes_requested: 'warning',
  rejected: 'danger',
  paused: 'danger',
  cancelled: 'danger',
  disqualified: 'danger',
  failed: 'danger',
  completed: 'neutral',
  draft: 'neutral'
};

export function StatusBadge({
  status,
  label,
  variant,
  showDot = false,
  size = 'md',
  className = ''
}) {
  const normalized = String(status || '').trim().toLowerCase();
  const resolvedVariant = variant || STATUS_VARIANT_MAP[normalized] || 'neutral';
  const displayLabel =
    label !== undefined
      ? label
      : normalized === 'scheduled'
        ? 'Scheduled'
        : String(status || '');

  const sizeStyle =
    size === 'sm'
      ? { padding: '3px 10px', fontSize: '11px' }
      : undefined;

  return (
    <span
      className={`upskillr-status-badge status-${resolvedVariant} ${className}`.trim()}
      style={sizeStyle}
    >
      {showDot && <span className="admin-badge-dot" aria-hidden="true" />}
      <span>{displayLabel}</span>
    </span>
  );
}

export default StatusBadge;
