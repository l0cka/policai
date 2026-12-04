import type { Metadata } from 'next';
import { pageMetadata } from '../../lib/site-meta';
import Link from 'next/link';
import { getWeeklyBrief, splitWeeklyOpportunities } from '../../lib/this-week-data';
import { isStaleSnapshot, weekWindow } from '../../lib/weekly-query';
import { ArrowRight } from '../icons';
import { DeadlineList } from '../deadlines';
import { SignalRow } from '../signal-row';
import { sydneyCalendarDate, sydneyShortDate } from '../../lib/au-date';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = pageMetadata({
  title: 'This week',
  description:
    'A rolling seven-day radar brief, potential opportunities and upcoming deadlines, linked to their sources.',
  path: '/this-week',
});

export default async function ThisWeek() {
  const now = new Date();
  const today = sydneyCalendarDate(now);
  const { anchor, opportunities, deadlines, developments, totalDevelopments } = await getWeeklyBrief(now);
  const { closingSoon, ongoing } = splitWeeklyOpportunities(opportunities.rows);
  const window = anchor ? weekWindow(anchor.getTime()) : null;
  const stale = Boolean(window && isStaleSnapshot(window.endMs, now.getTime()));
  const start = window ? new Date(window.startMs) : now;
  const end = window ? new Date(window.endMs) : now;
  return (
    <>
      <header className="page-bar">
        <div className="page-bar-title">
          <h1>This week</h1>
          {window ? <span className="page-count">{sydneyShortDate(start)} to {sydneyShortDate(end)}</span> : null}
        </div>
        <nav className="filters page-bar-actions" aria-label="Weekly sections">
          <a href="#week-deadlines">Deadlines</a><a href="#week-opportunities">Opportunities</a><a href="#week-developments">Recent signals</a>
        </nav>
      </header>
      <div className="page-intro">
        <p>Upcoming closing dates, potential opportunities and recent sector signals. These are machine-selected leads, not editorially verified advice. Check each linked source before acting.</p>
        {stale ? (
          <p role="status" className="page-note">
            Collection is more than seven days old. This is a historical snapshot, not current
            weekly coverage. <Link href="/health">Check source coverage</Link>.
          </p>
        ) : null}
        {window ? (
          <p>
            Seven-day window ending at{' '}
            {end.toLocaleTimeString('en-AU', { timeZone: 'Australia/Sydney', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })} on {sydneyShortDate(end)}. Dates use Sydney time. <Link href="/health">Check source coverage</Link>.
          </p>
        ) : (
          <p role="status" className="page-note">
            No successful collection run is recorded yet, so there is no weekly window to report.{' '}
            <Link href="/health">Check source coverage</Link>.
          </p>
        )}
      </div>

      <section id="week-deadlines" aria-labelledby="week-deadlines-heading" className="week-section">
        <h2 id="week-deadlines-heading" className="list-heading">Approaching deadlines<span className="sr-only"> – </span><span className="list-count">Up to five · soonest first</span></h2>
        {deadlines.length ? (
          <DeadlineList rows={deadlines} showCountdown today={today} />
        ) : (
          <div className="empty-state"><p className="empty-title">No upcoming deadlines recorded</p><p>Closing dates may be missing from the data. Check the original opportunity.</p></div>
        )}
        <Link href="/deadlines" className="list-more">All deadlines <ArrowRight /></Link>
      </section>

      <section id="week-opportunities" className="week-section" aria-labelledby="week-opportunities-heading">
        <h2 id="week-opportunities-heading" className="list-heading">Potential opportunities<span className="sr-only"> – </span><span className="list-count">{opportunities.rows.length} of {opportunities.pagination.total} shown</span></h2>
        <p className="list-note">Not recorded as closed. Separated into items with an extracted closing date and ongoing or undated leads; availability and eligibility still need checking.</p>
        {opportunities.rows.length ? (
          <>
            {closingSoon.length ? (
              <div className="week-subsection">
                <h3 className="week-subsection-heading">Closing soon ({closingSoon.length})</h3>
                <div className="rows">{closingSoon.map((item) => <SignalRow key={item.id} item={item} opportunity markOpportunity={false} today={today} />)}</div>
              </div>
            ) : null}
            {ongoing.length ? (
              <div className="week-subsection">
                {closingSoon.length ? <h3 className="week-subsection-heading">Ongoing or without a closing date ({ongoing.length})</h3> : null}
                <div className="rows">{ongoing.map((item) => <SignalRow key={item.id} item={item} opportunity markOpportunity={false} today={today} />)}</div>
              </div>
            ) : null}
          </>
        ) : (
          <div className="empty-state"><p className="empty-title">No potential opportunities recorded</p><p>This reflects the current radar data, not the absence of opportunities.</p></div>
        )}
        <Link href="/?opp=1#radar-feed" className="list-more">All opportunities <ArrowRight /></Link>
      </section>

      <section id="week-developments" aria-labelledby="week-developments-heading" className="week-section">
        <h2 id="week-developments-heading" className="list-heading">Recent sector signals<span className="sr-only"> – </span><span className="list-count">Last seven days · {developments.length} of {totalDevelopments} shown</span></h2>
        <p className="list-note">Newest first, using publication date where recorded, otherwise collection date. A relevance flag is not a finding of legal significance.</p>
        {developments.length ? <div className="rows">{developments.map((item) => <SignalRow key={item.id} item={item} today={today} />)}</div> : <div className="empty-state"><p className="empty-title">No recent signals recorded</p><p>No relevant items fall in this seven-day window. Check source coverage before treating it as a quiet week.</p></div>}
        <Link href="/#radar-feed" className="list-more">Browse the full radar <ArrowRight /></Link>
      </section>

      <aside className="suite-crosslink" aria-label="Also this week on Policai">
        <div>
          <p className="suite-crosslink-title">Also this week on Policai</p>
          <p className="suite-crosslink-note">Australian AI legislation, court practice notes and regulatory developments from the past seven days.</p>
        </div>
        <a href="https://policai.org/this-week" className="suite-crosslink-action">
          Policai Register · This week <ArrowRight />
        </a>
      </aside>
    </>
  );
}
