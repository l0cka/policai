import type { Metadata } from 'next';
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
import { jurisdictionRailStyle } from '@/lib/jurisdiction-accent';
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

function EvidenceLabel({ development }: { development: Development }) {
  const label = weeklyEvidenceLabel(development);
  const direct = label === 'Direct source change';
  return (
    <span
      className={cn(
        'inline-flex rounded-[var(--radius-control)] border px-2 py-0.5 label',
        direct
          ? 'border-[var(--trust)]/30 bg-[var(--status-active-bg)] text-[var(--trust)]'
          : 'border-[var(--caution)]/30 bg-[var(--status-proposed-bg)] text-[var(--caution)]',
      )}
    >
      {label}
    </span>
  );
}

function DevelopmentRow({ development }: { development: Development }) {
  return (
    <article
      style={jurisdictionRailStyle(development.jurisdiction)}
      className="ink-rail grid gap-1.5 border-b border-[var(--rule-hair)] py-3.5 pl-3 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-3 sm:py-4"
    >
      <time dateTime={new Date(development.detectedAt).toISOString()} className="label font-medium text-muted-foreground tabular">
        {auDate(new Date(development.detectedAt), {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'Australia/Sydney',
        })}
      </time>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <EvidenceLabel development={development} />
          <span className="text-xs text-muted-foreground">
            {getJurisdictionName(development.jurisdiction)} ·{' '}
            {development.sourceName}
          </span>
        </div>
        <a
          href={development.url}
          target="_blank"
          rel="noopener noreferrer"
          className="group mt-1.5 inline-flex items-start gap-1.5 record-title text-foreground transition-colors hover:text-primary"
        >
          {development.title}
          <ArrowUpRight className="mt-1 h-3.5 w-3.5 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
        </a>
        {development.summary ? (
          <p className="mt-1 line-clamp-2 text-sm leading-6 text-muted-foreground sm:line-clamp-none">
            {development.summary}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
          <span
            className={cn(
              'flex items-center gap-1.5',
              development.verification.status === 'verified'
                ? 'text-[var(--trust)]'
                : 'text-[var(--caution)]',
            )}
          >
            {development.verification.status === 'verified'
              ? 'Verified against the linked official source'
              : 'Needs review'}
          </span>
          {development.relatedPolicyId ? (
            <Link
              href={`/policies/${development.relatedPolicyId}`}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Detail page
            </Link>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function UpcomingRow({ item }: { item: UpcomingDate }) {
  return (
    <article
      style={jurisdictionRailStyle(item.jurisdiction)}
      className="ink-rail grid gap-1.5 border-b border-[var(--rule-hair)] py-3.5 pl-3 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-3 sm:py-4"
    >
      <div className="label font-medium text-muted-foreground tabular">
        <CalendarClock className="mb-1 h-3.5 w-3.5 text-primary" />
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
        {item.precision !== 'day' ? <p className="mt-1 normal-case tracking-normal">Exact day not recorded</p> : null}
      </div>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">
          {item.label} ·{' '}
          {getJurisdictionName(item.jurisdiction)} ·{' '}
          {getPolicyTypeName(item.type)} ·{' '}
          {getPolicyStatusName(item.status)}
        </p>
        <a
          href={item.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="group mt-1 inline-flex items-start gap-1.5 record-title text-foreground transition-colors hover:text-primary"
        >
          {item.policyTitle}
          <ArrowUpRight className="mt-1 h-3.5 w-3.5 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
        </a>
        <div className="mt-1.5 text-xs sm:mt-2">
          <Link
            href={`/policies/${item.policyId}`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Detail page
          </Link>
        </div>
      </div>
    </article>
  );
}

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
    <div className="container mx-auto px-4 py-7 sm:px-6 lg:px-8">
      <PageIntro
        title="This week"
        eyebrow="Updates · this week"
        description="Verified developments from the latest collected week, and dates to watch in the register. Every entry links to its source."
      />
      <div className="reveal">
        <nav
          aria-label="On this page"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-[var(--rule-hair)] py-2.5 text-sm"
        >
          <a href="#verified" className="font-medium text-primary underline underline-offset-4 hover:no-underline">
            {verifiedCount} verified
          </a>
          <a href="#legislation" className="font-medium text-primary underline underline-offset-4 hover:no-underline">
            {stages.length} legislative {stages.length === 1 ? 'stage' : 'stages'}
          </a>
          <a href="#coming-up" className="font-medium text-primary underline underline-offset-4 hover:no-underline">
            {upcomingCount} coming up
          </a>
        </nav>
        <p className="mt-2.5 flex flex-wrap gap-x-4 label text-muted-foreground tabular">
          {lastCollected ? <span>Last collected {lastCollected}</span> : null}
          {lastHealthy ? <span>Last fully healthy {lastHealthy}</span> : null}
        </p>
        {stale && window ? (
          <p
            role="status"
            className="mt-4 rounded-[var(--radius-control)] border border-[var(--rule-hair)] border-l-[3px] border-l-[var(--caution)] bg-card px-4 py-3 text-sm leading-6 text-foreground"
          >
            The latest {meta.lastUsableAt ? 'usable collection' : 'collection'} is from {dateLabel(window.end)}. This is a historical snapshot, not current weekly coverage.{' '}
            <Link href="/status" className="font-medium text-primary underline underline-offset-4 hover:no-underline">
              Check source status
            </Link>
            .
          </p>
        ) : null}
      </div>

      <section id="verified" className="mt-7 scroll-mt-20 sm:mt-9">
        <h2 className="flex items-center gap-2 border-t-2 border-[var(--rule-heavy)] border-b border-b-[var(--rule-hair)] py-2.5 label-caps font-medium text-foreground">
          Verified developments{' '}
          <span className="rounded-[var(--radius-control)] bg-muted px-1.5 py-0.5 font-mono text-muted-foreground normal-case tracking-normal tabular">
            {verifiedCount}
          </span>
        </h2>
        <p className="mt-2.5 max-w-3xl text-xs leading-5 text-muted-foreground">
          {window ? `Detected ${dateLabel(window.start)} – ${dateLabel(window.end)}. ` : 'No usable collection timestamp is available. '}
          Editorially verified entries only. A detection date is not the date the instrument changed.
        </p>
        {weeklyDevelopments.length > 0 ? (
          <div className="mt-2">
            {weeklyDevelopments.map((development) => (
              <DevelopmentRow
                key={development.id}
                development={development}
              />
            ))}
          </div>
        ) : (
          <div>
            <div className="border-b border-[var(--rule-hair)] py-6">
              <p className="text-sm font-medium text-foreground">{window ? 'No verified developments in this window' : 'Weekly coverage unavailable'}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Detections appear here once an editor has verified them. Unverified leads stay in the{' '}
                <Link href="/developments" className="text-primary underline underline-offset-4 hover:no-underline">
                  developments feed
                </Link>
                .
              </p>
            </div>
            {recentBefore.length > 0 ? (
              <div className="mt-6">
                <h3 className="label-caps font-medium text-muted-foreground">
                  Most recent verified, before this window
                </h3>
                {recentBefore.map((development) => (
                  <DevelopmentRow key={development.id} development={development} />
                ))}
              </div>
            ) : null}
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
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

      <section id="legislation" className="mt-8 scroll-mt-20 sm:mt-10">
        <h2 className="flex items-center gap-2 border-t-2 border-[var(--rule-heavy)] border-b border-b-[var(--rule-hair)] py-2.5 label-caps font-medium text-foreground">
          In Parliament and on the register{' '}
          <span className="rounded-[var(--radius-control)] bg-muted px-1.5 py-0.5 font-mono text-muted-foreground normal-case tracking-normal tabular">
            {stages.length}
          </span>
        </h2>
        <p className="mt-2.5 max-w-3xl text-xs leading-5 text-muted-foreground">
          {window ? `Stages dated ${dateLabel(window.start)} – ${dateLabel(window.end)}` : 'Stages'} for the bills, Acts
          and instruments in the register, each read from its official source and approved by an editor. Dated by the
          stage, not by when it was found.
        </p>
        {stages.length > 0 ? (
          <div className="mt-2">
            {stages.map((entry) => (
              <EntryRow key={`${entry.record.id}-${entry.date}-${entry.label}`} entry={entry} />
            ))}
          </div>
        ) : (
          <p className="border-b border-[var(--rule-hair)] py-6 text-sm text-muted-foreground">
            No tracked bill, Act or instrument moved in this window. Every one is on the{' '}
            <Link href="/legislation" className="text-primary underline underline-offset-4 hover:no-underline">
              legislation page
            </Link>
            .
          </p>
        )}
      </section>

      <section id="coming-up" className="mt-8 scroll-mt-20 sm:mt-10">
        <h2 className="flex items-center gap-2 border-t-2 border-[var(--rule-heavy)] border-b border-b-[var(--rule-hair)] py-2.5 label-caps font-medium text-foreground">
          Coming up{' '}
          <span className="rounded-[var(--radius-control)] bg-muted px-1.5 py-0.5 font-mono text-muted-foreground normal-case tracking-normal tabular">
            {upcomingCount}
          </span>
        </h2>
        <p className="mt-2.5 max-w-3xl text-sm leading-6 text-muted-foreground">
          From today, {dateLabel(now.getTime())} (Sydney): commencement dates
          and deadlines (consultation closing, compliance due and scheduled
          review dates) recorded for verified proposed, active or amended
          instruments. Month- and year-only dates remain approximate; an exact
          day is not implied. Check the linked source before acting.
        </p>
        {upcoming.length > 0 ? (
          <div className="mt-2">
            {upcoming.map((item) => (
              <UpcomingRow
                key={`${item.policyId}-${item.dateType}-${item.date}`}
                item={item}
              />
            ))}
          </div>
        ) : (
          <div className="border-b border-[var(--rule-hair)] py-10 text-center">
            <p className="text-sm font-medium text-foreground">
              No upcoming dates in the register
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              When a tracked instrument records a future commencement date or
              deadline, it appears here.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
