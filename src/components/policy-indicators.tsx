import { CheckCircle2 } from 'lucide-react';
import { getPolicyStatusName, type Policy } from '@/types';
import { sydneyCalendarDate } from '@/lib/calendar-date';
import { cn } from '@/lib/utils';

export function isInEffectActive(status: Policy['status'], dates: Policy['dates'] = []): boolean {
  return status === 'active' && !isNotYetEffective(status, dates);
}

function isNotYetEffective(status: Policy['status'], dates: Policy['dates']): boolean {
  const today = sydneyCalendarDate(new Date());
  const commencementDates = dates.filter(({ type }) => type === 'effective' || type === 'commenced');
  return (status === 'active' || status === 'amended') && commencementDates.length > 0 && commencementDates.every(({ date, precision }) => {
    const length = precision === 'year' ? 4 : precision === 'month' ? 7 : 10;
    const value = date instanceof Date ? date.toISOString() : date;
    return value.slice(0, length) > today.slice(0, length);
  });
}

export function StatusDot({ status, dates = [] }: { status: Policy['status']; dates?: Policy['dates'] }) {
  const pending = status === 'proposed' || isNotYetEffective(status, dates);
  const live = status === 'active' || status === 'amended';
  return (
    <span
      role="img"
      aria-label={`${getPolicyStatusName(status)}${isNotYetEffective(status, dates) ? ', not yet in effect' : ''}`}
      title={getPolicyStatusName(status)}
      className={cn(
        'block h-2.5 w-2.5 shrink-0 rounded-full border-2',
        pending
          ? 'border-dashed border-[var(--status-proposed)]'
          : live
            ? status === 'amended'
              ? 'border-[var(--status-amended)] bg-[var(--status-amended)]'
              : 'border-[var(--status-active)] bg-[var(--status-active)]'
            : 'border-[var(--status-repealed)]',
      )}
    />
  );
}

/** Names the status in words where it is not plainly active, for rows with no status key. */
export function StatusException({ status, dates = [] }: { status: Policy['status']; dates?: Policy['dates'] }) {
  const pending = status === 'proposed' || isNotYetEffective(status, dates);
  if (status === 'active' && !pending) return null;
  return (
    <span aria-hidden="true" className={cn('font-medium', pending ? 'text-[var(--status-proposed)]' : 'text-foreground')}>
      {isNotYetEffective(status, dates) ? 'Not yet in effect' : getPolicyStatusName(status)}
    </span>
  );
}

export function StatusPill({ status, dates = [] }: { status: Policy['status']; dates?: Policy['dates'] }) {
  const notYetEffective = isNotYetEffective(status, dates);
  const tone =
    notYetEffective
      ? 'border-[var(--caution)]/30 bg-[var(--status-proposed-bg)] text-[var(--status-proposed)]'
      : status === 'active'
        ? 'border-[var(--trust)]/30 bg-[var(--status-active-bg)] text-[var(--status-active)]'
        : status === 'proposed'
          ? 'border-[var(--caution)]/30 bg-[var(--status-proposed-bg)] text-[var(--status-proposed)]'
          : status === 'amended'
            ? 'border-primary/30 bg-[var(--status-amended-bg)] text-[var(--status-amended)]'
            : 'border-[var(--rule-hair)] bg-[var(--status-repealed-bg)] text-[var(--status-repealed)]';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium',
        tone,
      )}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      {getPolicyStatusName(status)}
      {notYetEffective ? (
        <>
          <span aria-hidden="true" className="opacity-50">·</span>
          <span className="font-normal">Not yet in effect</span>
        </>
      ) : null}
    </span>
  );
}

export function SourceState({
  verification,
}: {
  verification: Pick<Policy['verification'], 'status'>;
}) {
  const verified = verification.status === 'verified';
  const reviewDue = verification.status === 'stale';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs',
        verified ? 'text-[var(--trust)]' : 'text-[var(--caution)]',
      )}
    >
      <CheckCircle2 className="h-4 w-4" strokeWidth={1.8} />
      <span className="text-muted-foreground">
        {verified ? 'Verified source' : reviewDue ? 'Review due' : 'Needs review'}
      </span>
    </span>
  );
}
