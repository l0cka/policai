import Link from 'next/link';
import { countdown } from '../lib/deadline-data';
import { formatDeadlineDate } from '../lib/deadline-model';
import { DUE_SOON_DAYS, type DueSoon } from '../lib/due-soon';
import { ArrowRight } from './icons';

export function DeadlineStrip({ due }: { due: DueSoon }) {
  const { count, first, days } = due;
  return (
    <Link href="/deadlines" className="deadline-strip">
      <span className="deadline-strip-text">
        <span className="deadline-strip-due">
          {count} {count === 1 ? 'deadline' : 'deadlines'} in the next {DUE_SOON_DAYS} days
        </span>
        <span className="deadline-strip-next">
          Soonest {formatDeadlineDate(first.date, 'day', false)}, {countdown(days)}: {first.title}
        </span>
      </span>
      <span className="deadline-strip-more">
        View <ArrowRight />
      </span>
    </Link>
  );
}
