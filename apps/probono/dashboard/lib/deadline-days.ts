export function daysUntil(date: string, today: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
}

export function countdown(days: number): string {
  if (days === 0) return 'today';
  if (days === 1) return 'in 1 day';
  if (days < 14) return `in ${days} days`;
  if (days < 70) return `in ${Math.round(days / 7)} weeks`;
  const months = Math.max(2, Math.round(days / 30.44));
  return `in ${months} months`;
}

export function urgency(days: number): string {
  if (days <= 7) return 'due-soon';
  if (days <= 30) return 'due-near';
  return 'due-later';
}

export const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? u : undefined);