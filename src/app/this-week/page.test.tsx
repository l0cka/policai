import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildPolicy } from '@/test/factories';
import {
  getArticles,
  getCollectionMeta,
  getDevelopments,
  getPolicies,
} from '@/lib/data-service';
import ThisWeekPage from './page';

vi.mock('@/lib/data-service', () => ({
  getArticles: vi.fn(),
  getCollectionMeta: vi.fn(),
  getDevelopments: vi.fn(),
  getPolicies: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-22T02:00:00Z'));
  vi.mocked(getArticles).mockResolvedValue([]);
  vi.mocked(getDevelopments).mockResolvedValue([]);
  vi.mocked(getCollectionMeta).mockResolvedValue({
    lastCollectedAt: '2026-08-01T00:00:00Z',
    lastHealthyAt: null,
  } as Awaited<ReturnType<typeof getCollectionMeta>>);
  vi.mocked(getPolicies).mockResolvedValue([
    buildPolicy({
      id: 'past',
      title: 'Already passed',
      dates: [{ type: 'effective', date: '2026-09-01', precision: 'day' }],
    }),
    buildPolicy({
      id: 'future',
      title: 'Still coming',
      dates: [{ type: 'effective', date: '2026-10-20', precision: 'day' }],
    }),
  ]);
});

afterEach(() => vi.useRealTimers());

it('does not present a past date as upcoming when collection has stalled', async () => {
  render(await ThisWeekPage());
  expect(screen.queryByText('Already passed')).not.toBeInTheDocument();
  expect(screen.getByText('Still coming')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'The latest collection is from 1 Aug 2026. This is a historical snapshot, not current weekly coverage.',
  );
});

it('anchors the week on the latest passing run, not the last fully healthy one', async () => {
  vi.mocked(getCollectionMeta).mockResolvedValue({
    lastCollectedAt: '2026-09-21T19:30:00Z',
    lastHealthyAt: '2026-08-01T00:00:00Z',
    lastUsableAt: '2026-09-21T19:30:00Z',
  } as Awaited<ReturnType<typeof getCollectionMeta>>);
  render(await ThisWeekPage());
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('names the usable run, not the newer failed one, as the source of the snapshot', async () => {
  vi.mocked(getCollectionMeta).mockResolvedValue({
    lastCollectedAt: '2026-09-21T19:30:00Z',
    lastHealthyAt: null,
    lastUsableAt: '2026-09-14T19:30:00Z',
    collector: { health: 'failed' },
  } as Awaited<ReturnType<typeof getCollectionMeta>>);
  render(await ThisWeekPage());
  expect(screen.getByText(/^Last collected 22 Sep 2026/)).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'The latest usable collection is from 15 Sep 2026. This is a historical snapshot, not current weekly coverage.',
  );
  expect(screen.getByRole('status')).not.toHaveTextContent('The latest collection is from');
});

it.each([
  ['2026-09-20T14:00:00Z', false],
  ['2026-09-20T13:59:00Z', true],
])('warns once the latest collection (%s) is more than 36 hours old', async (collectedAt, warned) => {
  vi.mocked(getCollectionMeta).mockResolvedValue({
    lastCollectedAt: collectedAt,
    lastHealthyAt: null,
    lastUsableAt: collectedAt,
  } as Awaited<ReturnType<typeof getCollectionMeta>>);
  render(await ThisWeekPage());
  expect(screen.queryByRole('status')?.textContent ?? null).toEqual(
    warned ? expect.stringContaining('The latest usable collection is from 20 Sep 2026.') : null,
  );
});

it('distinguishes missing collection evidence from a quiet week', async () => {
  vi.mocked(getCollectionMeta).mockResolvedValue({
    lastCollectedAt: null,
    lastHealthyAt: null,
  } as Awaited<ReturnType<typeof getCollectionMeta>>);
  render(await ThisWeekPage());
  expect(screen.getByText('Weekly coverage unavailable')).toBeInTheDocument();
  expect(screen.getByText('Still coming')).toBeInTheDocument();
  expect(screen.queryByText('No confirmed activity in this window')).not.toBeInTheDocument();
});

it('exposes jump links, counts, radar link and the developments Atom feed', async () => {
  vi.mocked(getDevelopments).mockResolvedValue([
    {
      id: 'radar-1',
      title: 'Unconfirmed lead',
      url: 'https://www.example.gov.au/radar-1',
      sourceId: 'oaic-news',
      sourceName: 'OAIC',
      jurisdiction: 'federal',
      detectedAt: '2026-09-21T00:00:00.000Z',
      relevanceScore: 0.6,
      classification: 'heuristic',
      assessment: { method: 'heuristic', assessedAt: '2026-09-21T00:00:00.000Z' },
      verification: { status: 'needs_review', source: { url: 'https://www.example.gov.au/radar-1' } },
      status: 'detected',
    },
  ] as Awaited<ReturnType<typeof getDevelopments>>);
  render(await ThisWeekPage());
  const nav = screen.getByRole('navigation', { name: 'On this page' });
  expect(nav.querySelector('a[href="#activity"]')).toHaveTextContent(/0 this week/);
  expect(nav.querySelector('a[href="#coming-up"]')).toHaveTextContent(/1 coming up/);
  expect(nav.querySelector('a[href="/developments?view=radar"]')).toHaveTextContent(/1 radar lead/);
  expect(screen.getByRole('link', { name: 'Atom feed' })).toHaveAttribute('href', '/feed.xml');
  expect(screen.getByRole('link', { name: 'Open A2J This week →' })).toHaveAttribute(
    'href',
    'https://a2j.policai.org/this-week',
  );
});

it('lands keyboard focus on every in-page jump target', async () => {
  render(await ThisWeekPage());
  const nav = screen.getByRole('navigation', { name: 'On this page' });
  for (const link of nav.querySelectorAll('a[href^="#"]')) {
    expect(document.querySelector(link.getAttribute('href') ?? '')).toHaveAttribute(
      'tabindex',
      '-1',
    );
  }
});

it('reads each section heading with its count as separate words', async () => {
  render(await ThisWeekPage());
  expect(
    screen.getByRole('heading', { level: 2, name: "This week's activity 0" }),
  ).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Coming up 1' })).toBeInTheDocument();
});

it('unifies published analysis and legislative stages inside the collected week', async () => {
  vi.mocked(getCollectionMeta).mockResolvedValue({
    lastCollectedAt: '2026-09-21T19:30:00Z',
    lastHealthyAt: null,
    lastUsableAt: '2026-09-21T19:30:00Z',
  } as Awaited<ReturnType<typeof getCollectionMeta>>);
  const page =
    'https://www.aph.gov.au/Parliamentary_Business/Bills_Legislation/Bills_Search_Results/Result?bId=r7249';
  vi.mocked(getArticles).mockResolvedValue([
    {
      slug: 'new-bill-note',
      type: 'instrument_note',
      title: 'Instrument note on Tracked Bill',
      summary: 'Key obligations in the bill.',
      status: 'published',
      publishedAt: '2026-09-20',
      cites: ['tracked-bill'],
      sources: [],
      corrections: [],
      body: '',
      blocks: [],
      citations: [],
      charts: [],
    },
  ] as unknown as Awaited<ReturnType<typeof getArticles>>);
  vi.mocked(getPolicies).mockResolvedValue([
    buildPolicy({
      id: 'tracked-bill',
      title: 'Tracked Bill 2026',
      type: 'legislation',
      status: 'proposed',
      dates: [
        { type: 'consultation_closed', date: '2026-09-28', precision: 'day' },
        { type: 'commenced', date: '2026-10-20', precision: 'day' },
      ],
      legislative: {
        kind: 'bill',
        ref: { register: 'aph', billId: 'r7249' },
        origin: 'government',
        events: [
          {
            date: '2026-07-01',
            precision: 'day',
            event: { kind: 'introduced', chamber: 'lower' },
            source: { url: page },
          },
          {
            date: '2026-09-17',
            precision: 'day',
            event: { kind: 'passed', chamber: 'lower' },
            source: { url: page },
          },
        ],
      },
    }),
  ]);
  render(await ThisWeekPage());
  const section = screen
    .getByRole('heading', { level: 2, name: "This week's activity 2" })
    .closest('section')!;
  expect(section).toHaveTextContent('Instrument note on Tracked Bill');
  expect(section).toHaveTextContent('Passed the House of Representatives');
  expect(section).not.toHaveTextContent('Introduced in the House of Representatives');
  expect(section.querySelector(`a[href="${page}"]`)).not.toBeNull();
  expect(section.querySelector('a[href="/analysis/new-bill-note"]')).not.toBeNull();

  const comingUp = screen
    .getByRole('heading', { level: 2, name: 'Coming up 2' })
    .closest('section')!;
  expect(comingUp).toHaveTextContent('Deadlines');
  expect(comingUp).toHaveTextContent('Commencements');
  expect(comingUp).toHaveTextContent('in 6 days');
});
