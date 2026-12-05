import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleImage, PublishedArticle } from '@/types';
import type { ArticleView } from '@/lib/data-service';

const { getArticles } = vi.hoisted(() => ({ getArticles: vi.fn() }));

vi.mock('@/lib/data-service', () => ({ getArticles }));

let query = '';
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(query),
}));

function buildArticle(
  overrides: Partial<ArticleView<PublishedArticle>> = {},
): ArticleView<PublishedArticle> {
  return {
    slug: 'fixture-briefing',
    type: 'weekly_briefing',
    title: 'Fixture weekly briefing',
    summary: 'Fixture summary of the week.',
    cites: [],
    sources: [],
    corrections: [],
    body: '',
    blocks: [],
    status: 'published',
    publishedAt: '2026-03-01',
    citations: [],
    sourceUnderReview: false,
    registerCharts: {},
    ...overrides,
  };
}

const IMAGE: ArticleImage = {
  src: '/images/articles/fixture-briefing/lead.jpg',
  alt: 'A fixture courtroom',
  width: 2048,
  height: 1365,
  title: 'Fixture courtroom',
  creator: 'Jane Citizen',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Fixture.jpg',
  licence: 'CC-BY-SA-4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  licenceCheckedAt: '2026-03-01',
};

function serve(articles: ArticleView<PublishedArticle>[]) {
  getArticles.mockResolvedValue(articles);
}

async function renderPage() {
  const { default: AnalysisPage } = await import('./page');
  return render(await AnalysisPage());
}

function row(title: string): HTMLElement {
  const link = screen.getByRole('link', { name: title });
  return link.closest('article') as HTMLElement;
}

describe('/analysis index page', () => {
  beforeEach(() => {
    query = '';
    vi.resetModules();
  });

  it('exposes the page metadata and feed alternates', async () => {
    const { metadata } = await import('./page');
    expect(metadata.title).toBe('Analysis of Australian AI policy');
    expect(metadata.description).toContain("Policai's own analysis for practitioners");
    expect(metadata.alternates?.canonical).toBe('/analysis');
    expect(metadata.alternates?.types?.['application/atom+xml']).toEqual([
      { url: 'https://policai.org/feed.xml', title: 'Policai register feed' },
      { url: 'https://policai.org/analysis/feed.xml', title: 'Policai analysis' },
    ]);
    expect(metadata.openGraph?.url).toBe('https://policai.org/analysis');
    expect(metadata.openGraph?.title).toBe('Analysis of Australian AI policy');
    expect(metadata.twitter).toMatchObject({ card: 'summary_large_image' });
  });

  it('introduces the section with the piece count and boundary description', async () => {
    serve([buildArticle(), buildArticle({ slug: 'fixture-explainer', type: 'explainer', title: 'Fixture explainer' })]);
    await renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Analysis' })).toBeInTheDocument();
    expect(screen.getByText('2 pieces')).toBeInTheDocument();
    expect(
      screen.getByText(/separate from the verified register and from automated developments/),
    ).toBeInTheDocument();
  });

  it('uses the singular piece label for a single article', async () => {
    serve([buildArticle()]);
    await renderPage();
    expect(screen.getByText('1 piece')).toBeInTheDocument();
  });

  it('renders one row per article with type chip, summary and published date', async () => {
    serve([buildArticle({ title: 'Fixture weekly briefing' })]);
    await renderPage();
    const article = row('Fixture weekly briefing');
    expect(article).toHaveAttribute('data-article-type', 'weekly_briefing');
    expect(within(article).getByRole('link', { name: 'Fixture weekly briefing' })).toHaveAttribute(
      'href',
      '/analysis/fixture-briefing',
    );
    expect(within(article).getByText('Weekly briefing')).toBeInTheDocument();
    expect(within(article).getByText('Fixture summary of the week.')).toBeInTheDocument();
    expect(within(article).getByText('By Policai')).toBeInTheDocument();
    const published = within(article).getByText('1 March 2026');
    expect(published.closest('time')).toHaveAttribute('datetime', '2026-03-01');
  });

  it('shows the updated date only when the article was updated', async () => {
    serve([buildArticle({ updatedAt: '2026-03-15' })]);
    await renderPage();
    const updated = screen.getByText(/Updated/);
    const time = updated.querySelector('time') as HTMLElement;
    expect(time).toHaveAttribute('datetime', '2026-03-15');
    expect(time).toHaveTextContent('15 March 2026');
  });

  it('omits the updated date when the article was never updated', async () => {
    serve([buildArticle()]);
    await renderPage();
    expect(screen.queryByText(/Updated/)).toBeNull();
  });

  it('flags a source under review when flagged', async () => {
    serve([buildArticle({ sourceUnderReview: true })]);
    await renderPage();
    expect(screen.getByText('Source under review')).toBeInTheDocument();
  });

  it('withholds the source-under-review flag otherwise', async () => {
    serve([buildArticle()]);
    await renderPage();
    expect(screen.queryByText('Source under review')).toBeNull();
  });

  it('links a thumbnail for illustrated articles and a spacer otherwise', async () => {
    serve([
      buildArticle({ slug: 'fixture-illustrated', title: 'Fixture illustrated', image: IMAGE }),
      buildArticle({ slug: 'fixture-plain', title: 'Fixture plain' }),
    ]);
    await renderPage();
    const illustrated = row('Fixture illustrated');
    const thumb = illustrated.querySelector('img') as HTMLImageElement;
    expect(thumb).not.toBeNull();
    expect(thumb).toHaveAttribute('alt', 'A fixture courtroom');
    expect(thumb).toHaveAttribute('width', '2048');
    expect(thumb).toHaveAttribute('height', '1365');
    const thumbLink = thumb.closest('a') as HTMLAnchorElement;
    expect(thumbLink).toHaveAttribute('href', '/analysis/fixture-illustrated');
    expect(thumbLink).toHaveAttribute('tabindex', '-1');
    expect(thumbLink).toHaveAttribute('aria-hidden', 'true');

    const plain = row('Fixture plain');
    expect(plain.querySelector('img')).toBeNull();
    expect(plain.querySelector('span[aria-hidden="true"].hidden')).not.toBeNull();
  });

  it('offers the format filter navigation with All active by default', async () => {
    serve([buildArticle()]);
    await renderPage();
    const nav = screen.getByRole('navigation', { name: 'Filter by format' });
    expect(within(nav).getByRole('link', { name: 'All' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Weekly briefing' })).toHaveAttribute(
      'href',
      '/analysis?type=weekly_briefing',
    );
    expect(within(nav).getByRole('link', { name: 'Instrument note' })).toHaveAttribute(
      'href',
      '/analysis?type=instrument_note',
    );
    expect(within(nav).getByRole('link', { name: 'Explainer' })).toHaveAttribute(
      'href',
      '/analysis?type=explainer',
    );
  });

  it('hides other formats and reports the gap for a requested unpublished format', async () => {
    query = 'type=explainer';
    serve([buildArticle()]);
    const { container } = await renderPage();
    const style = container.querySelector('style');
    expect(style).not.toBeNull();
    expect(style?.textContent).toContain('[data-article-type]:not([data-article-type="explainer"])');
    expect(screen.getByText('No published explainer yet')).toBeInTheDocument();
    expect(screen.getByText('Showing 0 of 1 piece · explainer')).toBeInTheDocument();
  });

  it('counts pieces per format on the pills and the summary line', async () => {
    serve([
      buildArticle({ slug: 'briefing-one' }),
      buildArticle({ slug: 'briefing-two' }),
      buildArticle({ slug: 'explainer-one', type: 'explainer' }),
    ]);
    await renderPage();
    const nav = screen.getByRole('navigation', { name: 'Filter by format' });
    expect(nav).toHaveTextContent('Weekly briefing2');
    expect(nav).toHaveTextContent('Explainer1');
    expect(screen.getByText('Showing 3 of 3 pieces · all formats')).toBeInTheDocument();
  });

  it('shows the empty state with register and this-week links', async () => {
    serve([]);
    await renderPage();
    expect(screen.getByText('No published analysis yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'register' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'this week' })).toHaveAttribute('href', '/this-week');
    expect(screen.getByRole('link', { name: 'analysis feed' })).toHaveAttribute(
      'href',
      '/analysis/feed.xml',
    );
  });
});