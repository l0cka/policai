import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { PageIntro } from '@/components/layout';
import { EntryRow } from '@/components/legislative-entry';
import { ArrowUpRight, CalendarClock } from 'lucide-react';
import {
  getCollectionMeta,
  getDevelopments,
  getPolicies,
} from '@/lib/data-service';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { jurisdictionAccent } from '@/lib/jurisdiction-accent';
import { isLegislativeRecord, stagesBetween } from '@/lib/legislation/overview';
import {
  collectionAnchor,
  precisionDateTime,
  selectRecentVerifiedBefore,
  selectUpcomingPolicyDates,
  selectWeeklyDevelopments,
  weekWindowEndingAt,
  weeklyEvidenceLabel,
} from '@/lib/this-week';
import { COLLECTION_STALE_MS } from '@/lib/collection-strip';
import {
  getJurisdictionName,
  getPolicyStatusName,
  getPolicyTypeName,
  type Development,
} from '@/types';
import type { UpcomingPolicyDate as UpcomingDate } from '@/lib/this-week';
import { cn } from '@/lib/utils';
import { pageAlternates, pageSocialMeta } from '@/lib/site-seo';
import { auDate } from '@/lib/au-date';
import { sydneyCalendarDate } from '@/lib/calendar-date';

// Prerendered. Upcoming dates count from the build's Sydney date, and the
// Worker rebuilds every night just after midnight Sydney time (worker.mjs),
// so they advance even when collection is stalled.
export const revalidate = 3600;

const THIS_WEEK_TITLE = 'This week in Australian AI policy';
const THIS_WEEK_DESCRIPTION =
  'Verified Australian AI policy developments from the latest collected week, plus upcoming compliance, consultation and commencement dates already in the register.';

export const metadata: Metadata = {
  title: THIS_WEEK_TITLE,
  description: THIS_WEEK_DESCRIPTION,
  alternates: pageAlternates('/this-week'),
  ...pageSocialMeta({
    title: THIS_WEEK_TITLE,
    description: THIS_WEEK_DESCRIPTION,
    path: '/this-week',
  }),
};

function formatTimestamp(value: string | null): string | null {
  if (!value) return null;
  return auDate(new Date(value), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Australia/Sydney',
    timeZoneName: 'short',
  });
}

const ROW =
  'grid min-h-11 grid-cols-[0.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-[var(--rule-hair)] px-4 py-2 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5 lg:grid-cols-[0.5rem_minmax(0,1fr)_auto_8rem_6.5rem]';

function JurisdictionDot({ jurisdiction }: { jurisdiction: string }) {
  return <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: jurisdictionAccent(jurisdiction) }} />;
}

function EvidenceLabel({ development }: { development: Development }) {
  const label = weeklyEvidenceLabel(development);
  const direct = label === 'Direct source change';
  return (
    <span
      className={cn(
        'col-start-2 row-start-2 inline-flex h-[22px] w-fit items-center whitespace-nowrap rounded-full border px-2 text-xs lg:col-start-auto lg:row-start-auto',
        direct
          ? 'border-[var(--trust)]/30 text-[var(--trust)]'
          : 'border-[var(--caution)]/30 text-[var(--caution)]',
      )}
    >
      {label}
    </span>
  );
}

function DevelopmentRow({ development }: { development: Development }) {
  return (
    <article className={ROW}>
      <JurisdictionDot jurisdiction={development.jurisdiction} />
      <div className="min-w-0">
        <a
          href={development.url}
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex max-w-full items-start gap-1 text-[0.8125rem] font-medium leading-5 text-foreground transition-colors hover:text-primary"
        >
          {development.title}
          <ArrowUpRight aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
        </a>
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs leading-5 text-muted-foreground xl:flex-nowrap xl:whitespace-nowrap">
          <span
            className={
              development.verification.status === 'verified'
                ? 'shrink-0 text-[var(--trust)]'
                : 'shrink-0 text-[var(--caution)]'
            }
          >
            {development.verification.status === 'verified'
              ? 'Verified against the linked official source'
              : 'Needs review'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="lg:hidden">{getJurisdictionName(development.jurisdiction)}</span>
          <span aria-hidden="true" className="lg:hidden">·</span>
          <span className="xl:shrink-0">{development.sourceName}</span>
          {development.relatedPolicyId ? (
            <>
              <span aria-hidden="true">·</span>
              <Link
                href={`/policies/${development.relatedPolicyId}`}
                className="shrink-0 font-medium text-primary underline-offset-4 hover:underline"
              >
                Detail page
              </Link>
            </>
          ) : null}
          {development.summary ? (
            <>
              <span aria-hidden="true" className="hidden xl:inline">·</span>
              <span className="line-clamp-2 basis-full whitespace-normal lg:line-clamp-1 xl:block xl:min-w-0 xl:flex-1 xl:basis-auto xl:truncate">
                {development.summary}
              </span>
            </>
          ) : null}
        </p>
      </div>
      <EvidenceLabel development={development} />
      <span className="hidden truncate text-xs text-muted-foreground lg:block">{getJurisdictionName(development.jurisdiction)}</span>
      <time dateTime={new Date(development.detectedAt).toISOString()} className="col-start-3 row-start-1 self-start pt-0.5 text-right text-xs tabular-nums text-muted-foreground lg:col-start-auto lg:row-start-auto lg:self-center lg:pt-0">
        {auDate(new Date(development.detectedAt), {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'Australia/Sydney',
        })}
      </time>
    </article>
  );
}

function UpcomingRow({ item }: { item: UpcomingDate }) {
  return (
    <article className={ROW}>
      <JurisdictionDot jurisdiction={item.jurisdiction} />
      <div className="min-w-0">
        <a
          href={item.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex max-w-full items-start gap-1 text-[0.8125rem] font-medium leading-5 text-foreground transition-colors hover:text-primary"
        >
          {item.policyTitle}
          <ArrowUpRight aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
        </a>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs leading-5 text-muted-foreground">
          <span>{getPolicyTypeName(item.type)}</span>
          <span aria-hidden="true">·</span>
          <span>{getPolicyStatusName(item.status)}</span>
          <span aria-hidden="true" className="lg:hidden">·</span>
          <span className="lg:hidden">{getJurisdictionName(item.jurisdiction)}</span>
          <span aria-hidden="true">·</span>
          <Link
            href={`/policies/${item.policyId}`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Detail page
          </Link>
        </p>
      </div>
      <span className="col-start-2 row-start-2 inline-flex h-[22px] w-fit items-center gap-1 whitespace-nowrap rounded-full border border-border px-2 text-xs text-muted-foreground lg:col-start-auto lg:row-start-auto">
        <CalendarClock aria-hidden="true" className="h-3 w-3 text-primary" />
        {item.label}
      </span>
      <span className="hidden truncate text-xs text-muted-foreground lg:block">{getJurisdictionName(item.jurisdiction)}</span>
      <span className="col-start-3 row-start-1 self-start pt-0.5 text-right text-xs tabular-nums text-muted-foreground lg:col-start-auto lg:row-start-auto lg:self-center lg:pt-0">
        <time dateTime={precisionDateTime(item.date, item.precision)}>
          {formatPolicyDate(
            {
              type: item.dateType,
              date: item.date,
              precision: item.precision,
            },
            { short: true },
          )}
        </time>
        {item.precision !== 'day' ? <span className="block">Exact day not recorded</span> : null}
      </span>
    </article>
  );
}

function SectionHead({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <div className="flex min-h-9 flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-[var(--rule-hair)] bg-muted/40 px-4 py-2 sm:px-5">
      <h2 className="flex items-baseline gap-2 text-[0.8125rem] font-medium text-foreground">
        {title}{' '}
        <span className="font-normal tabular-nums text-muted-foreground">{count}</span>
      </h2>
      <p className="max-w-[100ch] text-xs leading-5 text-muted-foreground">{children}</p>
    </div>
  );
}

const JUMP =
  'inline-flex h-8 items-center rounded-md border border-border bg-card px-2.5 text-[0.8125rem] font-medium text-foreground transition-colors hover:bg-[var(--row-hover)] pointer-coarse:h-11';

export default async function ThisWeekPage() {
  const [policies, allDevelopments, meta] = await Promise.all([
    getPolicies(),
    getDevelopments(),
    getCollectionMeta(),
  ]);

  // Retrospective coverage follows collection. Coming up uses today's date.
  const now = new Date();
  const anchor = collectionAnchor(meta);
  const window = weekWindowEndingAt(anchor);
  const weeklyDevelopments = window
    ? selectWeeklyDevelopments(allDevelopments, window)
    : [];
  const recentBefore =
    window && weeklyDevelopments.length === 0
      ? selectRecentVerifiedBefore(allDevelopments, window)
      : [];
  const sydneyDay = (stamp: number) => sydneyCalendarDate(new Date(stamp));
  const stages = window
    ? stagesBetween(policies.filter(isLegislativeRecord), sydneyDay(window.start), sydneyDay(window.end))
    : [];
  const upcoming = selectUpcomingPolicyDates(policies, weekWindowEndingAt(now)!);
  const stale = window && now.getTime() - window.end > COLLECTION_STALE_MS;
  const dateLabel = (stamp: number) => auDate(new Date(stamp), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Sydney' });

  const lastCollected = formatTimestamp(meta.lastCollectedAt);
  const lastHealthy = formatTimestamp(meta.lastHealthyAt);
  const verifiedCount = weeklyDevelopments.length;
  const upcomingCount = upcoming.length;

  return (
    <div>
      <PageIntro
        title="This week"
        meta={
          <span className="flex flex-wrap gap-x-3 tabular-nums">
            {lastCollected ? <span>Last collected {lastCollected}</span> : null}
            {lastHealthy ? <span>Last fully healthy {lastHealthy}</span> : null}
          </span>
        }
        description="Verified developments from the latest collected week, and dates to watch in the register. Every entry links to its source."
        actions={
          <nav aria-label="On this page" className="flex flex-wrap items-center gap-1.5">
            <a href="#verified" className={JUMP}>
              {verifiedCount} verified
            </a>
            <a href="#legislation" className={JUMP}>
              {stages.length} legislative {stages.length === 1 ? 'stage' : 'stages'}
            </a>
            <a href="#coming-up" className={JUMP}>
              {upcomingCount} coming up
            </a>
          </nav>
        }
      >
        {stale && window ? (
          <p
            role="status"
            className="flex flex-wrap items-center gap-x-1 border-t border-[var(--rule-hair)] bg-[var(--status-proposed-bg)] px-4 py-2 text-[0.8125rem] leading-5 text-foreground sm:px-5"
          >
            <span aria-hidden="true" className="mr-1 h-2 w-2 rounded-full bg-[var(--caution)]" />
            The latest {meta.lastUsableAt ? 'usable collection' : 'collection'} is from {dateLabel(window.end)}. This is a historical snapshot, not current weekly coverage.{' '}
            <Link href="/status" className="font-medium text-primary underline underline-offset-4 hover:no-underline">
              Check source status
            </Link>
            .
          </p>
        ) : null}
      </PageIntro>

      <section id="verified" className="scroll-mt-20">
        <SectionHead title="Verified developments" count={verifiedCount}>
          {window ? `Detected ${dateLabel(window.start)} – ${dateLabel(window.end)}. ` : 'No usable collection timestamp is available. '}
          Editorially verified entries only. A detection date is not the date the instrument changed.
        </SectionHead>
        {weeklyDevelopments.length > 0 ? (
          <div>
            {weeklyDevelopments.map((development) => (
              <DevelopmentRow
                key={development.id}
                development={development}
              />
            ))}
          </div>
        ) : (
          <div>
            <div className="border-b border-[var(--rule-hair)] px-4 py-4 sm:px-5">
              <p className="text-[0.8125rem] font-medium text-foreground">{window ? 'No verified developments in this window' : 'Weekly coverage unavailable'}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Detections appear here once an editor has verified them. Unverified leads stay in the{' '}
                <Link href="/developments" className="text-primary underline underline-offset-4 hover:no-underline">
                  developments feed
                </Link>
                .
              </p>
            </div>
            {recentBefore.length > 0 ? (
              <div>
                <h3 className="flex h-9 items-center border-b border-[var(--rule-hair)] px-4 text-xs font-medium text-muted-foreground sm:px-5">
                  Most recent verified, before this window
                </h3>
                {recentBefore.map((development) => (
                  <DevelopmentRow key={development.id} development={development} />
                ))}
              </div>
            ) : null}
          </div>
        )}
        <p className="px-4 py-3 text-xs text-muted-foreground sm:px-5">
          Full history in the{' '}
          <Link href="/developments" className="text-primary hover:underline">
            <span className="underline underline-offset-4">developments feed</span>
          </Link>
          . Subscribe with the{' '}
          <a href="/feed.xml" className="text-primary underline underline-offset-4 hover:no-underline">
            Atom feed
          </a>
          .
        </p>
      </section>

      <section id="legislation" className="scroll-mt-20">
        <SectionHead title="In Parliament and on the register" count={stages.length}>
          {window ? `Stages dated ${dateLabel(window.start)} – ${dateLabel(window.end)}` : 'Stages'} for the bills, Acts
          and instruments in the register, each read from its official source and approved by an editor. Dated by the
          stage, not by when it was found.
        </SectionHead>
        {stages.length > 0 ? (
          <div>
            {stages.map((entry) => (
              <EntryRow key={`${entry.record.id}-${entry.date}-${entry.label}`} entry={entry} />
            ))}
          </div>
        ) : (
          <p className="border-b border-[var(--rule-hair)] px-4 py-4 text-[0.8125rem] text-muted-foreground sm:px-5">
            No tracked bill, Act or instrument moved in this window. Every one is on the{' '}
            <Link href="/legislation" className="text-primary underline underline-offset-4 hover:no-underline">
              legislation page
            </Link>
            .
          </p>
        )}
      </section>

      <section id="coming-up" className="scroll-mt-20">
        <SectionHead title="Coming up" count={upcomingCount}>
          From today, {dateLabel(now.getTime())} (Sydney): commencement dates
          and deadlines (consultation closing, compliance due and scheduled
          review dates) recorded for verified proposed, active or amended
          instruments. Month- and year-only dates remain approximate; an exact
          day is not implied. Check the linked source before acting.
        </SectionHead>
        {upcoming.length > 0 ? (
          <div>
            {upcoming.map((item) => (
              <UpcomingRow
                key={`${item.policyId}-${item.dateType}-${item.date}`}
                item={item}
              />
            ))}
          </div>
        ) : (
          <div className="border-b border-[var(--rule-hair)] px-4 py-10 text-center sm:px-5">
            <p className="text-[0.8125rem] font-medium text-foreground">
              No upcoming dates in the register
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              When a tracked instrument records a future commencement date or
              deadline, it appears here.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
