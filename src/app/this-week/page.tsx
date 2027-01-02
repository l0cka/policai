import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { PageIntro } from '@/components/layout';
import { DOT_TONES, ListRow, RegisterLink, RowDot, SourceLink, reviewLabel } from '@/components/list-row';
import { StatusDot } from '@/components/policy-indicators';
import {
  getArticles,
  getCollectionMeta,
  getDevelopments,
  getPolicies,
} from '@/lib/data-service';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { isLegislativeRecord, stagesBetween } from '@/lib/legislation/overview';
import {
  buildWeeklyActivityStream,
  collectionAnchor,
  isUrgentCountdown,
  precisionDateTime,
  selectRecentActivityFallback,
  selectUpcomingPolicyDates,
  splitUpcomingDeadlines,
  upcomingDateCountdown,
  weekWindowEndingAt,
  type UpcomingPolicyDate,
  type WeeklyActivityItem,
} from '@/lib/this-week';
import { COLLECTION_STALE_MS } from '@/lib/collection-strip';
import { A2J_URL } from '@/lib/site-nav';
import { getJurisdictionName, getPolicyTypeName } from '@/types';
import { pageAlternates, pageSocialMeta } from '@/lib/site-seo';
import { auDate, sydneyShortDate } from '@/lib/au-date';
import { sydneyCalendarDate } from '@/lib/calendar-date';

export const revalidate = 3600;

const THIS_WEEK_TITLE = 'This week in Australian AI policy';
const THIS_WEEK_DESCRIPTION =
  'Published analysis, confirmed Australian AI policy developments and legislative stages from the latest collected week, plus upcoming deadlines and commencements in the register.';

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
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Australia/Sydney',
    timeZoneName: 'short',
  });
}

function ActivityRow({ item }: { item: WeeklyActivityItem }) {
  if (item.kind === 'article') {
    const { article } = item;
    return (
      <ListRow
        marker={<RowDot label="Published analysis" className={DOT_TONES.settled} />}
        title={article.title}
        action={{ kind: 'link', href: `/analysis/${article.slug}` }}
        review={null}
        summary={article.summary}
        kind="Analysis"
        date={{
          label: formatPolicyDate({ type: 'published', date: article.publishedAt, precision: 'day' }, { short: true }),
          dateTime: article.publishedAt,
        }}
      />
    );
  }

  if (item.kind === 'legislation') {
    const { entry } = item;
    return (
      <ListRow
        marker={<StatusDot status={entry.record.status} dates={entry.record.dates} />}
        title={entry.record.title}
        action={{ kind: 'link', href: `/policies/${entry.record.id}` }}
        review={reviewLabel(entry.record.verification.status)}
        summary={entry.detail ? `${entry.label}: ${entry.detail}` : entry.label}
        links={<SourceLink href={entry.sourceUrl} />}
        kind={getPolicyTypeName(entry.record.type)}
        place={getJurisdictionName(entry.record.jurisdiction)}
        date={{
          label: formatPolicyDate({ type: 'published', date: entry.date, precision: entry.precision }, { short: true }),
          dateTime: precisionDateTime(entry.date, entry.precision),
        }}
      />
    );
  }

  const { development } = item;
  return (
    <ListRow
      marker={<RowDot label="Confirmed development" className={DOT_TONES.settled} />}
      title={development.title}
      action={{ kind: 'external', href: development.url }}
      review={reviewLabel(development.verification.status)}
      summary={development.summary ?? development.sourceName}
      links={
        development.relatedPolicyId ? <RegisterLink policyId={development.relatedPolicyId} /> : null
      }
      kind="Development"
      place={getJurisdictionName(development.jurisdiction)}
      date={{
        label: sydneyShortDate(development.detectedAt),
        dateTime: new Date(development.detectedAt).toISOString(),
      }}
    />
  );
}

function UpcomingRow({ item, today }: { item: UpcomingPolicyDate; today: string }) {
  const countdown = upcomingDateCountdown(item, today);
  return (
    <ListRow
      marker={<StatusDot status={item.status} />}
      title={item.policyTitle}
      action={{ kind: 'link', href: `/policies/${item.policyId}` }}
      review={item.reviewDue ? 'Review due' : null}
      flags={
        item.precision !== 'day' ? (
          <span className="whitespace-nowrap text-xs text-muted-foreground">Exact day not recorded</span>
        ) : isUrgentCountdown(countdown) ? (
          <span className="whitespace-nowrap text-xs font-medium text-[var(--caution)]">{countdown}</span>
        ) : null
      }
      summary={getPolicyTypeName(item.type)}
      links={<SourceLink href={item.sourceUrl} />}
      kind={item.label}
      place={getJurisdictionName(item.jurisdiction)}
      date={{
        label: formatPolicyDate({ type: item.dateType, date: item.date, precision: item.precision }, { short: true }),
        dateTime: precisionDateTime(item.date, item.precision),
      }}
    />
  );
}

function SectionHead({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-9 flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-[var(--rule-hair)] bg-muted/40 px-4 py-2 sm:px-5">
      <h2 className="flex items-baseline gap-2 text-compact font-medium text-foreground">
        {title}{' '}
        <span className="font-normal tabular-nums text-muted-foreground">{count}</span>
      </h2>
      <p className="max-w-[100ch] text-xs leading-5 text-muted-foreground">{children}</p>
    </div>
  );
}

function SubGroupHead({ title, count }: { title: string; count: number }) {
  return (
    <h3 className="flex h-9 items-center gap-2 border-b border-[var(--rule-hair)] bg-muted/20 px-4 text-xs font-medium text-muted-foreground sm:px-5">
      <span>{title}</span>
      <span className="font-normal tabular-nums">{count}</span>
    </h3>
  );
}

const JUMP =
  'inline-flex h-8 items-center rounded-md border border-border bg-card px-2.5 text-compact font-medium text-foreground transition-colors hover:bg-[var(--row-hover)] pointer-coarse:h-11';

export default async function ThisWeekPage() {
  const [policies, allDevelopments, articles, meta] = await Promise.all([
    getPolicies(),
    getDevelopments(),
    getArticles(),
    getCollectionMeta(),
  ]);

  const now = new Date();
  const today = sydneyCalendarDate(now);
  const anchor = collectionAnchor(meta);
  const window = weekWindowEndingAt(anchor);
  const sydneyDay = (stamp: number) => sydneyCalendarDate(new Date(stamp));
  const stages = window
    ? stagesBetween(
        policies.filter(isLegislativeRecord),
        sydneyDay(window.start),
        sydneyDay(window.end),
      )
    : [];
  const activity = window
    ? buildWeeklyActivityStream({
        articles,
        developments: allDevelopments,
        stages,
        window,
      })
    : [];
  const recentFallback =
    window && activity.length === 0
      ? selectRecentActivityFallback({
          articles,
          developments: allDevelopments,
          window,
        })
      : [];
  const radarCount = allDevelopments.filter(
    (development) =>
      development.status !== 'dismissed' &&
      development.status !== 'promoted' &&
      development.verification.status !== 'verified',
  ).length;
  const upcoming = selectUpcomingPolicyDates(policies, weekWindowEndingAt(now)!);
  const { deadlines, other: commencements } = splitUpcomingDeadlines(upcoming);
  const stale = window && now.getTime() - window.end > COLLECTION_STALE_MS;
  const dateLabel = (stamp: number) =>
    auDate(new Date(stamp), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Australia/Sydney',
    });

  const lastCollected = formatTimestamp(meta.lastCollectedAt);
  const lastHealthy = formatTimestamp(meta.lastHealthyAt);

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
        description="Published analysis, confirmed developments and parliamentary stages from the latest collected week, plus upcoming dates in the register."
        actions={
          <nav aria-label="On this page" className="phone-scroller flex min-w-0 flex-wrap items-center gap-1.5 max-md:basis-[calc(100%+2rem)]">
            <a href="#activity" className={JUMP}>
              {activity.length} this week
            </a>
            <a href="#coming-up" className={JUMP}>
              {upcoming.length} coming up
            </a>
            {radarCount > 0 ? (
              <Link href="/developments?view=radar" className={JUMP}>
                {radarCount} radar {radarCount === 1 ? 'lead' : 'leads'}
              </Link>
            ) : null}
          </nav>
        }
      >
        {stale && window ? (
          <p
            role="status"
            className="flex flex-wrap items-center gap-x-1 border-t border-[var(--rule-hair)] bg-[var(--status-proposed-bg)] px-4 py-2 text-compact leading-5 text-foreground sm:px-5"
          >
            <span aria-hidden="true" className="mr-1 h-2 w-2 rounded-full max-md:hidden bg-[var(--caution)]" />
            The latest {meta.lastUsableAt ? 'usable collection' : 'collection'} is from{' '}
            {dateLabel(window.end)}. This is a historical snapshot, not current weekly coverage.{' '}
            <Link
              href="/status"
              className="font-medium text-primary underline underline-offset-4 hover:no-underline"
            >
              Check source status
            </Link>
            .
          </p>
        ) : null}
      </PageIntro>

      <section id="activity" tabIndex={-1} className="scroll-mt-20">
        <SectionHead title="This week's activity" count={activity.length}>
          {window
            ? `Covering ${dateLabel(window.start)} – ${dateLabel(window.end)} (Sydney). `
            : 'No usable collection timestamp is available. '}
          Published analysis, confirmed developments and legislative stages, newest first.
        </SectionHead>
        {activity.length > 0 ? (
          <div>
            {activity.map((item) => (
              <ActivityRow key={item.id} item={item} />
            ))}
          </div>
        ) : (
          <div>
            <div className="border-b border-[var(--rule-hair)] px-4 py-4 sm:px-5">
              <p className="text-compact font-medium text-foreground">
                {window
                  ? 'No confirmed activity in this window'
                  : 'Weekly coverage unavailable'}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Published notes and editorially confirmed updates appear here. Unconfirmed
                detections awaiting review stay on the{' '}
                <Link
                  href="/developments?view=radar"
                  className="text-primary underline underline-offset-4 hover:no-underline"
                >
                  collector radar
                </Link>
                .
              </p>
            </div>
            {recentFallback.length > 0 ? (
              <div>
                <h3 className="flex h-9 items-center border-b border-[var(--rule-hair)] bg-muted/20 px-4 text-xs font-medium text-muted-foreground sm:px-5">
                  Most recent confirmed activity, before this window
                </h3>
                {recentFallback.map((item) => (
                  <ActivityRow key={item.id} item={item} />
                ))}
              </div>
            ) : null}
          </div>
        )}
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--rule-hair)] px-4 py-3 text-xs text-muted-foreground max-md:gap-y-3 max-md:py-4 sm:px-5">
          <Link
            href="/developments"
            className="text-primary underline underline-offset-4 hover:no-underline"
          >
            All developments
          </Link>
          <Link
            href="/developments?view=radar"
            className="text-primary underline underline-offset-4 hover:no-underline"
          >
            Collector radar{radarCount > 0 ? ` (${radarCount})` : ''}
          </Link>
          <Link
            href="/legislation"
            className="text-primary underline underline-offset-4 hover:no-underline"
          >
            Legislation tracker
          </Link>
          <Link
            href="/analysis"
            className="text-primary underline underline-offset-4 hover:no-underline"
          >
            Analysis
          </Link>
          <a
            href="/feed.xml"
            className="text-primary underline underline-offset-4 hover:no-underline"
          >
            Atom feed
          </a>
        </p>
      </section>

      <section id="coming-up" tabIndex={-1} className="scroll-mt-20">
        <SectionHead title="Coming up" count={upcoming.length}>
          From today, {dateLabel(now.getTime())} (Sydney): recorded deadlines and commencement
          dates for verified proposed, active or amended instruments. Month- and year-only dates
          remain approximate.
        </SectionHead>
        {upcoming.length > 0 ? (
          <div>
            {deadlines.length > 0 ? (
              <div>
                <SubGroupHead title="Deadlines" count={deadlines.length} />
                {deadlines.map((item) => (
                  <UpcomingRow
                    key={`${item.policyId}-${item.dateType}-${item.date}`}
                    item={item}
                    today={today}
                  />
                ))}
              </div>
            ) : null}
            {commencements.length > 0 ? (
              <div>
                <SubGroupHead title="Commencements" count={commencements.length} />
                {commencements.map((item) => (
                  <UpcomingRow
                    key={`${item.policyId}-${item.dateType}-${item.date}`}
                    item={item}
                    today={today}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="border-b border-[var(--rule-hair)] px-4 py-10 text-center sm:px-5">
            <p className="text-compact font-medium text-foreground">
              No upcoming dates in the register
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              When a tracked instrument records a future commencement date or deadline, it
              appears here.
            </p>
          </div>
        )}
      </section>

      <aside
        aria-label="Companion weekly digest"
        className="border-t border-[var(--rule-hair)] bg-[var(--chrome)]/50 px-4 py-4 sm:px-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 max-w-[72ch]">
            <p className="text-compact font-medium text-foreground">
              Looking for access to justice and legal aid updates this week?
            </p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              Policai A2J tracks Australian pro bono, legal assistance, and tech-justice developments in its companion weekly digest.
            </p>
          </div>
          <a
            href={`${A2J_URL}/this-week`}
            rel="noopener noreferrer"
            className={JUMP}
          >
            Open A2J This week →
          </a>
        </div>
      </aside>
    </div>
  );
}
