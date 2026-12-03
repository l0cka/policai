import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { jurisdictionAccent } from '@/lib/jurisdiction-accent';
import { cn } from '@/lib/utils';

type FeedRowIndicator =
  | { kind: 'jurisdiction'; jurisdiction: string }
  | { kind: 'verified' }
  | { kind: 'radar' }
  | { kind: 'editorial' };

export type FeedRowBadgeTone = 'default' | 'trust' | 'caution' | 'editorial';

export interface UpdateFeedRowProps {
  id?: string;
  indicator: FeedRowIndicator;
  title: string;
  href: string;
  external?: boolean;
  meta: ReactNode;
  summary?: string;
  badge: string;
  badgeTone?: FeedRowBadgeTone;
  badgeIcon?: ReactNode;
  secondaryColumn?: string;
  dateLabel: string;
  dateTime?: string;
  dateSubtext?: string;
  dateSubtextTone?: 'muted' | 'caution';
}

const BADGE_TONES: Record<FeedRowBadgeTone, string> = {
  default: 'border-border text-muted-foreground',
  trust: 'border-[var(--trust)]/30 text-[var(--trust)]',
  caution: 'border-[var(--caution)]/30 text-[var(--status-proposed)]',
  editorial: 'border-primary/30 text-primary',
};

function RowIndicator({ indicator }: { indicator: FeedRowIndicator }) {
  if (indicator.kind === 'jurisdiction') {
    return (
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full"
        style={{ background: jurisdictionAccent(indicator.jurisdiction) }}
      />
    );
  }
  if (indicator.kind === 'verified') {
    return (
      <span
        aria-hidden="true"
        className="h-2.5 w-2.5 rounded-full border-2 border-[var(--trust)] bg-[var(--trust)]"
      />
    );
  }
  if (indicator.kind === 'radar') {
    return (
      <span
        aria-hidden="true"
        className="h-2.5 w-2.5 rounded-full border-2 border-dashed border-[var(--caution)]"
      />
    );
  }
  return <span aria-hidden="true" className="h-2 w-2 rounded-full bg-primary" />;
}

export function UpdateFeedRow({
  id,
  indicator,
  title,
  href,
  external = false,
  meta,
  summary,
  badge,
  badgeTone = 'default',
  badgeIcon,
  secondaryColumn,
  dateLabel,
  dateTime,
  dateSubtext,
  dateSubtextTone = 'muted',
}: UpdateFeedRowProps) {
  return (
    <article
      id={id}
      className="grid min-h-11 scroll-mt-20 grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-[var(--rule-hair)] px-4 py-2 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5 lg:grid-cols-[0.625rem_minmax(0,1fr)_auto_8rem_6.5rem]"
    >
      <RowIndicator indicator={indicator} />
      <div className="min-w-0">
        {external ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex max-w-full items-start gap-1 text-[0.8125rem] font-medium leading-5 text-foreground transition-colors hover:text-primary"
          >
            <span className="lg:truncate">{title}</span>
            <ArrowUpRight
              aria-hidden="true"
              className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-50 transition-opacity group-hover:opacity-100"
            />
          </a>
        ) : (
          <Link
            href={href}
            className="block text-[0.8125rem] font-medium leading-5 text-foreground transition-colors hover:text-primary lg:truncate"
          >
            {title}
          </Link>
        )}
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs leading-5 text-muted-foreground xl:flex-nowrap xl:whitespace-nowrap">
          {meta}
          {summary ? (
            <>
              <span aria-hidden="true" className="hidden xl:inline">
                ·
              </span>
              <span className="line-clamp-2 basis-full whitespace-normal lg:line-clamp-1 xl:block xl:min-w-0 xl:flex-1 xl:basis-auto xl:truncate">
                {summary}
              </span>
            </>
          ) : null}
        </p>
      </div>
      <span
        className={cn(
          'col-start-2 row-start-2 inline-flex h-[22px] w-fit items-center gap-1 whitespace-nowrap rounded-full border px-2 text-xs lg:col-start-auto lg:row-start-auto',
          BADGE_TONES[badgeTone],
        )}
      >
        {badgeIcon}
        {badge}
      </span>
      <span className="hidden truncate text-xs text-muted-foreground lg:block">
        {secondaryColumn ?? ''}
      </span>
      <span className="col-start-3 row-start-1 self-start pt-0.5 text-right text-xs tabular-nums text-muted-foreground lg:col-start-auto lg:row-start-auto lg:self-center lg:pt-0">
        <time dateTime={dateTime}>{dateLabel}</time>
        {dateSubtext ? (
          <span
            className={cn(
              'block',
              dateSubtextTone === 'caution' && 'font-medium text-[var(--caution)]',
            )}
          >
            {dateSubtext}
          </span>
        ) : null}
      </span>
    </article>
  );
}
