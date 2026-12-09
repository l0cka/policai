import { daysUntil } from './deadline-days';
import type { DeadlineCard } from './deadline-model';

export const DUE_SOON_DAYS = 14;

export type DueSoon = { count: number; first: DeadlineCard; days: number };

export function dueSoon(rows: DeadlineCard[], today: string): DueSoon | null {
  const due = rows
    .filter((row) => row.precision === 'day')
    .map((row) => ({ row, days: daysUntil(row.date, today) }))
    .filter(({ days }) => days >= 0 && days <= DUE_SOON_DAYS)
    .sort((a, b) => a.days - b.days);
  if (!due.length) return null;
  return { count: due.length, first: due[0].row, days: due[0].days };
}
