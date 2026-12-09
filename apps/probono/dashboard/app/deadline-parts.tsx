import { safeHref } from '../lib/deadline-days';
import { deadlineDateTime, formatDeadlineDate, type DeadlineCard, type SecondaryDate } from '../lib/deadline-model';

export function Subject({ row }: { row: DeadlineCard }) {
  const href = safeHref(row.url);
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {row.title}
    </a>
  ) : (
    <span>{row.title}</span>
  );
}

export function AlsoReported({ row }: { row: DeadlineCard }) {
  const others = row.alsoReportedBy;
  if (!others.length) return null;
  return (
    <p className="deadline-also">
      Also reported by {others.length}:{' '}
      {others.map((o, n) => {
        const href = safeHref(o.url);
        return (
          <span key={o.itemId}>
            {n ? '; ' : ''}
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {o.title}
              </a>
            ) : (
              o.title
            )}
          </span>
        );
      })}
    </p>
  );
}

export function Checked({ row }: { row: DeadlineCard }) {
  if (!row.checkedOn) return null;
  return (
    <>
      <span className="timeline-sep">{' · '}</span>
      <span className="timeline-checked">checked <time dateTime={row.checkedOn}>{formatDeadlineDate(row.checkedOn, 'day', false)}</time></span>
    </>
  );
}

export function SecondaryDates({ dates }: { dates: SecondaryDate[] }) {
  if (!dates.length) return null;
  return (
    <ul className="deadline-secondary" aria-label="Other dates in this item">
      {dates.map((d) => (
        <li key={`${d.date}-${d.label}`}>
          <time dateTime={deadlineDateTime(d.date, d.precision)}>{formatDeadlineDate(d.date, d.precision, false)}</time>{' '}
          {d.label}
        </li>
      ))}
    </ul>
  );
}