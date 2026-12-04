import type { CSSProperties } from 'react';
import type { RadarRow } from '../lib/radar-data';
import { STREAMS } from '../lib/radar-state';
import { safeHref } from '../lib/deadline-data';
import { sydneyShortDate } from '../lib/au-date';
import { ArrowUpRight } from './icons';

type SignalRowItem = Pick<
  RadarRow,
  'id' | 'title' | 'url' | 'blurb' | 'excerpt' | 'stream' | 'opportunity_reason' | 'published_at' | 'created_at' | 'source_name'
>;

const OPPORTUNITY_FALLBACK = 'Potential opportunity; check eligibility and closing dates at the source.';

export function SignalRow({
  item,
  opportunity = false,
  markOpportunity = true,
}: {
  item: SignalRowItem;
  opportunity?: boolean;
  markOpportunity?: boolean;
}) {
  const href = safeHref(item.url);
  const stream = item.stream && Object.prototype.hasOwnProperty.call(STREAMS, item.stream) ? item.stream : null;
  const stamp = item.published_at ?? item.created_at;
  const summary = opportunity ? (item.opportunity_reason ?? OPPORTUNITY_FALLBACK) : (item.blurb ?? item.excerpt);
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
