import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleView } from '@/lib/data-service';
import { ARTICLE_DISCLOSURE, ARTICLE_NOTICE } from '@/lib/articles';
import { SITE_ATOM_FEEDS, SITE_SHARE_IMAGE, SITE_URL } from '@/lib/site-seo';
import { buildPolicy } from '@/test/factories';
import type { ArticleImage, Policy, PublishedArticle, TimelineFigure, WithdrawnArticle } from '@/types';

const { getArticleBySlug, getArticles, getPolicies } = vi.hoisted(() => ({
  getArticleBySlug: vi.fn(),
  getArticles: vi.fn(),
  getPolicies: vi.fn(),
}));

vi.mock('@/lib/data-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/data-service')>();
  return { ...actual, getArticleBySlug, getArticles, getPolicies };
});

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const IMAGE: ArticleImage = {
  src: '/images/articles/fixture-explainer/lead.jpg',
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

const TIMELINE: TimelineFigure = {
  kind: 'timeline',
  title: 'Fixture timeline',
  alt: 'Fixture timeline alt text',
  caption: 'Fixture caption.',
  sources: ['https://www.example.gov.au/fixture'],
  cites: ['policy-1'],
  asAt: '2026-03-01',
  entries: [{ date: '2026-02-01', precision: 'day', title: 'Fixture milestone' }],
};

function buildArticle(
  overrides: Partial<ArticleView<PublishedArticle>> = {},
): ArticleView<PublishedArticle> {
  return {
    slug: 'fixture-explainer',
    type: 'explainer',
    title: 'Fixture explainer',
    summary: 'Fixture summary of the piece.',
    status: 'published',
    publishedAt: '2026-03-01',
    cites: ['policy-1'],
    sources: ['https://www.example.gov.au/fixture'],
    corrections: [],
    body: '',
    blocks: [],
    citations: [{ policyId: 'policy-1', state: 'current', title: 'National AI Ethics Framework' }],
    sourceUnderReview: false,
    registerCharts: {},
    ...overrides,
  };
}

function buildWithdrawn(
  overrides: Partial<ArticleView<WithdrawnArticle>> = {},
): ArticleView<WithdrawnArticle> {
  return {
    slug: 'fixture-withdrawn',
    type: 'instrument_note',
    title: 'Fixture withdrawn note',
    summary: 'Fixture withdrawn summary.',
    status: 'withdrawn',
    publishedAt: '2026-01-10',
    withdrawnAt: '2026-02-10',
    withdrawnReason: 'The fixture source was corrected.',
    cites: [],
    sources: [],
    corrections: [],
    body: '',
    blocks: [],
    citations: [],
    sourceUnderReview: false,
    registerCharts: {},
    ...overrides,
  };
}

function serve(
  article: ArticleView | null,
  others: ArticleView<PublishedArticle>[] = [],
  policies: Policy[] = [buildPolicy()],
) {
  getArticleBySlug.mockResolvedValue(article);
  getArticles.mockResolvedValue(others);
  getPolicies.mockResolvedValue(policies);
}

async function renderArticle(slug = 'fixture-explainer') {
  const { default: ArticlePage } = await import('./page');
  render(await ArticlePage({ params: Promise.resolve({ slug }) }));
}

function section(name: string): HTMLElement {
  return screen.getByRole('heading', { level: 2, name }).closest('section') as HTMLElement;
}

describe('analysis detail page', () => {
  beforeEach(() => {
    serve(buildArticle());
  });

  it('pre-renders one page per published piece', async () => {
    serve(null, [
      buildArticle(),
      buildArticle({ slug: 'second-piece', title: 'Second piece' }),
    ]);
    const { generateStaticParams } = await import('./page');
    expect(await generateStaticParams()).toEqual([{ slug: 'fixture-explainer' }, { slug: 'second-piece' }]);
  });

  it('404s an unknown piece and reports a not-found title in metadata', async () => {
    serve(null);
    const { generateMetadata, default: ArticlePage } = await import('./page');
    await expect(ArticlePage({ params: Promise.resolve({ slug: 'not-a-piece' }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    expect(await generateMetadata({ params: Promise.resolve({ slug: 'not-a-piece' }) })).toEqual({
      title: 'Analysis not found',
    });
  });

  it('marks a withdrawn piece out of the search index in metadata', async () => {
    serve(buildWithdrawn());
    const { generateMetadata } = await import('./page');
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'fixture-withdrawn' }) });
    expect(metadata.title).toBe('Withdrawn: Fixture withdrawn note');
    expect(metadata.robots).toEqual({ index: false });
  });

  it('replaces the withdrawn piece body with its withdrawal status', async () => {
    serve(buildWithdrawn());
    await renderArticle('fixture-withdrawn');

    expect(screen.getByRole('heading', { level: 1, name: 'Fixture withdrawn note' })).toBeInTheDocument();
    const status = screen.getByRole('status');
    expect(within(status).getByText(/Withdrawn on/)).toBeInTheDocument();
    expect(within(status).getByText('The fixture source was corrected.')).toBeInTheDocument();
    expect(document.querySelector('time[dateTime="2026-02-10"]')).not.toBeNull();
    expect(document.querySelector('time[dateTime="2026-01-10"]')).not.toBeNull();
    expect(screen.getByText(/First published/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All analysis' })).toHaveAttribute('href', '/analysis');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    expect(document.querySelector('script[type="application/ld+json"]')).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'About this piece' })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: 'Keep track' })).toBeNull();
  });

  it('describes a published piece in metadata with a canonical path, feeds and share card', async () => {
    const { generateMetadata } = await import('./page');
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'fixture-explainer' }) });

    expect(metadata.title).toBe('Fixture explainer');
    expect(metadata.description).toBe('Fixture summary of the piece.');
    expect(metadata.alternates?.canonical).toBe('/analysis/fixture-explainer');
    expect(metadata.alternates?.types?.['application/atom+xml']).toEqual(SITE_ATOM_FEEDS);
    expect(metadata.openGraph).toMatchObject({
      type: 'article',
      url: `${SITE_URL}/analysis/fixture-explainer`,
      title: 'Fixture explainer',
      description: 'Fixture summary of the piece.',
      images: [SITE_SHARE_IMAGE],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'Fixture explainer',
      images: [SITE_SHARE_IMAGE],
    });
  });

  it('shares the lead image as the open graph card when the piece has one', async () => {
    serve(buildArticle({ image: IMAGE }));
    const { generateMetadata } = await import('./page');
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'fixture-explainer' }) });
    expect(metadata.openGraph).toMatchObject({
      images: [{ url: `${SITE_URL}${IMAGE.src}`, width: 2048, height: 1365, alt: IMAGE.alt }],
    });
    expect(metadata.twitter).toMatchObject({
      images: [{ url: `${SITE_URL}${IMAGE.src}`, width: 2048, height: 1365, alt: IMAGE.alt }],
    });
  });

  it('builds the article JSON-LD from public citations and escapes markup', async () => {
    serve(
      buildArticle({
        title: 'Fixture <explainer>',
        updatedAt: '2026-03-15',
        citations: [
          { policyId: 'policy-1', state: 'current', title: 'National AI Ethics Framework' },
          { policyId: 'policy-2', state: 'review_due', title: 'Second framework' },
          { policyId: 'policy-3', state: 'not_public' },
        ],
      }),
    );
    await renderArticle();

    const script = document.querySelector('script[type="application/ld+json"]');
    expect(script?.textContent).not.toContain('<');
    expect(JSON.parse(script?.textContent ?? '{}')).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: 'Fixture <explainer>',
      description: 'Fixture summary of the piece.',
      url: `${SITE_URL}/analysis/fixture-explainer`,
      datePublished: '2026-03-01',
      dateModified: '2026-03-15',
      articleSection: 'Explainer',
      author: { '@type': 'Organization', name: 'Policai', url: SITE_URL },
      publisher: { '@type': 'Organization', name: 'Policai', url: SITE_URL },
      citation: [
        `${SITE_URL}/policies/policy-1`,
        `${SITE_URL}/policies/policy-2`,
        'https://www.example.gov.au/fixture',
      ],
    });
    expect(JSON.parse(script?.textContent ?? '{}').image).toBeUndefined();
  });

  it('embeds the lead image licence details in the JSON-LD', async () => {
    serve(buildArticle({ image: IMAGE }));
    await renderArticle();

    const script = document.querySelector('script[type="application/ld+json"]');
    expect(JSON.parse(script?.textContent ?? '{}').image).toMatchObject({
      '@type': 'ImageObject',
      url: `${SITE_URL}${IMAGE.src}`,
      width: 2048,
      height: 1365,
      caption: IMAGE.alt,
      license: IMAGE.licenceUrl,
      creditText: 'Fixture courtroom by Jane Citizen',
      acquireLicensePage: IMAGE.sourceUrl,
    });
  });

  it('heads the piece with its title, summary, byline and publication dates', async () => {
    serve(buildArticle({ updatedAt: '2026-03-15' }));
    await renderArticle();

    expect(screen.getByRole('heading', { level: 1, name: 'Fixture explainer' })).toBeInTheDocument();
    expect(screen.getByText('Fixture summary of the piece.')).toBeInTheDocument();
    expect(screen.getByText('By Policai')).toBeInTheDocument();
    expect(document.querySelector('time[dateTime="2026-03-01"]')).not.toBeNull();
    expect(document.querySelector('time[dateTime="2026-03-15"]')).not.toBeNull();
    expect(screen.getByText(/Published/)).toBeInTheDocument();
    expect(screen.getByText(/Updated/)).toBeInTheDocument();
  });

  it('holds back the updated date when the piece was never updated', async () => {
    await renderArticle();
    expect(document.querySelector('time[dateTime="2026-03-01"]')).not.toBeNull();
    expect(screen.queryByText(/Updated/)).toBeNull();
  });

  it('renders the lead image with its attribution', async () => {
    serve(buildArticle({ image: IMAGE }));
    await renderArticle();

    const img = screen.getByRole('img', { name: IMAGE.alt });
    expect(img).toHaveAttribute('width', '2048');
    expect(img).toHaveAttribute('height', '1365');
    expect(screen.getByRole('link', { name: 'Fixture courtroom' })).toHaveAttribute(
      'href',
      IMAGE.sourceUrl,
    );
  });

  it('renders no lead image for an unillustrated piece', async () => {
    await renderArticle();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('warns readers when a cited record is under review', async () => {
    serve(buildArticle({ sourceUnderReview: true }));
    await renderArticle();
    expect(screen.getByText('Source under review')).toBeInTheDocument();
  });

  it('holds back the review banner for a piece whose records are current', async () => {
    await renderArticle();
    expect(screen.queryByText('Source under review')).toBeNull();
  });

  it('links body text to public records only', async () => {
    serve(
      buildArticle({
        blocks: [
          {
            kind: 'prose',
            markdown:
              'See [the framework](/policies/policy-1) and [the withheld record](/policies/withheld-1).',
          },
        ],
      }),
    );
    await renderArticle();

    expect(screen.getByRole('link', { name: 'the framework' })).toHaveAttribute(
      'href',
      '/policies/policy-1',
    );
    expect(screen.getByText(/the withheld record/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'the withheld record' })).toBeNull();
  });

  it('renders figure blocks with their kind and number', async () => {
    serve(buildArticle({ blocks: [{ kind: 'figure', number: 1, figure: TIMELINE }] }));
    await renderArticle();

    expect(screen.getByRole('figure')).toBeInTheDocument();
    expect(screen.getByText('Figure 1 · Timeline')).toBeInTheDocument();
  });

  it('shows the AI disclosure and not-legal-advice notices', async () => {
    await renderArticle();

    const notices = screen.getByRole('complementary', { name: 'About this piece' });
    expect(within(notices).getByText(ARTICLE_DISCLOSURE)).toBeInTheDocument();
    expect(within(notices).getByText(ARTICLE_NOTICE)).toBeInTheDocument();
  });

  it('lists corrections and updates when the piece carries any', async () => {
    serve(buildArticle({ corrections: [{ date: '2026-04-02', text: 'Fixed the fixture date.' }] }));
    await renderArticle();

    const corrections = section('Corrections and updates');
    expect(within(corrections).getByText('Fixed the fixture date.')).toBeInTheDocument();
    expect(document.querySelector('time[dateTime="2026-04-02"]')).not.toBeNull();
  });

  it('omits the corrections section for a piece without corrections', async () => {
    await renderArticle();
    expect(screen.queryByRole('heading', { level: 2, name: 'Corrections and updates' })).toBeNull();
  });

  it('lists cited register records by state', async () => {
    serve(
      buildArticle({
        citations: [
          { policyId: 'policy-1', state: 'current', title: 'National AI Ethics Framework' },
          { policyId: 'policy-2', state: 'review_due', title: 'Second framework' },
          { policyId: 'policy-3', state: 'not_public' },
        ],
      }),
    );
    await renderArticle();

    const cited = section('Cited register records');
    expect(within(cited).getByRole('link', { name: 'National AI Ethics Framework' })).toHaveAttribute(
      'href',
      '/policies/policy-1',
    );
    expect(within(cited).getByRole('link', { name: 'Second framework' })).toHaveAttribute(
      'href',
      '/policies/policy-2',
    );
    expect(within(cited).getByText('Review due')).toBeInTheDocument();
    expect(within(cited).getByText('Register record under review')).toBeInTheDocument();
    expect(within(cited).queryByRole('link', { name: 'policy-3' })).toBeNull();
  });

  it('lists official sources as external links', async () => {
    await renderArticle();

    const sources = section('Official sources');
    const link = within(sources).getByRole('link', { name: 'https://www.example.gov.au/fixture' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('omits the official sources section for a piece without sources', async () => {
    serve(buildArticle({ sources: [] }));
    await renderArticle();
    expect(screen.queryByRole('heading', { level: 2, name: 'Official sources' })).toBeNull();
  });

  it('offers the closest other pieces first in More analysis', async () => {
    serve(
      buildArticle({ cites: ['policy-1', 'policy-2'] }),
      [
        buildArticle({
          slug: 'other-zero',
          title: 'Other zero',
          cites: ['policy-9'],
          publishedAt: '2026-06-01',
        }),
        buildArticle({
          slug: 'other-two',
          title: 'Other two',
          cites: ['policy-1', 'policy-2'],
          publishedAt: '2026-01-01',
        }),
        buildArticle({
          slug: 'other-one',
          title: 'Other one',
          cites: ['policy-1'],
          publishedAt: '2026-02-01',
        }),
      ],
    );
    await renderArticle();

    const more = section('More analysis');
    expect(
      within(more)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Other two', 'Other one', 'Other zero']);
    expect(within(more).getByText(/Shares 2 cited records/)).toBeInTheDocument();
    expect(within(more).getByText(/Shares a cited record/)).toBeInTheDocument();
    expect(within(more).queryByText('Fixture explainer')).toBeNull();
  });

  it('omits More analysis when no other piece is published', async () => {
    await renderArticle();
    expect(screen.queryByRole('heading', { level: 2, name: 'More analysis' })).toBeNull();
  });

  it('keeps track of the cited records and offers the analysis feed', async () => {
    await renderArticle();

    const keepTrack = section('Keep track');
    expect(within(keepTrack).getByRole('link', { name: 'New analysis by RSS' })).toHaveAttribute(
      'href',
      '/analysis/feed.xml',
    );
    expect(within(keepTrack).getByRole('button', { name: 'Follow Federal' })).toBeInTheDocument();
    expect(within(keepTrack).getByRole('link', { name: 'Federal developments feed' })).toBeInTheDocument();
  });
});