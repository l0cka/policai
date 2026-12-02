export function auDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-AU', options).format(date).replace(/\bSept\b/, 'Sep');
}

export function sydneyShortDate(stamp: string): string {
  return auDate(new Date(stamp), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Australia/Sydney',
  });
}

export function utcShortDate(isoDay: string): string {
  return auDate(new Date(`${isoDay}T00:00:00Z`), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
