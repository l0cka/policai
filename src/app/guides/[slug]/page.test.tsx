import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GuideDetail,
  GuideInstrument,
  GuideObligation,
  GuideSummary,
} from '@/lib/guides';

const { getGuideBySlug, getGuides } = vi.hoisted(() => ({
  getGuideBySlug: vi.fn(),
  getGuides: vi.fn(),
}));

vi.mock('@/lib/guides', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/guides')>();
  return { ...actual, getGuideBySlug, getGuides };
});

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef01';

const AUDIT_CTA = {
  packUrl: 'https://audit.policai.org/packs/court-ai-rules',
  demoUrl: 'https://audit.policai.org/demo',
  packLabel: 'Get the Court AI Audit Pack',
  demoLabel: 'See the demo',
  heading: 'Export this sector',
  description: 'Fixture CTA description.',
};

function buildInstrument(overrides: Partial<GuideInstrument> = {}): GuideInstrument {
  return {
    id: 'fixture-direction',
    title: 'Fixture AI direction',
    jurisdiction: 'federal',
    type: 'guideline',
    status: 'active',
    effectiveDate: '2026-03-01',
    dates: [{ type: 'effective', date: '2026-03-01', precision: 'day', primary: true }],
    agencies: ['Fixture regulator'],
    description: 'Fixture instrument description.',
    sourceUrl: 'https://www.example.gov.au/fixture-direction',
    contentHash: null,
    verificationStatus: 'verified',
    ...overrides,
  };
}

function buildObligation(overrides: Partial<GuideObligation> = {}): GuideObligation {
  return {
    id: 'fixture-obligation',
    policyId: 'fixture-direction',
    policyTitle: 'Fixture AI direction',
    jurisdiction: 'federal',
    actor: 'Fixture regulated entity',
    modality: 'must',
    action: 'Document the fixture control.',
    locator: 'Fixture Act s 1',
    quote: 'The entity must keep a fixture record.',
    sourceUrl: 'https://www.example.gov.au/fixture-obligation',
    verificationStatus: 'verified',
    ...overrides,
  };
}

function buildSummary(overrides: Partial<GuideSummary> = {}): GuideSummary {
  return {
    slug: 'court-ai-rules',
    sectorLabel: 'Courts',
    title: 'Court AI rules',
    shortTitle: 'Court AI rules',
    description: 'Fixture sector guide.',
    audience: 'Fixture audience',
    instrumentCount: 1,
    sha256VerifiedCount: 0,
    obligationCount: 1,
    courtRequirementCount: 0,
    jurisdictions: ['federal'],
    auditCta: null,
    ...overrides,
  };
}

function buildGuide(overrides: Partial<GuideDetail> = {}): GuideDetail {
  return {
    ...buildSummary(),
    executiveSummary: ['Fixture summary paragraph.'],
    registerBoundaryNote: 'Fixture boundary note.',
    instruments: [buildInstrument()],
    obligations: [buildObligation()],
    checklist: [{ title: 'Fixture check', detail: 'Fixture check detail.' }],
    faqs: [{ question: 'Fixture question?', answer: 'Fixture answer.' }],
    ...overrides,
  };
}

function serve(guide: GuideDetail | null, siblings: GuideSummary[] = []) {
  getGuideBySlug.mockResolvedValue(guide);
  getGuides.mockResolvedValue(siblings);
}

async function renderGuide(slug = 'court-ai-rules') {
  const { default: GuideDetailPage } = await import('./page');
  render(await GuideDetailPage({ params: Promise.resolve({ slug }) }));
}

function section(name: string): HTMLElement {
  return screen.getByRole('heading', { level: 2, name }).closest('section') as HTMLElement;
}

function metricStrip(): HTMLElement {
  return screen.getByText('active instruments').closest('dl') as HTMLElement;
}

describe('sector guide detail page', () => {
  beforeEach(() => {
    serve(buildGuide());
  });

  it('renders the guide body and links each instrument to its register record', async () => {
    serve(
      buildGuide({
        instruments: [
          buildInstrument(),
          buildInstrument({
            id: 'fixture-second',
            title: 'Fixture second instrument',
            effectiveDate: '2026-06-15',
            dates: [{ type: 'effective', date: '2026-06-15', precision: 'day', primary: true }],
            agencies: ['Fixture second regulator'],
          }),
        ],
      }),
    );
    await renderGuide();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Court AI rules');
    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(breadcrumb).getByRole('link', { name: 'Register' })).toHaveAttribute('href', '/');
    expect(within(breadcrumb).getByRole('link', { name: 'Sector guides' })).toHaveAttribute(
      'href',
      '/guides',
    );
    expect(screen.getByRole('note')).toHaveTextContent('Fixture boundary note.');

    const instruments = section('Live key primary instruments');
    expect(
      within(instruments).getByRole('link', { name: 'Fixture AI direction' }),
    ).toHaveAttribute('href', '/policies/fixture-direction');
    expect(
      within(instruments).getByRole('link', { name: 'Fixture second instrument' }),
    ).toHaveAttribute('href', '/policies/fixture-second');
    expect(within(instruments).getByText('1 Mar 2026')).toBeInTheDocument();
    expect(within(instruments).getByText('15 June 2026')).toBeInTheDocument();
    expect(within(instruments).getByText('Fixture regulator')).toBeInTheDocument();
    expect(within(instruments).getAllByRole('link', { name: 'Register record' })).toHaveLength(2);
  });

  it('lands keyboard focus on every on-this-page jump target', async () => {
    await renderGuide();
    const nav = screen.getByRole('navigation', { name: 'On this page' });
    const links = nav.querySelectorAll('a[href^="#"]');
    expect(links).toHaveLength(5);
    for (const link of links) {
      expect(document.querySelector(link.getAttribute('href') ?? '')).toHaveAttribute(
        'tabindex',
        '-1',
      );
    }
  });

  it('404s an unknown slug and reports a not-found title in metadata', async () => {
    serve(null);
    await expect(renderGuide('not-a-slug')).rejects.toThrow('NEXT_NOT_FOUND');

    const { generateMetadata } = await import('./page');
    expect(
      await generateMetadata({ params: Promise.resolve({ slug: 'not-a-slug' }) }),
    ).toEqual({ title: 'Guide not found' });
  });

  it('pre-renders one page per guide slug', async () => {
    const { generateStaticParams } = await import('./page');
    const { GUIDE_SLUGS } = await import('@/lib/guides');
    expect(generateStaticParams()).toEqual(GUIDE_SLUGS.map((slug) => ({ slug })));
  });

  it('describes the guide in metadata with a canonical path', async () => {
    serve(buildGuide({ description: 'Fixture   sector   guide.' }));
    const { generateMetadata } = await import('./page');
    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: 'court-ai-rules' }),
    });

    expect(metadata.title).toBe('Court AI rules');
    expect(metadata.description).toBe('Fixture sector guide.');
    expect(metadata.alternates?.canonical).toBe('/guides/court-ai-rules');
    expect(metadata.openGraph?.url).toBe('https://policai.org/guides/court-ai-rules');
  });

  it('keeps markup out of the JSON-LD graph', async () => {
    serve(buildGuide({ title: 'Court <AI> rules', shortTitle: 'Court <AI>' }));
    await renderGuide();

    const script = document.querySelector('script[type="application/ld+json"]');
    expect(script?.textContent).not.toContain('<');
    const graph = JSON.parse(script?.textContent ?? '{}') as {
      '@graph': Array<Record<string, unknown>>;
    };
    expect(graph['@graph'].map((node) => node['@type'])).toEqual([
      'Article',
      'FAQPage',
      'BreadcrumbList',
    ]);
    expect(graph['@graph'][0]).toMatchObject({
      '@id': 'https://policai.org/guides/court-ai-rules#guide',
      headline: 'Court <AI> rules',
      url: 'https://policai.org/guides/court-ai-rules',
      citation: ['https://policai.org/policies/fixture-direction'],
    });
    expect(graph['@graph'][1]).toMatchObject({
      mainEntity: [
        {
          name: 'Fixture question?',
          acceptedAnswer: { text: 'Fixture answer.' },
        },
      ],
    });
    expect(graph['@graph'][2]).toMatchObject({
      itemListElement: [
        { position: 1, name: 'Register' },
        { position: 2, name: 'Sector Guides' },
        { position: 3, name: 'Court <AI>' },
      ],
    });
  });

  it('counts verified court requirements instead of obligation excerpts', async () => {
    serve(buildGuide({ courtRequirementCount: 3 }));
    await renderGuide();

    expect(screen.getByText('verified court requirements')).toBeInTheDocument();
    expect(screen.queryByText('obligation excerpts')).not.toBeInTheDocument();

    const obligations = section('Primary-sourced obligations');
    expect(
      within(obligations).getByText('Showing 1 of 3 verified court requirements'),
    ).toBeInTheDocument();
    expect(
      within(obligations).getByRole('link', { name: 'Australian courts index' }),
    ).toHaveAttribute('href', '/courts');
    expect(
      within(obligations).queryByRole('link', { name: 'Court AI Audit Pack' }),
    ).not.toBeInTheDocument();
  });

  it.each([
    { count: 1, label: 'obligation excerpt' },
    { count: 3, label: 'obligation excerpts' },
  ])('labels the obligation metric with $label', async ({ count, label }) => {
    serve(buildGuide({ obligationCount: count, courtRequirementCount: 0 }));
    await renderGuide();
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('states how many obligations are bound to verified hashes', async () => {
    serve(buildGuide());
    await renderGuide();
    expect(
      screen.getByText('1 obligation bound to live SHA-256 hashes'),
    ).toBeInTheDocument();
  });

  it('points readers to the rule finder when a sector has no extracted obligations', async () => {
    serve(buildGuide({ obligationCount: 0, obligations: [] }));
    await renderGuide();

    const obligations = section('Primary-sourced obligations');
    expect(within(obligations).getByRole('link', { name: 'AI rule finder' })).toHaveAttribute(
      'href',
      '/rule-finder',
    );
    expect(screen.queryByText('Document the fixture control.')).not.toBeInTheDocument();
  });

  it('labels obligation modality and review state', async () => {
    serve(
      buildGuide({
        obligationCount: 2,
        obligations: [
          buildObligation({ id: 'fixture-must-not', modality: 'must_not' }),
          buildObligation({
            id: 'fixture-pending',
            policyId: 'fixture-second',
            policyTitle: 'Fixture second instrument',
            modality: 'should',
            verificationStatus: 'pending_review',
          }),
        ],
      }),
    );
    await renderGuide();

    const obligations = section('Primary-sourced obligations');
    expect(within(obligations).getByText('Must not')).toBeInTheDocument();
    expect(within(obligations).getByText('Should')).toBeInTheDocument();
    expect(within(obligations).getByText('Verified')).toBeInTheDocument();
    expect(
      within(obligations).getByText('Primary-source excerpt · pending review'),
    ).toBeInTheDocument();
    expect(
      within(obligations).getByRole('link', { name: 'Fixture AI direction' }),
    ).toHaveAttribute('href', '/policies/fixture-direction');
    expect(
      within(obligations).getByRole('link', { name: 'Fixture second instrument' }),
    ).toHaveAttribute('href', '/policies/fixture-second');
  });

  it('truncates the content hash and opens official sources safely', async () => {
    serve(buildGuide({ instruments: [buildInstrument({ contentHash: HASH })] }));
    await renderGuide();

    const instruments = section('Live key primary instruments');
    expect(within(instruments).getByText(`SHA-256 ${HASH.slice(0, 12)}`)).toHaveAttribute(
      'title',
      `SHA-256 ${HASH}`,
    );
    const source = within(instruments).getByRole('link', { name: 'Official source' });
    expect(source).toHaveAttribute('href', 'https://www.example.gov.au/fixture-direction');
    expect(source).toHaveAttribute('rel', 'noopener noreferrer');
    expect(source).toHaveAttribute('target', '_blank');
  });

  it('omits the hash chip for an instrument without one', async () => {
    serve(buildGuide({ instruments: [buildInstrument({ contentHash: null })] }));
    await renderGuide();

    const instruments = section('Live key primary instruments');
    expect(within(instruments).queryByText(/^SHA-256 [0-9a-f]/)).not.toBeInTheDocument();
  });

  it('names a single jurisdiction instead of pluralising the metric', async () => {
    serve(buildGuide({ jurisdictions: ['federal'] }));
    await renderGuide();

    expect(within(metricStrip()).getByText('Federal')).toBeInTheDocument();
    expect(within(metricStrip()).queryByText('jurisdictions')).not.toBeInTheDocument();
  });

  it('pluralises the jurisdiction metric across scopes', async () => {
    serve(buildGuide({ jurisdictions: ['federal', 'nsw'] }));
    await renderGuide();

    expect(within(metricStrip()).getByText('jurisdictions')).toBeInTheDocument();
    expect(within(metricStrip()).queryByText('New South Wales')).not.toBeInTheDocument();
  });

  it('offers the full requirement set in the audit pack when the CTA is enabled', async () => {
    serve(buildGuide({ courtRequirementCount: 3, auditCta: AUDIT_CTA }));
    await renderGuide();

    const obligations = section('Primary-sourced obligations');
    expect(obligations).toHaveTextContent('Inspect all 3 verified requirements');
    const pack = within(obligations).getByRole('link', { name: 'Court AI Audit Pack' });
    expect(pack).toHaveAttribute('href', AUDIT_CTA.packUrl);
    expect(pack).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('offers the audit pack and demo when the CTA is enabled', async () => {
    serve(buildGuide({ auditCta: AUDIT_CTA }));
    await renderGuide();

    const cta = screen.getByRole('region', { name: 'Export this sector' });
    const pack = within(cta).getByRole('link', { name: AUDIT_CTA.packLabel });
    expect(pack).toHaveAttribute('href', AUDIT_CTA.packUrl);
    expect(pack).toHaveAttribute('target', '_blank');
    expect(pack).toHaveAttribute('rel', 'noopener noreferrer');
    const demo = within(cta).getByRole('link', { name: AUDIT_CTA.demoLabel });
    expect(demo).toHaveAttribute('href', AUDIT_CTA.demoUrl);
    expect(demo).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('hides the audit CTA when it is disabled', async () => {
    serve(buildGuide({ auditCta: null }));
    await renderGuide();

    expect(screen.queryByRole('region', { name: 'Export this sector' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: AUDIT_CTA.packLabel }),
    ).not.toBeInTheDocument();
  });

  it('lists the other sector guides without the current one', async () => {
    serve(buildGuide(), [
      buildSummary(),
      buildSummary({
        slug: 'privacy-adm-app-1-7',
        shortTitle: 'Privacy ADM',
        instrumentCount: 7,
      }),
      buildSummary({
        slug: 'health-and-cyber-ai',
        shortTitle: 'Health and cyber',
        instrumentCount: 2,
      }),
    ]);
    await renderGuide();

    const nav = screen.getByRole('navigation', { name: 'Other sector guides' });
    expect(within(nav).getByRole('link', { name: 'Privacy ADM (7)' })).toHaveAttribute(
      'href',
      '/guides/privacy-adm-app-1-7',
    );
    expect(within(nav).getByRole('link', { name: 'Health and cyber (2)' })).toHaveAttribute(
      'href',
      '/guides/health-and-cyber-ai',
    );
    expect(within(nav).queryByRole('link', { name: /Court AI rules/ })).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'All sector guides' })).toHaveAttribute(
      'href',
      '/guides',
    );
  });
});