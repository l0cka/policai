import { daysUntil } from './deadline-days';
import type { DeadlineCard } from './deadline-model';

export type ClosingWindow = 'all' | '14' | '30';

const WINDOW_DAYS: Record<ClosingWindow, number | null> = { all: null, '14': 14, '30': 30 };

export function filterClosingCards(
  cards: DeadlineCard[],
  filter: { query?: string; window?: ClosingWindow; today: string },
): DeadlineCard[] {
  const q = (filter.query ?? '').trim().toLowerCase();
  const limit = WINDOW_DAYS[filter.window ?? 'all'];
  return cards.filter((card) => {
    if (limit !== null && daysUntil(card.date, filter.today) > limit) return false;
    if (!q) return true;
    return [card.title, card.label, ...card.alsoReportedBy.map((o) => o.title)]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
}