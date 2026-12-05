import type { CSSProperties } from 'react';
import type { RadarRow } from '../lib/radar-data';
import { STREAMS } from '../lib/radar-state';
import { countdown, daysUntil, safeHref, urgency } from '../lib/deadline-days';
import { sydneyToday } from '../lib/deadline-data';
import { formatDeadlineDate } from '../lib/deadline-model';
import { sydneyShortDate } from '../lib/au-date';
import { ArrowUpRight } from './icons';

type SignalRowItem = Pick<
  RadarRow,
  'id' | 'title' | 'url' | 'blurb' | 'excerpt' | 'stream' | 'opportunity_reason' | 'published_at' | 'created_at' | 'source_name'
> & { closing_date?: string | null };

const OPPORTUNITY_FALLBACK = 'Potential opportunity; check eligibility and closing dates at the source.';

export function SignalRow({
  item,
  opportunity = false,
  markOpportunity = true,
  today,
}: {
  item: SignalRowItem;
  opportunity?: boolean;
  markOpportunity?: boolean;
  today?: string;
}) {
  const href = safeHref(item.url);
  const stream = item.stream && Object.prototype.hasOwnProperty.call(STREAMS, item.stream) ? item.stream : null;
  const stamp = item.published_at ?? item.created_at;
  const summary = opportunity ? (item.opportunity_reason ?? OPPORTUNITY_FALLBACK) : (item.blurb ?? item.excerpt);
  const closingDate = item.closing_date ?? null;
  const closingDays = closingDate ? daysUntil(closingDate, today ?? sydneyToday()) : null;
  const showClosing = Boolean(closingDate && closingDays !== null && closingDays >= 0);
  return (
    <article
      className="item"
      data-record-id={item.id}
      style={stream ? ({ '--item-color': `var(--s-${stream})` } as CSSProperties) : undefined}
    >
      <span className="item-dot" aria-hidden="true" />
      <div className="item-head">
        <h3 className="item-heading">
          {href ? (
            <a className="item-title" href={href} target="_blank" rel="noopener noreferrer">
              {item.title}
              <ArrowUpRight />
            </a>
          ) : (
            <span className="item-title">{item.title}</span>
          )}
        </h3>
        {opportunity && markOpportunity ? <span className="item-label">Opportunity</span> : null}
        {showClosing && closingDate && closingDays !== null ? (
          <span className={`item-closing ${urgency(closingDays)}`}>
            Closes {formatDeadlineDate(closingDate, 'day', false)} · {countdown(closingDays)}
          </span>
        ) : null}
      </div>
      <div className="item-sub">
        <span className="item-source">{item.source_name}</span>
        {summary ? <span className="item-summary">{summary}</span> : null}
      </div>
      <span className="item-stream">{stream ? STREAMS[stream] : 'Unclassified'}</span>
      <time className="item-date" dateTime={new Date(stamp).toISOString()}>
        {sydneyShortDate(stamp)}
      </time>
    </article>
  );
}
