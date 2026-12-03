import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { formatPolicyDate } from '@/lib/format-policy-date';
import {
  precisionDateTime,
  upcomingDateCountdown,
  type UpcomingPolicyDate,
} from '@/lib/this-week';
import { getJurisdictionName } from '@/types';

import { cn } from '@/lib/utils';

function isUrgentCountdown(countdown: string | null): boolean {
  if (!countdown) return false;
  if (countdown === 'today' || countdown === 'tomorrow') return true;
  const match = countdown.match(/^in (\d+) days?$/);
  return match !== null && Number(match[1]) <= 14;
}

export function UpcomingDeadlinesRail({
  items,
  today,
  limit = 5,
}: {
  items: readonly UpcomingPolicyDate[];
  today: string;
  limit?: number;
}) {
  const shown = items.slice(0, limit);

  return (
    <section
      aria-labelledby="upcoming-deadlines-heading"
      className="border-t border-[var(--rule-hair)] pt-5"
    >
      <h2 id="upcoming-deadlines-heading" className="text-[0.8125rem] font-semibold text-foreground">
        Upcoming deadlines
      </h2>
      {shown.length > 0 ? (
        <ul className="mt-3 divide-y divide-[var(--rule-hair)]">
          {shown.map((item) => {
            const countdown = upcomingDateCountdown(item, today);
            const urgent = isUrgentCountdown(countdown);
            return (
              <li
                key={`${item.policyId}-${item.dateType}-${item.date}`}
                className="py-2.5 first:pt-0 last:pb-0"
              >
                <p
                  className={cn(
                    'text-xs tabular-nums',
                    urgent ? 'font-medium text-[var(--caution)]' : 'text-muted-foreground',
                  )}
                >
                  {item.label} ·{' '}
                  <time dateTime={precisionDateTime(item.date, item.precision)}>
                    {formatPolicyDate({
                      type: item.dateType,
                      date: item.date,
                      precision: item.precision,
                    })}
                  </time>
                  {countdown ? ` · ${countdown}` : ''}
                </p>
                <Link
                  href={`/policies/${item.policyId}`}
                  className="mt-0.5 inline-block text-[0.8125rem] font-medium leading-5 text-foreground transition-colors hover:text-primary"
                >
                  {item.policyTitle}
                </Link>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {getJurisdictionName(item.jurisdiction)}
                  {item.precision !== 'day' ? ' · exact day not recorded' : ''}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-3 rounded-md border border-dashed border-border p-3">
          <p className="text-xs font-medium text-foreground">No upcoming deadlines recorded</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Consultation closing dates, compliance dates and scheduled reviews
            appear here once an editor records them against the official
            source.
          </p>
        </div>
      )}
      <Link
        href="/this-week#coming-up"
        className="mt-2 inline-flex h-8 items-center gap-1.5 text-xs font-medium text-primary underline-offset-4 hover:underline pointer-coarse:h-11"
      >
        All deadlines on This week{' '}
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </section>
  );
}
