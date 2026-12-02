import {
  IconAlertOctagon,
  IconAlertTriangle,
  IconCheckCircle,
  IconCircle,
  IconMinusCircle,
} from '@/components/icons';
import { getReadinessStatusMeta, type TaxonomyReadinessStatus } from '@/lib/taxonomy';
import './workbench.css';

export interface StatusPillProps {
  status: TaxonomyReadinessStatus;
  compact?: boolean;
  className?: string;
}

function StatusIcon({ status, size }: { status: TaxonomyReadinessStatus; size: number }) {
  switch (status) {
    case 'evidence_recorded':
      return <IconCheckCircle size={size} />;
    case 'gap_identified':
      return <IconAlertTriangle size={size} />;
    case 'drift_review_required':
      return <IconAlertOctagon size={size} />;
    case 'not_applicable_documented':
      return <IconMinusCircle size={size} />;
    case 'not_assessed':
      return <IconCircle size={size} />;
  }
}

export function StatusPill({ status, compact = false, className }: StatusPillProps) {
  const meta = getReadinessStatusMeta(status);
  const classes = [
    'status-pill',
    `status-pill--${status}`,
    compact ? 'status-pill--compact' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes} title={meta.description}>
      <StatusIcon status={status} size={compact ? 12 : 14} />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}
