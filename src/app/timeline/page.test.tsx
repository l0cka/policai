import { render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTimelineEvents, getPolicies } from '@/lib/data-service';
import { SITE_SHARE_IMAGE } from '@/lib/site-seo';
import { buildPolicy } from '@/test/factories';
import TimelinePage, { metadata, revalidate } from './page';

vi.mock('@/lib/data-service', () => ({
  getTimelineEvents: vi.fn(),
  getPolicies: vi.fn(),
}));

type Event = Awaited<ReturnType<typeof getTimelineEvents>>[number];

function buildEvent(id: string, title: string): Event {
  return {
    id,
    date: '2026-03-02',
    title,
    description: 'A lifecycle event.',
    type: 'policy_introduced',
    jurisdiction: 'federal',
    relatedPolicyId: 'policy-1',
    sourceUrl: 'https://example.gov.au/framework',
    verification: {
      status: 'verified',
      checkedAt: '2026-07-10T00:00:00.000Z',
      checkedBy: 'test-reviewer',
      method: 'manual',
      source: {
        url: 'https://example.gov.au/framework',
        contentHash: 'a'.repeat(64),
        reviewedDate: {
          date: '2026-07-10',
          precision: 'day',
          reviewedAt: '2026-07-10T00:00:00.000Z',
          reviewedBy: 'test-reviewer',
          notes: 'Confirmed in the official source.',
        },
      },
    },
  } as unknown as Event;
}

function pageProps(tree: Awaited<ReturnType<typeof TimelinePage>>) {
  return (tree as unknown as { props: { timelineData: Event[]; policiesData: unknown[] } }).props;
}

describe('timeline page', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: () => ({ matches: true }),
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTimelineEvents).mockResolvedValue([]);
    vi.mocked(getPolicies).mockResolvedValue([]);
  });

  it('describes the timeline in metadata with the register-page social card', () => {
    expect(revalidate).toBe(3600);
    expect(metadata.title).toBe('Australian AI policy timeline');
    expect(metadata.description).toBe(
      'A source-backed timeline of lifecycle events for policies in the Australian AI policy register.',
    );
    expect(metadata.alternates?.canonical).toBe('/timeline');
    expect(metadata.openGraph).toMatchObject({
      type: 'website',
      locale: 'en_AU',
      url: 'https://policai.org/timeline',
      title: 'Australian AI policy timeline',
      description:
        'A source-backed timeline of lifecycle events for policies in the Australian AI policy register.',
      images: [SITE_SHARE_IMAGE],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'Australian AI policy timeline',
      description:
        'A source-backed timeline of lifecycle events for policies in the Australian AI policy register.',
      images: [SITE_SHARE_IMAGE],
    });
  });

  it('requests only policy-register timeline events and the register policies', async () => {
    await TimelinePage();

    expect(getTimelineEvents).toHaveBeenCalledWith(undefined, { scope: 'policy-register' });
    expect(getPolicies).toHaveBeenCalledWith();
  });

  it('hands the browser events cut to verification status with all evidence withheld', async () => {
    vi.mocked(getTimelineEvents).mockResolvedValue([
      buildEvent('event-a', 'Federal guidance published'),
      buildEvent('event-b', 'NSW framework amended'),
    ]);
    const { timelineData } = pageProps(await TimelinePage());
    expect(timelineData).toHaveLength(2);
    expect(timelineData[0]).toEqual({
      ...buildEvent('event-a', 'Federal guidance published'),
      verification: { status: 'verified' },
    });
    expect(timelineData[1].verification).toEqual({ status: 'verified' });
  });

  it('hands the browser policies without full text, summaries or date sources', async () => {
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({ id: 'policy-1', title: 'National AI Ethics Framework' }),
    ]);
    const { policiesData } = pageProps(await TimelinePage());
    expect(policiesData).toHaveLength(1);
    expect(policiesData[0]).not.toHaveProperty('content');
    expect(policiesData[0]).not.toHaveProperty('aiSummary');
    expect((policiesData[0] as { dates: { source?: unknown }[] }).dates[0]).not.toHaveProperty('source');
    expect(policiesData[0]).toMatchObject({
      id: 'policy-1',
      title: 'National AI Ethics Framework',
      verification: { status: 'verified' },
    });
    expect(Object.keys((policiesData[0] as { verification: object }).verification)).toEqual(['status']);
  });

  it('renders the projected events in the timeline browser', async () => {
    vi.mocked(getTimelineEvents).mockResolvedValue([
      buildEvent('event-a', 'Federal guidance published'),
      buildEvent('event-b', 'NSW framework amended'),
    ]);

    render(await TimelinePage());

    expect(screen.getByText('2 of 2 events')).toBeVisible();
  });
});