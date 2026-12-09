import { daysUntil } from './deadline-days';
import { formatDeadlineDate, type DeadlineCard } from './deadline-model';

const STRIP_WEEKS = 8;
const MS_DAY = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export type WeekGroup = { id: string; heading: string; rows: DeadlineCard[] };
export type Week = WeekGroup & { start: string };

export const utcDate = (date: string) => new Date(`${date}T00:00:00Z`);
export const addDays = (date: string, n: number) =>
  new Date(utcDate(date).getTime() + n * MS_DAY).toISOString().slice(0, 10);
export const weekday = (date: string) => WEEKDAYS[utcDate(date).getUTCDay()];
export const month = (date: string) => MONTHS[utcDate(date).getUTCMonth()];
export const dayMonth = (date: string) => formatDeadlineDate(date, 'day', false);

function weekHeading(i: number, start: string): string {
  const range = `${dayMonth(start)} to ${dayMonth(addDays(start, 6))}`;
  if (i === 0) return `This week · ${range}`;
  if (i === 1) return `Next week · ${range}`;
  return `Week of ${dayMonth(start)}`;
}

export function byWeek(rows: DeadlineCard[], today: string): { weeks: Week[]; later: WeekGroup } {
  const monday = addDays(today, -((utcDate(today).getUTCDay() + 6) % 7));
  const weeks: Week[] = Array.from({ length: STRIP_WEEKS }, (_, i) => {
    const start = addDays(monday, i * 7);
    return { id: `week-${start}`, start, heading: weekHeading(i, start), rows: [] };
  });
  const later: WeekGroup = { id: 'later', heading: 'Later', rows: [] };
  for (const r of rows) (weeks[Math.floor(daysUntil(r.date, monday) / 7)] ?? later).rows.push(r);
  return { weeks, later };
}