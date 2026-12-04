import type { Metadata } from 'next';
import { PolicyBrowser } from '@/components/policy-browser';
import { UpcomingDeadlinesRail } from '@/components/upcoming-deadlines-rail';
import { sydneyCalendarDate } from '@/lib/calendar-date';
import { getArticles, getPolicies } from '@/lib/data-service';
import { toRegisterPolicy } from '@/lib/policy-register';
import {
  deadlinesDueSoon,
  selectUpcomingPolicyDates,
  splitUpcomingDeadlines,
  weekWindowEndingAt,
} from '@/lib/this-week';
import {
  pageAlternates,
  pageSocialMeta,
  SITE_DESCRIPTION,
  SITE_TITLE,
} from '@/lib/site-seo';

export const revalidate = 3600;

export const metadata: Metadata = {
  alternates: pageAlternates('/'),
  ...pageSocialMeta({
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    path: '/',
  }),
};

export default async function HomePage() {
  const [policies, articles] = await Promise.all([getPolicies(), getArticles()]);

  // Coming up is measured from the Sydney calendar day of this render; the page
  // is prerendered at build time, which runs on every push to main and nightly
  // at 00:05 Sydney, so a countdown is at most a day behind. Deadlines get
  // their own rail; commencements stay in Coming up, so no date shows twice.
  const renderedAt = new Date();
  const today = sydneyCalendarDate(renderedAt);
  const { deadlines, other: upcomingDates } = splitUpcomingDeadlines(
    selectUpcomingPolicyDates(policies, weekWindowEndingAt(renderedAt)!),
  );

  const latest = articles.find((article) => article.status === 'published');

  return (
    <PolicyBrowser
      policies={policies.map(toRegisterPolicy)}
      upcomingDates={upcomingDates}
      latestAnalysis={latest ? { slug: latest.slug, title: latest.title, publishedAt: latest.publishedAt } : null}
      deadlinesRail={<UpcomingDeadlinesRail items={deadlines} today={today} />}
      dueSoon={deadlinesDueSoon(deadlines, today)}
      today={today}
    />
  );
}
