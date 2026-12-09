import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { filterClosingCards } from '../lib/deadline-filter.ts';

const TODAY = '2026-12-06';

const card = (over) => ({
  key: 'k',
  itemId: 1,
  title: 'Consultation on AI guidance',
  url: 'https://example.test/a',
  date: '2026-12-18',
  label: 'Submissions close',
  kind: 'action',
  precision: 'day',
  alsoReportedBy: [],
  secondary: [],
  checkedOn: null,
  ...over,
});

const cards = [
  card({ key: 'today', date: '2026-12-06', title: 'Grant round opens' }),
  card({ key: 'twelve', date: '2026-12-18', label: 'Applications close' }),
  card({ key: 'fourteen', date: '2026-12-20', title: 'Law reform consultation' }),
  card({ key: 'fifteen', date: '2026-12-21', title: 'Ten-year strategy' }),
  card({ key: 'thirty', date: '2027-01-05', title: 'Royal commission report' }),
  card({ key: 'far', date: '2027-06-01', title: 'Future inquiry' }),
];

describe('filterClosingCards', () => {
  it('keeps every card in the all window', () => {
    assert.deepEqual(
      filterClosingCards(cards, { window: 'all', today: TODAY }).map((c) => c.key),
      cards.map((c) => c.key),
    );
  });

  it('keeps the 14-day boundary and drops the day after it', () => {
    const kept = filterClosingCards(cards, { window: '14', today: TODAY }).map((c) => c.key);
    assert.ok(kept.includes('fourteen'));
    assert.ok(!kept.includes('fifteen'));
    assert.ok(!kept.includes('thirty'));
  });

  it('keeps the 30-day boundary and drops the day after it', () => {
    const kept = filterClosingCards(cards, { window: '30', today: TODAY }).map((c) => c.key);
    assert.ok(kept.includes('thirty'));
    assert.ok(!kept.includes('far'));
  });

  it('matches a trimmed, case-insensitive keyword on the title', () => {
    const kept = filterClosingCards(cards, { query: '  ROYAL COMMISSION ', today: TODAY }).map((c) => c.key);
    assert.deepEqual(kept, ['thirty']);
  });

  it('matches the kind label', () => {
    const kept = filterClosingCards(cards, { query: 'applications', today: TODAY }).map((c) => c.key);
    assert.deepEqual(kept, ['twelve']);
  });

  it('matches a source that also reports the deadline', () => {
    const withSource = [
      card({
        key: 'reported',
        alsoReportedBy: [{ itemId: 2, title: 'Law firm write-up', url: 'https://example.test/b' }],
      }),
    ];
    const kept = filterClosingCards(withSource, { query: 'law firm', today: TODAY }).map((c) => c.key);
    assert.deepEqual(kept, ['reported']);
  });

  it('combines the keyword and the window', () => {
    const kept = filterClosingCards(cards, { query: 'consultation', window: '30', today: TODAY }).map((c) => c.key);
    assert.deepEqual(kept, ['twelve', 'fourteen']);
  });

  it('treats a whitespace-only query as no keyword', () => {
    assert.deepEqual(
      filterClosingCards(cards, { query: '   ', today: TODAY }).map((c) => c.key),
      cards.map((c) => c.key),
    );
  });

  it('preserves the incoming order', () => {
    const kept = filterClosingCards(cards, { window: '30', today: TODAY }).map((c) => c.key);
    assert.deepEqual(kept, ['today', 'twelve', 'fourteen', 'fifteen', 'thirty']);
  });
});

describe('closing soon component wiring', () => {
  const readApp = (file) => readFile(new URL(`../app/${file}`, import.meta.url), 'utf8');

  it('is a client component bound to the shortcut hook', async () => {
    const source = await readApp('closing-soon.tsx');
    assert.match(source, /^'use client';/);
    assert.match(source, /const searchInputRef = useRef<HTMLInputElement>\(null\);/);
    assert.match(source, /useSearchShortcut\(searchInputRef\);/);
    assert.match(source, /ref=\{searchInputRef\}/);
  });

  it('filters through the pure helper with a deferred query', async () => {
    const source = await readApp('closing-soon.tsx');
    assert.match(source, /const deferredQuery = useDeferredValue\(query\);/);
    assert.match(
      source,
      /filterClosingCards\(rows, \{ query: deferredQuery, window: within, today \}\)/,
    );
  });

  it('Escape clears a non-empty query inside the input', async () => {
    const source = await readApp('closing-soon.tsx');
    assert.match(source, /if \(e\.key !== 'Escape' \|\| !query\) return;/);
    assert.match(source, /e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*setQuery\(''\);/);
  });

  it('announces the filtered count and offers one-click clearing', async () => {
    const source = await readApp('closing-soon.tsx');
    assert.match(source, /className="closing-count" aria-live="polite"/);
    assert.match(source, /\{visible\.length\} of \{rows\.length\}/);
    assert.match(source, />\s*Clear filters\s*<\/button>/);
    assert.match(source, /aria-label="Clear deadline search"/);
  });

  it('makes every week anchor programmatically focusable', async () => {
    const source = await readApp('closing-soon.tsx');
    assert.match(
      source,
      /<section className="timeline-week" id=\{w\.id\} key=\{w\.id\} aria-labelledby=\{`\$\{w\.id\}-heading`\} tabIndex=\{-1\}>/,
    );
  });

  it('the deadlines page renders the client component with the server day', async () => {
    const page = await readApp('deadlines/page.tsx');
    assert.match(page, /import \{ ClosingSoon \} from '\.\.\/closing-soon';/);
    assert.match(page, /<ClosingSoon rows=\{upcoming\} today=\{today\} \/>/);
    assert.doesNotMatch(page, /DeadlineTimeline/);
  });

  it('the server list module no longer owns the timeline', async () => {
    const list = await readApp('deadlines.tsx');
    assert.doesNotMatch(list, /DeadlineTimeline/);
    assert.match(list, /import \{ byWeek, dayMonth \} from '\.\.\/lib\/deadline-weeks';/);
  });

  it('the data module keeps only server concerns', async () => {
    const data = await readFile(new URL('../lib/deadline-data.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(data, /export function daysUntil/);
    assert.doesNotMatch(data, /export function countdown/);
    assert.doesNotMatch(data, /export function urgency/);
    assert.doesNotMatch(data, /export const safeHref/);
    assert.doesNotMatch(data, /export type \{ DeadlineCard, DeadlineView \}/);
  });

  it('the clear button padding mirrors the sector directory rule', async () => {
    const css = await readFile(new URL('../app/globals.css', import.meta.url), 'utf8');
    assert.match(
      css,
      /\.closing-search-field:has\(\.closing-search-clear\) \.closing-search input \{\s*padding-right: 2rem;\s*\}/,
    );
  });
});