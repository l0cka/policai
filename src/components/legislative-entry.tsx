import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { jurisdictionAccent } from '@/lib/jurisdiction-accent';
import type { DatedEntry } from '@/lib/legislation/overview';
import { precisionDateTime } from '@/lib/this-week';
import { getJurisdictionName, getPolicyTypeName } from '@/types';

export function EntryDate({ entry }: { entry: DatedEntry }) {
  return (
    <time
      dateTime={precisionDateTime(entry.date, entry.precision)}
      className="text-xs tabular-nums text-muted-foreground"
    >
      {formatPolicyDate({ type: 'published', date: entry.date, precision: entry.precision }, { short: true })}
    </time>
  );
}

export function RecordLink({ entry }: { entry: Pick<DatedEntry, 'record'> }) {
  return (
    <Link
      href={`/policies/${entry.record.id}`}
      className="block text-[0.8125rem] font-medium leading-5 text-foreground hover:text-primary"
    >
      {entry.record.title}
    </Link>
  );
}

export function SourceLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-0.5 text-primary hover:underline"
    >
      Source
      <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
    </a>
  );
}

export function EntryDetail({ detail }: { detail: string }) {
  return (
    <span title={detail} className="max-lg:line-clamp-2 lg:min-w-0 lg:truncate">
      {detail}
    </span>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-[22px] w-fit items-center whitespace-nowrap rounded-full border border-border px-2 text-xs text-muted-foreground">
      {children}
    </span>
  );
}

export function LegislativeRow({
  entry,
  chip,
  children,
}: {
  entry: DatedEntry;
  chip: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="grid min-h-11 grid-cols-[0.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-[var(--rule-hair)] px-4 py-2 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5 lg:grid-cols-[0.5rem_minmax(0,1fr)_auto_8rem_6rem]">
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full"
        style={{ background: jurisdictionAccent(entry.record.jurisdiction) }}
      />
      <div className="min-w-0">
        <RecordLink entry={entry} />
        <div className="flex flex-wrap items-center gap-x-1.5 text-xs leading-5 text-muted-foreground lg:flex-nowrap lg:whitespace-nowrap">{children}</div>
      </div>
      <span className="col-start-2 row-start-2 flex flex-wrap items-center gap-2 lg:col-start-auto lg:row-start-auto">
        {chip}
        <span className="text-xs text-muted-foreground lg:hidden">{getJurisdictionName(entry.record.jurisdiction)}</span>
      </span>
      <span className="hidden truncate text-xs text-muted-foreground lg:block">
        {getJurisdictionName(entry.record.jurisdiction)}
      </span>
      <span className="col-start-3 row-start-1 self-start pt-0.5 text-right lg:col-start-auto lg:row-start-auto lg:self-center lg:pt-0">
        <EntryDate entry={entry} />
      </span>
    </article>
  );
}

export function EntryRow({ entry }: { entry: DatedEntry }) {
  return (
    <LegislativeRow entry={entry} chip={<Chip>{getPolicyTypeName(entry.record.type)}</Chip>}>
      <span>{entry.label}</span>
      {entry.detail ? (
        <>
          <span aria-hidden="true">·</span>
          <EntryDetail detail={entry.detail} />
        </>
      ) : null}
      <span aria-hidden="true">·</span>
      <SourceLink href={entry.sourceUrl} />
    </LegislativeRow>
  );
}
