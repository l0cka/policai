import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getArticles, getPolicies } from '@/lib/data-service';
import { SITE_DESCRIPTION, SITE_SHARE_IMAGE, SITE_TITLE } from '@/lib/site-seo';
import { buildPolicy } from '@/test/factories';
import HomePage, { metadata, revalidate } from './page';

vi.mock('@/lib/data-service', () => ({
  getArticles: vi.fn(),
  getPolicies: vi.fn(),
}));

type Article = Awaited<ReturnType<typeof getArticles>>[number];

function buildArticle(slug: string, status: string): Article {
  return {
    slug,
    type: 'instrument_note',
    title: `Instrument note on ${slug}`,
    summary: 'Key obligations in the instrument.',
    status,
    publishedAt: '2026-09-01',
    cites: [],
    sources: [],
    corrections: [],
    body: '',
    blocks: [],
    citations: [],
    charts: [],
  } as unknown as Article;
}

function rail() {
  return screen.getByRole('region', { name: 'Upcoming deadlines' });
}

describe('home page', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-15T06:00:00Z'));
    vi.mocked(getPolicies).mockResolvedValue([]);
    vi.mocked(getArticles).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('describes the home page in metadata with the site title and share card', () => {
    expect(revalidate).toBe(3600);
    expect(metadata.alternates?.canonical).toBe('/');
    expect(metadata.openGraph).toMatchObject({
      type: 'website',
      locale: 'en_AU',
      siteName: 'Policai',
      url: 'https://policai.org',
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [SITE_SHARE_IMAGE],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [SITE_SHARE_IMAGE],
    });
  });

  it('features the first published analysis and skips drafts', async () => {
    vi.mocked(getArticles).mockResolvedValue([
      buildArticle('drafted-note', 'draft'),
      buildArticle('first-note', 'published'),
      buildArticle('second-note', 'published'),
    ]);

    render(await HomePage());

    expect(screen.getByRole('heading', { name: 'Latest analysis' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Instrument note on first-note' })).toHaveAttribute(
      'href',
      '/analysis/first-note',
    );
    expect(screen.queryByRole('link', { name: 'Instrument note on drafted-note' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Instrument note on second-note' })).not.toBeInTheDocument();
  });

  it('omits the latest analysis section when nothing is published', async () => {
    vi.mocked(getArticles).mockResolvedValue([buildArticle('drafted-note', 'draft')]);

    render(await HomePage());

    expect(screen.queryByRole('heading', { name: 'Latest analysis' })).not.toBeInTheDocument();
  });

  it('sends deadline dates to the rail and other upcoming dates to Coming up without duplication', async () => {
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({
        id: 'closing',
        title: 'Closing consultation',
        dates: [{ type: 'consultation_closed', date: '2026-09-25', precision: 'day' }],
      }),
      buildPolicy({
        id: 'starting',
        title: 'Late commencement',
        dates: [{ type: 'commenced', date: '2026-10-01', precision: 'day' }],
      }),
    ]);

    render(await HomePage());

    expect(screen.getByRole('status')).toHaveTextContent('2 policies in the register');
    expect(rail()).toHaveTextContent('Consultation closes · 25 September 2026');
    expect(within(rail()).getByRole('link', { name: 'Closing consultation' })).toHaveAttribute(
      'href',
      '/policies/closing',
    );
    const comingUpHeading = screen.getByRole('heading', { name: 'Coming up' });
    expect(comingUpHeading.parentElement).toHaveTextContent('Commences · 1 October 2026');
    expect(rail()).not.toHaveTextContent('Commences');
    expect(comingUpHeading.parentElement).not.toHaveTextContent('Consultation closes');
  });

  it('keeps the rail empty state when only non-deadline dates are upcoming', async () => {
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({
        id: 'starting',
        title: 'Late commencement',
        dates: [{ type: 'commenced', date: '2026-10-01', precision: 'day' }],
      }),
    ]);

    render(await HomePage());

    expect(rail()).toHaveTextContent('No upcoming deadlines recorded');
  });

  it('shows the deadline strip when a deadline falls within 14 days', async () => {
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({
        id: 'closing',
        title: 'Closing consultation',
        dates: [{ type: 'consultation_closed', date: '2026-09-20', precision: 'day' }],
      }),
    ]);

    render(await HomePage());

    const strip = screen.getByText('1 deadline within 14 days').closest('a');
    expect(strip).toHaveAttribute('href', '/this-week#coming-up');
    expect(strip).toHaveTextContent('on 20 Sep 2026');
  });

  it('hides the deadline strip when the nearest deadline is beyond 14 days', async () => {
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({
        id: 'closing',
        title: 'Closing consultation',
        dates: [{ type: 'consultation_closed', date: '2026-10-01', precision: 'day' }],
      }),
    ]);

    render(await HomePage());

    expect(screen.queryByText(/within 14 days/)).not.toBeInTheDocument();
    expect(rail()).toHaveTextContent('Consultation closes · 1 October 2026');
  });

  it('anchors the countdown on the Sydney calendar day, not UTC', async () => {
    vi.setSystemTime(new Date('2026-09-15T14:30:00Z'));
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({
        id: 'closing',
        title: 'Closing consultation',
        dates: [{ type: 'consultation_closed', date: '2026-09-17', precision: 'day' }],
      }),
    ]);

    render(await HomePage());

    expect(rail()).toHaveTextContent('Consultation closes · 17 September 2026 · tomorrow');
  });
});