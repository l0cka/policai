import type { Metadata } from 'next';
import { pageMetadata } from '../../lib/site-meta';
import { DeadlineList, DeadlineWeekStrip } from '../deadlines';
import { ClosingSoon } from '../closing-soon';
import { getDeadlineView, sydneyToday } from '../../lib/deadline-data';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = pageMetadata({
  title: 'Deadlines',
  description:
    'Consultation, submission and grant closing dates from the radar, soonest first, each linked to its source.',
  path: '/deadlines',
});

export default async function DeadlinesPage() {
  const { closing: upcoming, calendar: milestones, closed: passed } = await getDeadlineView(30);
  const today = sydneyToday();

  return (
    <>
      <header className="page-bar page-bar-inline">
        <div className="page-bar-title">
          <h1>Deadlines</h1>
          <span className="page-count">{upcoming.length} closing · {milestones.length} in the calendar</span>
        </div>
        <div className="page-bar-actions">
          <a href="/deadlines.ics" className="button">Subscribe (.ics)</a>
        </div>
      </header>
      <p className="page-intro">
        Consultation, submission and grant closing dates read from the sources on the radar, soonest first. Each links to its source.
      </p>
      <DeadlineWeekStrip rows={upcoming} />

      <section aria-labelledby="closing-heading">
        <h2 id="closing-heading" className="list-heading">
          Closing soon
          {upcoming.length ? <span className="list-count">{upcoming.length}</span> : null}
        </h2>
        <ClosingSoon rows={upcoming} today={today} />
      </section>

      {milestones.length > 0 ? (
        <section aria-labelledby="calendar-heading">
          <h2 id="calendar-heading" className="list-heading">
            Sector calendar
            <span className="list-count">{milestones.length}</span>
          </h2>
          <p className="list-note">
            Dates worth knowing that carry no action: inquiries reporting, schemes commencing,
            events and openings, and dates a source gives only as a month or a year.
          </p>
          <DeadlineList rows={milestones} />
        </section>
      ) : null}

      {passed.length > 0 ? (
        <section className="dated-closed" aria-labelledby="closed-heading">
          <h2 id="closed-heading" className="list-heading">
            Recently closed
            <span className="list-count">{passed.length}</span>
          </h2>
          <details>
            <summary>{passed.length} closed in the last 30 days</summary>
            <DeadlineList rows={passed} showYear={false} />
          </details>
        </section>
      ) : null}
    </>
  );
}
