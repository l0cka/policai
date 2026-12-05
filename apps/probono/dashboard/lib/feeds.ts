import { safeHref } from './deadline-days';
import type { DeadlineCard } from './deadline-model';
import type { RadarRow } from './radar-data';
import { STREAMS } from './radar-state';
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from './site-meta';

export const ATOM_CONTENT_TYPE = 'application/atom+xml; charset=utf-8';
export const ICS_CONTENT_TYPE = 'text/calendar; charset=utf-8';

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > limit && current.length > 0) {
      parts.push(current);
      current = ch;
      currentBytes = chBytes;
      limit = 74;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) parts.push(current);
  return parts.join('\r\n ');
}

function nextIsoDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function formatIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function renderDeadlinesIcs(cards: DeadlineCard[], now = new Date()): string {
  const stamp = formatIcsUtc(now);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Policai//Policai A2J Deadlines//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Policai A2J Deadlines',
    'X-WR-TIMEZONE:Australia/Sydney',
  ];

  for (const card of cards) {
    if (card.precision !== 'day') continue;
    const startDate = card.date.replace(/-/g, '');
    const endDate = nextIsoDate(card.date).replace(/-/g, '');
    const url = safeHref(card.url);
    const descriptionParts = [
      `${card.label} — ${card.title}`,
      ...(card.checkedOn ? [`Source checked: ${card.checkedOn}`] : []),
      ...(url ? [`Source: ${url}`] : []),
      'Verify eligibility and closing time directly at the linked source.',
    ];

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:deadline-${card.itemId}-${startDate}@a2j.policai.org`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${startDate}`);
    lines.push(`DTEND;VALUE=DATE:${endDate}`);
    lines.push(`SUMMARY:${escapeIcsText(`${card.title} (${card.label})`)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`);
    if (url) lines.push(`URL:${url}`);
    lines.push('STATUS:CONFIRMED');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export function renderSignalsAtom(
  rows: Array<
    Pick<
      RadarRow,
      | 'id'
      | 'title'
      | 'url'
      | 'blurb'
      | 'excerpt'
      | 'stream'
      | 'opportunity_open'
      | 'opportunity_reason'
      | 'published_at'
      | 'created_at'
      | 'source_name'
      | 'allow_excerpt'
      | 'closing_date'
    >
  >,
  now = new Date(),
): string {
  const atomUrl = `${SITE_URL}/feed.xml`;
  const timestamps = rows.map((row) => new Date(row.published_at ?? row.created_at).toISOString());
  const updated = timestamps.reduce(
    (latest, stamp) => (stamp > latest ? stamp : latest),
    timestamps[0] ?? now.toISOString(),
  );

  const entries = rows
    .map((row) => {
      const href = safeHref(row.url) ?? SITE_URL;
      const published = new Date(row.published_at ?? row.created_at).toISOString();
      const safeExcerpt = row.allow_excerpt === false ? null : row.excerpt;
      const summaryText = row.opportunity_open
        ? (row.opportunity_reason ?? row.blurb ?? safeExcerpt)
        : (row.blurb ?? safeExcerpt);
      const summaryWithClosing =
        summaryText && row.closing_date
          ? `${summaryText} (Closes ${row.closing_date})`
          : summaryText ?? (row.closing_date ? `Closes ${row.closing_date}` : null);
      const streamLabel =
        row.stream && Object.prototype.hasOwnProperty.call(STREAMS, row.stream)
          ? STREAMS[row.stream]
          : null;
      const categories = [
        ...(streamLabel ? [streamLabel] : []),
        ...(row.opportunity_open ? ['Opportunity'] : []),
      ];
      const categoryXml = categories
        .map((term) => `    <category term="${escapeXml(term)}"/>\n`)
        .join('');
      const summaryXml = summaryWithClosing
        ? `    <summary type="text">${escapeXml(summaryWithClosing)}</summary>\n`
        : '';
      return `  <entry>
    <id>${escapeXml(`${SITE_URL}/signals/${row.id}`)}</id>
    <title>${escapeXml(row.title)}</title>
    <link href="${escapeXml(href)}" rel="alternate"/>
    <published>${published}</published>
    <updated>${published}</updated>
    <author><name>${escapeXml(row.source_name)}</name></author>
${categoryXml}${summaryXml}  </entry>\n`;
    })
    .join('');

  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${escapeXml(`${SITE_NAME} — Recent signals`)}</title>
  <subtitle>${escapeXml(SITE_DESCRIPTION)}</subtitle>
  <link href="${escapeXml(SITE_URL)}" rel="alternate"/>
  <link href="${escapeXml(atomUrl)}" rel="self"/>
  <id>${escapeXml(atomUrl)}</id>
  <updated>${updated}</updated>
${entries}</feed>
`;
}
