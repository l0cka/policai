import { countdown, daysUntil, safeHref, urgency } from '../lib/deadline-days';
import { byWeek, dayMonth } from '../lib/deadline-weeks';
import { sydneyToday } from '../lib/deadline-data';
import { deadlineDateTime, formatDeadlineDate, type DeadlineCard } from '../lib/deadline-model';
import { AlsoReported, Checked, SecondaryDates, Subject } from './deadline-parts';

export function DeadlineWeekStrip({ rows }: { rows: DeadlineCard[] }) {
  if (!rows.length) return null;
  const today = sydneyToday();
  const { weeks } = byWeek(rows, today);
  const most = Math.max(1, ...weeks.map((w) => w.rows.length));
  return (
    <nav className="week-strip" aria-label="Closing dates by week">
      {weeks.map((w, i) => {
        const n = w.rows.length;
        const tone = n ? urgency(daysUntil(w.rows[0].date, today)) : '';
        const Tag = n ? 'a' : 'span';
        return (
          <Tag
            key={w.id}
            href={n ? `#${w.id}` : undefined}
            aria-hidden={n ? undefined : true}
            aria-current={i === 0 ? 'date' : undefined}
            className={`week-strip-week${i === 0 ? ' is-current' : ''}`}
          >
            <span className="sr-only">
              {w.heading}: {n} closing
            </span>
            <span className="week-strip-count" aria-hidden="true">{n || ''}</span>
            <span className="week-strip-track" aria-hidden="true">
              <span className={`week-strip-bar ${tone}`} style={{ height: `${n ? Math.max(n / most, 0.4) * 100 : 0}%` }} />
            </span>
            <span className="week-strip-label" aria-hidden="true">
              {i === 0 ? 'Now' : dayMonth(w.start)}
            </span>
          </Tag>
        );
      })}
    </nav>
  );
}

export function DeadlineList({
  rows,
  showYear = true,
  showCountdown = false,
  today,
}: {
  rows: DeadlineCard[];
  showYear?: boolean;
  showCountdown?: boolean;
  today?: string;
}) {
  if (!rows.length) return null;
  const referenceDay = showCountdown ? (today ?? sydneyToday()) : null;

  return (
    <div className="dated-list">
      {rows.map((r, n) => {
        const days = referenceDay ? daysUntil(r.date, referenceDay) : null;
        return (
          <article className="dated-row" key={`${r.key}-${n}`}>
            <time className="dated-when" dateTime={deadlineDateTime(r.date, r.precision)}>
              {formatDeadlineDate(r.date, r.precision, showYear)}
            </time>
            <div className="dated-body">
              <p className="dated-subject">
                <Subject row={r} />
              </p>
              <p className="dated-kind">
                {r.label}
                <Checked row={r} />
              </p>
              <SecondaryDates dates={r.secondary} />
              <AlsoReported row={r} />
            </div>
            {days !== null ? (
              <span className={`chip ${urgency(days)}`}>
                <span className="sr-only">Closes </span>
                {countdown(days)}
              </span>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

export function RailDeadlines({ rows, today }: { rows: DeadlineCard[]; today: string }) {
  if (!rows.length) {
    return <p className="rail-note">None extracted yet.</p>;
  }

  return (
    <div className="rail-card">
      {rows.map((r, n) => {
        const days = daysUntil(r.date, today);
        const href = safeHref(r.url);
        return (
          <div className="rail-deadline" key={`${r.key}-${n}`}>
            <time dateTime={r.date}>{formatDeadlineDate(r.date, 'day', false)}</time>
            <span className="rail-deadline-label">
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {r.title}
                </a>
              ) : (
                r.title
              )}
              <span className={`rail-deadline-count ${urgency(days)}`}>
                {r.label} &middot; {countdown(days)}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}