import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChunksManifest, PolicyChunkBundle } from '@/lib/chunks/types';
import type { ArticleView } from '@/lib/data-service';
import { SITE_ATOM_FEEDS, SITE_SHARE_IMAGE } from '@/lib/site-seo';
import type { Legislative } from '@/lib/legislation/model';
import type { RuleScope } from '@/lib/rule-finder/scope';
import { parseSiteReuse } from '@/lib/watch-coverage/site-reuse';
import { buildPolicy } from '@/test/factories';
import type { Policy, PublicCourtRequirement } from '@/types';
import { getPolicyTypeName } from '@/types';

const {
  getPolicyById,
  getPolicies,
  getArticles,
  getSiteReuse,
  getRuleScopes,
  getChunksManifest,
  getChunkReuseOverrides,
  getPublicPolicyChunkBundle,
  getPublicCourtRequirements,
} = vi.hoisted(() => ({
  getPolicyById: vi.fn(),
  getPolicies: vi.fn(),
  getArticles: vi.fn(),
  getSiteReuse: vi.fn(),
  getRuleScopes: vi.fn(),
  getChunksManifest: vi.fn(),
  getChunkReuseOverrides: vi.fn(),
  getPublicPolicyChunkBundle: vi.fn(),
  getPublicCourtRequirements: vi.fn(),
}));

vi.mock('@/lib/data-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/data-service')>();
  return { ...actual, getPolicyById, getPolicies, getArticles, getSiteReuse, getRuleScopes };
});

vi.mock('@/lib/chunks/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/chunks/store')>();
  return { ...actual, getChunksManifest, getChunkReuseOverrides, getPublicPolicyChunkBundle };
});

vi.mock('@/lib/court-requirements', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/court-requirements')>();
  return { ...actual, getPublicCourtRequirements };
});

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const MANIFEST: ChunksManifest = {
  schemaVersion: 1,
  generatedAt: '2026-12-03T00:00:00.000Z',
  embeddingModel: 'fixture-model',
  embeddingDimensions: 1024,
  entries: [],
};

const BILL: Legislative = {
  kind: 'bill',
  ref: { register: 'aph', billId: 'r1' },
  origin: 'government',
  events: [
    {
      date: '2026-02-01',
      precision: 'day',
      event: { kind: 'introduced', chamber: 'lower' },
      source: { url: 'https://www.aph.gov.au/Parliamentary_Business/Fixture' },
    },
  ],
};

const REVIEWED_SCOPE: RuleScope = {
  policyId: 'policy-1',
  kind: 'rule',
  legalForce: 'government_mandatory',
  appliesTo: ['commonwealth_entity'],
  scope: {
    quote: 'This Framework applies to every Commonwealth entity.',
    pinpoint: 's 4',
    url: 'https://example.gov.au/policies/national-ai-ethics-framework#s-4',
  },
  review: {
    status: 'reviewed',
    draftedBy: 'Fixture editor',
    draftedAt: '2026-08-01',
    reviewedBy: 'Fixture reviewer',
    reviewedAt: '2026-08-02',
  },
};

function buildRequirement(overrides: Partial<PublicCourtRequirement> = {}): PublicCourtRequirement {
  return {
    id: 'requirement-1',
    policyId: 'policy-1',
    actor: 'Legal practitioners',
    modality: 'must',
    action: 'Disclose any use of AI in the filing.',
    conditions: ['When filing a contest'],
    exceptions: ['Where disclosure would prejudice the proceeding'],
    topics: [],
    source: {
      url: 'https://www.fedcourt.gov.au/gpn-ai',
      contentHash: 'a'.repeat(64),
      locator: 'para 12',
      quote: 'Practitioners must disclose any use of AI.',
    },
    extraction: { method: 'manual', extractedAt: '2026-08-26T00:00:00Z', extractedBy: 'Fixture editor' },
    verification: { status: 'verified', reviewedAt: '2026-08-26T01:00:00Z', reviewedBy: 'Fixture reviewer' },
    policy: {
      id: 'policy-1',
      title: 'National AI Ethics Framework',
      jurisdiction: 'federal',
      agencies: ['Department of Industry'],
      status: 'active',
      lastReviewedAt: '2026-07-10',
    },
    ...overrides,
  };
}

function buildArticle(slug = 'fixture-analysis'): ArticleView {
  return {
    slug,
    type: 'explainer',
    title: 'How the Framework reaches government bodies',
    summary: 'There is no single national rule.',
    status: 'published',
    publishedAt: '2026-10-17',
    cites: ['policy-1'],
    sources: ['https://www.example.gov.au/policies/national-ai-ethics-framework'],
    corrections: [],
    body: '',
    blocks: [],
    citations: [],
    sourceUnderReview: false,
    registerCharts: {},
  };
}

function serve(policy: Policy | null = buildPolicy()) {
  getPolicyById.mockResolvedValue(policy);
  getPolicies.mockResolvedValue(policy ? [policy] : []);
  getArticles.mockResolvedValue([]);
  getSiteReuse.mockResolvedValue([]);
  getRuleScopes.mockResolvedValue([]);
  getChunksManifest.mockResolvedValue(MANIFEST);
  getChunkReuseOverrides.mockResolvedValue([]);
  getPublicCourtRequirements.mockResolvedValue([]);
  getPublicPolicyChunkBundle.mockResolvedValue({
    schemaVersion: 1,
    policyId: policy?.id ?? 'policy-1',
    policyTitle: policy?.title ?? 'Fixture',
    jurisdiction: policy?.jurisdiction ?? 'federal',
    policyType: policy?.type ?? 'framework',
    legalForce: null,
    sourceUrl: policy?.sourceUrl ?? 'https://example.gov.au/policy',
    sourceContentHash: 'a'.repeat(64),
    reproductionTier: 'pinpoint_excerpt',
    licenceLabel: '',
    generatedAt: '2026-12-04T00:00:00.000Z',
    chunkCount: 0,
    chunks: [],
  } satisfies PolicyChunkBundle);
}

async function renderPolicy(id = 'policy-1') {
  const { default: PolicyDetailPage } = await import('./page');
  render(await PolicyDetailPage({ params: Promise.resolve({ id }) }));
}

function section(name: string): HTMLElement {
  return screen.getByRole('heading', { level: 2, name }).closest('section') as HTMLElement;
}

describe('policy detail page', () => {
  beforeEach(() => {
    serve();
  });

  it('pre-renders one page per register record', async () => {
    const policies = [buildPolicy(), buildPolicy({ id: 'policy-2', title: 'Second framework' })];
    getPolicyById.mockResolvedValue(policies[0]);
    getPolicies.mockResolvedValue(policies);
    const { generateStaticParams } = await import('./page');
    expect(await generateStaticParams()).toEqual([{ id: 'policy-1' }, { id: 'policy-2' }]);
  });

  it('404s an unknown record and reports a not-found title in metadata', async () => {
    serve(null);
    const { generateMetadata, default: PolicyDetailPage } = await import('./page');
    await expect(PolicyDetailPage({ params: Promise.resolve({ id: 'not-a-record' }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    expect(await generateMetadata({ params: Promise.resolve({ id: 'not-a-record' }) })).toEqual({
      title: 'Policy not found',
    });
  });

  it('describes the record in metadata with a canonical path, feeds and share card', async () => {
    const { generateMetadata } = await import('./page');
    const metadata = await generateMetadata({ params: Promise.resolve({ id: 'policy-1' }) });

    expect(metadata.title).toBe('National AI Ethics Framework (Federal)');
    expect(metadata.description).toBe(
      'A framework for safe and responsible AI use across government. Federal framework.',
    );
    expect(metadata.alternates?.canonical).toBe('/policies/policy-1');
    expect(metadata.alternates?.types?.['application/atom+xml']).toEqual(SITE_ATOM_FEEDS);
    expect(metadata.openGraph).toMatchObject({
      type: 'article',
      url: 'https://policai.org/policies/policy-1',
      title: 'National AI Ethics Framework (Federal)',
      siteName: 'Policai',
      locale: 'en_AU',
      images: [SITE_SHARE_IMAGE],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'National AI Ethics Framework (Federal)',
      images: [SITE_SHARE_IMAGE],
    });
  });

  it('names the record’s tags and jurisdiction as keywords', async () => {
    serve(buildPolicy({ jurisdiction: 'nsw', tags: ['ai', 'ethics', 'health'] }));
    const { generateMetadata } = await import('./page');
    const metadata = await generateMetadata({ params: Promise.resolve({ id: 'policy-1' }) });
    expect(metadata.keywords).toEqual(['ai', 'ethics', 'health', 'New South Wales', 'Australian AI policy']);
  });

  it('links the breadcrumb back through the jurisdiction and instrument type', async () => {
    serve(buildPolicy({ jurisdiction: 'nsw' }));
    await renderPolicy();

    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(breadcrumb).getByRole('link', { name: 'Register' })).toHaveAttribute('href', '/');
    expect(within(breadcrumb).getByRole('link', { name: 'New South Wales' })).toHaveAttribute(
      'href',
      '/?jurisdiction=nsw',
    );
    expect(within(breadcrumb).getByRole('link', { name: getPolicyTypeName('framework') })).toHaveAttribute(
      'href',
      '/?type=framework',
    );
  });

  it('keeps markup out of the JSON-LD graph', async () => {
    serve(buildPolicy({ title: 'AI <Framework> rules' }));
    await renderPolicy();

    const script = document.querySelector('script[type="application/ld+json"]');
    expect(script?.textContent).not.toContain('<');
    const graph = JSON.parse(script?.textContent ?? '{}') as { '@graph': Array<Record<string, unknown>> };
    expect(graph['@graph'].map((node) => node['@type'])).toEqual(['CreativeWork', 'BreadcrumbList']);
    expect(graph['@graph'][0]).toMatchObject({
      '@id': 'https://policai.org/policies/policy-1#record',
      name: 'AI <Framework> rules',
      url: 'https://policai.org/policies/policy-1',
      isBasedOn: 'https://example.gov.au/policies/national-ai-ethics-framework',
      genre: getPolicyTypeName('framework'),
      spatialCoverage: { '@type': 'AdministrativeArea', name: 'Australia' },
    });
    expect(graph['@graph'][1]).toMatchObject({
      itemListElement: [
        { position: 1, name: 'Register', item: 'https://policai.org' },
        { position: 2, name: 'Federal', item: 'https://policai.org/?jurisdiction=federal' },
        { position: 3, name: 'AI <Framework> rules', item: 'https://policai.org/policies/policy-1' },
      ],
    });
  });

  it('builds the public chunk bundle from the record’s own reads', async () => {
    const siteReuse = parseSiteReuse([
      {
        host: 'example.gov.au',
        status: 'stated',
        terms: { kind: 'creative_commons', licence: 'CC-BY-4.0' },
        termsUrl: 'https://example.gov.au/copyright',
        checkedAt: '2026-10-22',
      },
    ]);
    getSiteReuse.mockResolvedValue(siteReuse);
    getRuleScopes.mockResolvedValue([REVIEWED_SCOPE]);
    getChunkReuseOverrides.mockResolvedValue([]);

    await renderPolicy();

    expect(getChunksManifest).toHaveBeenCalledOnce();
    expect(getChunkReuseOverrides).toHaveBeenCalledOnce();
    expect(getPublicPolicyChunkBundle).toHaveBeenCalledWith({
      policy: expect.objectContaining({ id: 'policy-1' }),
      courtRequirements: [],
      ruleScope: REVIEWED_SCOPE,
      siteReuse,
      overrides: [],
    });
  });

  it('reads court requirements only for a practice note', async () => {
    await renderPolicy();
    expect(getPublicCourtRequirements).not.toHaveBeenCalled();

    serve(buildPolicy({ type: 'practice_note' }));
    await renderPolicy();
    expect(getPublicCourtRequirements).toHaveBeenCalledWith({ policyId: 'policy-1' });
  });

  it('shows a practice note’s verified requirements under the requirements tab', async () => {
    serve(buildPolicy({ type: 'practice_note' }));
    getPublicCourtRequirements.mockResolvedValue([buildRequirement()]);
    await renderPolicy();

    expect(screen.queryByText('Disclose any use of AI in the filing.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Key requirements' }));

    const region = screen.getByRole('region', { name: /Verified requirements from/ });
    expect(within(region).getByText('Verified requirements (1)')).toBeInTheDocument();
    expect(within(region).getByText('Must')).toBeInTheDocument();
    expect(within(region).getByText('Disclose any use of AI in the filing.')).toBeInTheDocument();
    expect(within(region).getByText('Applies to: Legal practitioners')).toBeInTheDocument();
    expect(within(region).getByText('Condition: When filing a contest')).toBeInTheDocument();
    expect(
      within(region).getByText('Exception: Where disclosure would prejudice the proceeding'),
    ).toBeInTheDocument();
    expect(within(region).getByText('para 12')).toBeInTheDocument();
  });

  it('omits the verified requirements region when a practice note has none', async () => {
    serve(buildPolicy({ type: 'practice_note' }));
    await renderPolicy();
    fireEvent.click(screen.getByRole('tab', { name: 'Key requirements' }));
    expect(screen.queryByRole('region', { name: /Verified requirements from/ })).not.toBeInTheDocument();
  });

  it('shows the progress panel only for a record with a legislative history', async () => {
    expect(screen.queryByRole('heading', { level: 2, name: 'Progress' })).not.toBeInTheDocument();

    serve(buildPolicy({ legislative: BILL }));
    await renderPolicy();

    const progress = section('Progress');
    expect(within(progress).getByText('Introduced in the House of Representatives')).toBeInTheDocument();
    expect(within(progress).getByText('Passes the Senate')).toBeInTheDocument();
  });

  it('states the source site’s reuse terms when the host states them', async () => {
    getSiteReuse.mockResolvedValue(
      parseSiteReuse([
        {
          host: 'example.gov.au',
          status: 'stated',
          terms: { kind: 'creative_commons', licence: 'CC-BY-4.0' },
          termsUrl: 'https://example.gov.au/copyright',
          checkedAt: '2026-10-22',
        },
      ]),
    );
    await renderPolicy();
    expect(screen.getByText('Site reuse terms').nextElementSibling).toHaveTextContent('CC BY 4.0');
  });

  it('holds back reuse terms for a host with no statement', async () => {
    getSiteReuse.mockResolvedValue(
      parseSiteReuse([
        { host: 'example.gov.au', status: 'not_stated', note: 'No statement found', checkedAt: '2026-10-22' },
      ]),
    );
    await renderPolicy();
    expect(screen.queryByText('Site reuse terms')).not.toBeInTheDocument();
  });

  it('asks the analysis index for the records citing this one', async () => {
    await renderPolicy();
    expect(getArticles).toHaveBeenCalledWith({ citing: 'policy-1' });
    expect(screen.getByText('No published analysis cites this record yet.')).toBeInTheDocument();
  });

  it('lists the published analysis citing the record', async () => {
    getArticles.mockResolvedValue([buildArticle()]);
    await renderPolicy();

    const citing = section('Analysis citing this record');
    expect(
      within(citing).getByRole('link', { name: 'How the Framework reaches government bodies' }),
    ).toHaveAttribute('href', '/analysis/fixture-analysis');
    expect(within(citing).queryByText('No published analysis cites this record yet.')).not.toBeInTheDocument();
  });

  it('names the audience from a reviewed rule scope', async () => {
    getRuleScopes.mockResolvedValue([REVIEWED_SCOPE]);
    await renderPolicy();

    const audience = section('Who this applies to');
    expect(within(audience).getByText('Legal force')).toBeInTheDocument();
    expect(within(audience).getByText('Mandatory for government.')).toBeInTheDocument();
    expect(within(audience).getByText('Australian Government entities')).toBeInTheDocument();
    expect(within(audience).getByText('“This Framework applies to every Commonwealth entity.”')).toBeInTheDocument();
    expect(within(audience).getByRole('link', { name: 's 4' })).toHaveAttribute(
      'href',
      'https://example.gov.au/policies/national-ai-ethics-framework#s-4',
    );
  });

  it('holds back the audience while the rule scope is still a draft', async () => {
    getRuleScopes.mockResolvedValue([
      { ...REVIEWED_SCOPE, review: { status: 'draft', draftedBy: 'Fixture editor', draftedAt: '2026-08-01' } },
    ]);
    await renderPolicy();
    expect(screen.queryByRole('heading', { level: 2, name: 'Who this applies to' })).not.toBeInTheDocument();
  });

  it('links the superseded banner to the published replacement record', async () => {
    const superseded = buildPolicy({ status: 'superseded', supersededBy: 'policy-2' });
    const replacement = buildPolicy({ id: 'policy-2', title: 'Guidance for AI Adoption' });
    getPolicyById.mockResolvedValue(superseded);
    getPolicies.mockResolvedValue([superseded, replacement]);
    await renderPolicy();

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(
      'This instrument has been superseded by Guidance for AI Adoption and is retained for the historical record.',
    );
    expect(within(banner).getByRole('link', { name: 'Guidance for AI Adoption' })).toHaveAttribute(
      'href',
      '/policies/policy-2',
    );
  });

  it('holds back the replacement link when the successor is not a public record', async () => {
    const superseded = buildPolicy({ status: 'superseded', supersededBy: 'policy-2' });
    getPolicyById.mockResolvedValue(superseded);
    getPolicies.mockResolvedValue([superseded]);
    await renderPolicy();

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(
      'This instrument has been superseded and is retained for the historical record.',
    );
    expect(within(banner).queryByRole('link')).toBeNull();
  });

  it('offers the register feed and the record citation', async () => {
    await renderPolicy();

    const keepTrack = section('Keep track');
    expect(within(keepTrack).getByRole('link', { name: 'New developments by RSS' })).toHaveAttribute(
      'href',
      '/feed.xml',
    );
    expect(within(keepTrack).getByRole('link', { name: 'Following' })).toHaveAttribute('href', '/following');

    expect(section('Cite this record')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy the Policai record link' })).toBeInTheDocument();
  });
});