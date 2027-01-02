import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, ChevronDown } from 'lucide-react';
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

const rowLinkClass = 'inline-flex items-center gap-0.5 font-medium text-primary underline-offset-4 hover:underline';

export function SourceLink({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={rowLinkClass}>
      Source
      <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
    </a>
  );
}

export function RegisterLink({ policyId }: { policyId: string }) {
  return (
    <Link href={`/policies/${policyId}`} className={rowLinkClass}>
      In register
      <ArrowRight aria-hidden="true" className="h-3 w-3" />
    </Link>
  );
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
  "text-compact font-medium leading-[1.4] max-md:text-base max-md:leading-[1.35] xl:leading-5 text-foreground transition-colors duration-[var(--dur-fast)] after:absolute after:inset-0 after:content-[''] group-hover/row:text-primary";

function TitleWithIcon({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <span className="xl:min-w-0 xl:truncate">{title}</span>
      <span aria-hidden="true" className="max-xl:hidden">
        {children}
      </span>
    </>
  );
}

function RowTitle({ title, action }: { title: string; action: ListRowAction }) {
  if (action.kind === 'link') {
    return (
      <Link href={action.href} className={cn(titleClass, 'xl:min-w-0 xl:truncate')}>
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
        className={cn(titleClass, 'xl:flex xl:min-w-0 xl:items-center xl:gap-1')}
      >
        <TitleWithIcon title={title}>
          <ArrowUpRight aria-hidden="true" className="ml-1 inline h-3.5 w-3.5 shrink-0 align-[-2px] opacity-50 xl:ml-0" />
        </TitleWithIcon>
      </a>
    );
  }
  if (action.kind === 'button') {
    return (
      <button type="button" onClick={action.onClick} className={cn(titleClass, 'text-left xl:min-w-0 xl:truncate')}>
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
      className={cn(titleClass, 'text-left xl:flex xl:min-w-0 xl:items-center xl:gap-1')}
    >
      <TitleWithIcon title={title}>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'ml-1 inline h-3.5 w-3.5 shrink-0 align-[-2px] text-muted-foreground transition-transform xl:ml-0',
            !action.expanded && '-rotate-90',
          )}
        />
      </TitleWithIcon>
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
      tabIndex={id ? -1 : undefined}
      className={cn(
        'group/row scroll-mt-20 border-b border-[var(--rule-hair)] transition-colors duration-[var(--dur-fast)]',
        expanded ? 'bg-[var(--row-hover)]' : 'hover:bg-[var(--row-hover)]',
      )}
    >
      <div className="relative grid grid-cols-[0.625rem_minmax(0,auto)_minmax(0,1fr)_auto] items-start gap-x-2.5 gap-y-0.5 px-4 py-2.5 max-md:gap-y-1 max-md:py-3 sm:px-5 md:grid-cols-[0.625rem_minmax(0,1fr)_8.75rem_5.75rem] md:gap-x-3.5 xl:min-h-11 xl:grid-cols-[0.625rem_minmax(0,5fr)_minmax(0,4fr)_8.75rem_7.5rem_5.75rem] xl:items-center xl:py-1.5">
        <span className="col-start-1 row-start-1 mt-[5px] max-md:mt-1.5 xl:mt-0">{marker}</span>
        <div className="col-start-2 col-end-[-1] row-start-1 min-w-0 text-compact leading-[1.4] md:col-end-3 xl:flex xl:items-center xl:gap-2 xl:leading-5">
          <RowTitle title={title} action={action} />
          {review || flags ? (
            <span className="relative z-[1] ml-2 inline-flex flex-wrap items-center gap-2 align-[1px] xl:ml-0 xl:shrink-0 xl:flex-nowrap">
              {review ? (
                <span className="whitespace-nowrap text-xs font-medium text-[var(--caution)]">{review}</span>
              ) : null}
              {flags}
            </span>
          ) : null}
        </div>
        <div className="col-start-2 col-end-[-1] row-start-3 flex min-w-0 items-center gap-2 text-xs leading-5 text-muted-foreground max-md:contents md:col-end-3 md:row-start-2 xl:col-end-4 xl:col-start-3 xl:row-start-1 xl:text-compact">
          {summary ? <span className="col-start-2 col-end-[-1] row-start-3 min-w-0 max-md:line-clamp-2 max-md:text-sm max-md:leading-[1.45] md:truncate">{summary}</span> : null}
          {links ? <span className="relative z-[1] col-start-4 row-start-2 flex shrink-0 items-center gap-2 max-md:-my-2.5 max-md:gap-3 max-md:*:min-h-10">{links}</span> : null}
        </div>
        <div className={cn("col-start-2 row-start-2 flex min-w-0 gap-x-2 text-xs leading-5 text-muted-foreground md:col-start-3 md:row-span-2 md:row-start-1 md:flex-col xl:col-span-2 xl:col-start-4 xl:row-span-1 xl:grid xl:grid-cols-subgrid xl:items-center xl:text-compact", !place && 'max-md:hidden')}>
          {kind ? <span className="min-w-0 truncate max-md:hidden">{kind}</span> : null}
          {place ? <span className="min-w-0 truncate xl:col-start-2">{place}</span> : null}
        </div>
        <span className={cn(
          place ? 'col-start-3' : 'col-start-2',
          "row-start-2 whitespace-nowrap md:col-start-4 md:row-start-1 md:text-right text-xs leading-5 tabular-nums text-muted-foreground md:row-span-2 xl:col-start-6 xl:row-span-1 xl:text-compact",
        )}>
          <time dateTime={date.dateTime} title={date.title}>
            {date.label}
          </time>
        </span>
      </div>
      {children}
    </article>
  );
}
