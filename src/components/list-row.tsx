import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ListRowAction =
  | { kind: 'link'; href: string }
  | { kind: 'external'; href: string }
  | { kind: 'button'; onClick: () => void }
  | { kind: 'disclosure'; id: string; controls: string; expanded: boolean; onToggle: () => void };

export type ReviewLabel = 'Review due' | 'Needs review' | 'Awaiting review';

export function reviewLabel(status: string): ReviewLabel | null {
  if (status === 'verified') return null;
  return status === 'stale' ? 'Review due' : 'Needs review';
}

export const DOT_TONES = {
  settled: 'border-2 border-[var(--status-active)] bg-[var(--status-active)]',
  pending: 'border-2 border-dashed border-[var(--status-proposed)]',
} as const;

export function RowDot({ label, className }: { label: string; className: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn('block h-2.5 w-2.5 shrink-0 rounded-full', className)}
    />
  );
}

export interface ListRowProps {
  id?: string;
  marker: ReactNode;
  title: string;
  action: ListRowAction;
  review: ReviewLabel | null;
  flags?: ReactNode;
  summary?: ReactNode;
  links?: ReactNode;
  kind?: ReactNode;
  place?: string;
  date: { label: string; dateTime?: string; title?: string };
  children?: ReactNode;
}

const titleClass =
  "text-[13px] font-medium leading-5 text-foreground transition-colors duration-[var(--dur-fast)] after:absolute after:inset-0 after:content-[''] group-hover/row:text-primary";

function RowTitle({ title, action }: { title: string; action: ListRowAction }) {
  if (action.kind === 'link') {
    return (
      <Link href={action.href} className={cn(titleClass, 'lg:min-w-0 lg:truncate')}>
        {title}
      </Link>
    );
  }
  if (action.kind === 'external') {
    return (
      <a
        href={action.href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(titleClass, 'lg:flex lg:min-w-0 lg:items-center lg:gap-1')}
      >
        <span className="lg:truncate">{title}</span>
        <ArrowUpRight aria-hidden="true" className="ml-1 inline h-3.5 w-3.5 shrink-0 align-[-2px] opacity-50 lg:ml-0" />
      </a>
    );
  }
  if (action.kind === 'button') {
    return (
      <button type="button" onClick={action.onClick} className={cn(titleClass, 'text-left lg:min-w-0 lg:truncate')}>
        {title}
      </button>
    );
  }
  return (
    <button
      type="button"
      id={action.id}
      aria-expanded={action.expanded}
      aria-controls={action.controls}
      onClick={action.onToggle}
      className={cn(titleClass, 'text-left lg:flex lg:min-w-0 lg:items-center lg:gap-1')}
    >
      <span className="lg:truncate">{title}</span>
      <ChevronDown
        aria-hidden="true"
        className={cn(
          'ml-1 inline h-3.5 w-3.5 shrink-0 align-[-2px] text-muted-foreground transition-transform lg:ml-0',
          !action.expanded && '-rotate-90',
        )}
      />
    </button>
  );
}

export function ListRow({
  id,
  marker,
  title,
  action,
  review,
  flags,
  summary,
  links,
  kind,
  place,
  date,
  children,
}: ListRowProps) {
  const expanded = action.kind === 'disclosure' && action.expanded;
  return (
    <article
      id={id}
      className={cn(
        'group/row scroll-mt-20 border-b border-[var(--rule-hair)] transition-colors duration-[var(--dur-fast)]',
        expanded ? 'bg-[var(--row-hover)]' : 'hover:bg-[var(--row-hover)]',
      )}
    >
      <div className="relative grid grid-cols-[0.625rem_minmax(0,auto)_minmax(0,1fr)_auto] items-start gap-x-2.5 gap-y-0.5 px-4 py-2.5 sm:px-5 md:grid-cols-[0.625rem_minmax(0,1fr)_8.125rem_5.75rem] md:gap-x-3.5 lg:min-h-11 lg:grid-cols-[0.625rem_minmax(0,5fr)_minmax(0,4fr)_8.125rem_6.25rem_5.75rem] lg:items-center lg:py-1.5">
        <span className="col-start-1 row-start-1 mt-[5px] lg:mt-0">{marker}</span>
        <div className="col-start-2 col-end-4 row-start-1 min-w-0 md:col-end-3 lg:flex lg:items-center lg:gap-2">
          <RowTitle title={title} action={action} />
          {review || flags ? (
            <span className="relative z-[1] ml-2 inline-flex flex-wrap items-center gap-2 align-[1px] lg:ml-0 lg:shrink-0 lg:flex-nowrap">
              {review ? (
                <span className="whitespace-nowrap text-xs font-medium text-[var(--caution)]">{review}</span>
              ) : null}
              {flags}
            </span>
          ) : null}
        </div>
        <div className="col-start-3 row-start-2 flex min-w-0 items-center gap-2 text-xs leading-5 text-muted-foreground md:col-start-2 lg:col-start-3 lg:row-start-1 lg:text-[13px]">
          {summary ? <span className="min-w-0 truncate">{summary}</span> : null}
          {links ? <span className="relative z-[1] flex shrink-0 items-center gap-2">{links}</span> : null}
        </div>
        <div className="col-start-2 row-start-2 flex min-w-0 gap-x-2 text-xs leading-5 text-muted-foreground md:col-start-3 md:row-span-2 md:row-start-1 md:flex-col lg:col-span-2 lg:col-start-4 lg:row-span-1 lg:grid lg:grid-cols-subgrid lg:text-[13px]">
          {kind ? <span className="min-w-0 truncate">{kind}</span> : null}
          {place ? <span className="min-w-0 truncate lg:col-start-2">{place}</span> : null}
        </div>
        <span className="col-start-4 row-start-1 whitespace-nowrap text-right text-xs leading-5 tabular-nums text-muted-foreground md:row-span-2 lg:col-start-6 lg:row-span-1 lg:text-[13px]">
          <time dateTime={date.dateTime} title={date.title}>
            {date.label}
          </time>
        </span>
      </div>
      {children}
    </article>
  );
}
