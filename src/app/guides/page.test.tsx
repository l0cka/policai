import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuideAuditCta, GuideSummary } from '@/lib/guides';

const { getGuides } = vi.hoisted(() => ({ getGuides: vi.fn() }));

vi.mock('@/lib/guides', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/guides')>();
  return { ...actual, getGuides };
});

const AUDIT_CTA: GuideAuditCta = {
  packUrl: 'https://audit.policai.org/packs/court-ai-rules',
  demoUrl: 'https://audit.policai.org/demo',
  packLabel: 'Get the Court AI Audit Pack',
  demoLabel: 'See the demo',
  heading: 'Export this sector',
  description: 'Fixture CTA description.',
};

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

function serve(guides: GuideSummary[]) {
  getGuides.mockResolvedValue(guides);
}

async function renderIndex() {
  const { default: GuidesIndexPage } = await import('./page');
  return render(await GuidesIndexPage());
}

function card(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { level: 2, name: title });
  return heading.closest('article') as HTMLElement;
}

function introMetrics(): HTMLElement {
  return screen.getByText('active instrument mappings').closest('dl') as HTMLElement;
}

function statValue(container: HTMLElement, label: string): string {
  const dt = within(container).getByText(label);
  return dt.previousElementSibling?.textContent ?? '';
}

describe('/guides index page', () => {
  beforeEach(() => {
    serve([buildSummary()]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('exposes the page metadata and feed alternates', async () => {
    const { metadata } = await import('./page');
    expect(metadata.title).toBe('Australian AI Sector Compliance Guides');
    expect(metadata.description).toContain('Primary-source Australian AI register guides');
    expect(metadata.alternates?.canonical).toBe('/guides');
    expect(metadata.alternates?.types?.['application/atom+xml']).toEqual([
      { url: 'https://policai.org/feed.xml', title: 'Policai register feed' },
      { url: 'https://policai.org/analysis/feed.xml', title: 'Policai analysis' },
    ]);
    expect(metadata.openGraph).toMatchObject({
      type: 'website',
      locale: 'en_AU',
      siteName: 'Policai',
      url: 'https://policai.org/guides',
      title: 'Australian AI Sector Compliance Guides',
      images: [{ url: 'https://policai.org/opengraph-image' }],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'Australian AI Sector Compliance Guides',
      images: [{ url: 'https://policai.org/opengraph-image' }],
    });
  });

  it('introduces the section with the boundary notice', async () => {
    await renderIndex();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Sector compliance guides' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/readiness mapping by sector/)).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('not legal advice');
  });

  it('totals the register metrics across the served guides', async () => {
    serve([
      buildSummary({ instrumentCount: 3, sha256VerifiedCount: 2, courtRequirementCount: 1 }),
      buildSummary({
        slug: 'financial-services-ai',
        sectorLabel: 'Financial services',
        title: 'Financial services AI',
        instrumentCount: 5,
        sha256VerifiedCount: 4,
      }),
    ]);
    await renderIndex();
    const strip = introMetrics();
    expect(statValue(strip, 'sector guides')).toBe('2');
    expect(statValue(strip, 'active instrument mappings')).toBe('8');
    expect(statValue(strip, 'SHA-256 verified')).toBe('6');
    expect(statValue(strip, 'verified court requirements')).toBe('1');
  });

  it('emits the collection graph with an ordered item list and breadcrumb', async () => {
    serve([
      buildSummary({ title: 'Court <AI> rules' }),
      buildSummary({ slug: 'privacy-adm-app-1-7', sectorLabel: 'Privacy', title: 'Privacy ADM' }),
    ]);
    await renderIndex();

    const script = document.querySelector('script[type="application/ld+json"]');
    expect(script?.textContent).not.toContain('<');
    const graph = JSON.parse(script?.textContent ?? '{}') as {
      '@context': string;
      '@graph': Array<Record<string, unknown>>;
    };
    expect(graph['@context']).toBe('https://schema.org');
    expect(graph['@graph'].map((node) => node['@type'])).toEqual([
      'CollectionPage',
      'BreadcrumbList',
    ]);
    expect(graph['@graph'][0]).toMatchObject({
      '@id': 'https://policai.org/guides#collection',
      name: 'Australian AI Sector Compliance Guides',
      url: 'https://policai.org/guides',
      inLanguage: 'en-AU',
      isPartOf: { '@id': 'https://policai.org/#website' },
      publisher: { '@type': 'Organization', name: 'Policai', url: 'https://policai.org' },
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Court <AI> rules',
            url: 'https://policai.org/guides/court-ai-rules',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Privacy ADM',
            url: 'https://policai.org/guides/privacy-adm-app-1-7',
          },
        ],
      },
    });
    expect(graph['@graph'][1]).toMatchObject({
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Register', item: 'https://policai.org' },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Sector Guides',
          item: 'https://policai.org/guides',
        },
      ],
    });
  });

  it('renders one card per guide with title link, eyebrow, audience and spot thumb', async () => {
    serve([
      buildSummary(),
      buildSummary({
        slug: 'health-and-cyber-ai',
        sectorLabel: 'Health and cyber',
        title: 'Health and cyber AI',
        description: 'Fixture health guide.',
        audience: 'Fixture health audience',
      }),
    ]);
    await renderIndex();

    const courts = card('Court AI rules');
    expect(within(courts).getByText('Courts')).toBeInTheDocument();
    expect(within(courts).getByRole('link', { name: 'Court AI rules' })).toHaveAttribute(
      'href',
      '/guides/court-ai-rules',
    );
    expect(within(courts).getByText('Fixture sector guide.')).toBeInTheDocument();
    expect(within(courts).getByText('Built for:')).toBeInTheDocument();
    expect(within(courts).getByText('Fixture audience')).toBeInTheDocument();
    const thumb = courts.querySelector('img') as HTMLImageElement;
    expect(thumb).not.toBeNull();
    expect(thumb).toHaveAttribute('alt', '');
    expect(thumb).toHaveAttribute('width', '120');
    expect(thumb).toHaveAttribute('height', '90');
    const thumbLink = thumb.closest('a') as HTMLAnchorElement;
    expect(thumbLink).toHaveAttribute('href', '/guides/court-ai-rules');
    expect(thumbLink).toHaveAttribute('aria-hidden', 'true');
    expect(thumbLink).toHaveAttribute('tabindex', '-1');
    expect(within(courts).getByRole('link', { name: 'Read guide' })).toHaveAttribute(
      'href',
      '/guides/court-ai-rules',
    );

    const health = card('Health and cyber AI');
    expect(within(health).getByRole('link', { name: 'Read guide' })).toHaveAttribute(
      'href',
      '/guides/health-and-cyber-ai',
    );
  });

  it('counts verified court requirements instead of obligations', async () => {
    serve([buildSummary({ courtRequirementCount: 3, obligationCount: 1 })]);
    await renderIndex();
    const courts = card('Court AI rules');
    expect(statValue(courts, 'verified court requirements')).toBe('3');
    expect(within(courts).queryByText(/obligations? mapped/)).not.toBeInTheDocument();
  });

  it('falls back to the obligation metric when the sector has no court requirements', async () => {
    serve([buildSummary({ courtRequirementCount: 0, obligationCount: 4 })]);
    await renderIndex();
    const courts = card('Court AI rules');
    expect(statValue(courts, 'obligations mapped')).toBe('4');
    expect(within(courts).queryByText('verified court requirements')).not.toBeInTheDocument();
  });

  it.each([
    { count: 1, label: 'obligation mapped' },
    { count: 3, label: 'obligations mapped' },
  ])('labels the obligation metric with $label', async ({ count, label }) => {
    serve([buildSummary({ courtRequirementCount: 0, obligationCount: count })]);
    await renderIndex();
    expect(statValue(card('Court AI rules'), label)).toBe(String(count));
  });

  it('names a single jurisdiction instead of pluralising the metric', async () => {
    serve([buildSummary({ jurisdictions: ['federal'] })]);
    await renderIndex();
    const courts = card('Court AI rules');
    expect(statValue(courts, 'Federal')).toBe('1');
    expect(within(courts).queryByText('jurisdictions')).not.toBeInTheDocument();
  });

  it('pluralises the jurisdiction metric across scopes', async () => {
    serve([buildSummary({ jurisdictions: ['federal', 'nsw'] })]);
    await renderIndex();
    const courts = card('Court AI rules');
    expect(statValue(courts, 'jurisdictions')).toBe('2');
    expect(within(courts).queryByText('New South Wales')).not.toBeInTheDocument();
  });

  it('links the sector audit pack when the summary carries a CTA', async () => {
    serve([buildSummary({ auditCta: AUDIT_CTA })]);
    await renderIndex();
    const pack = within(card('Court AI rules')).getByRole('link', { name: AUDIT_CTA.packLabel });
    expect(pack).toHaveAttribute('href', AUDIT_CTA.packUrl);
    expect(pack).toHaveAttribute('target', '_blank');
    expect(pack).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('omits the sector audit link without a CTA', async () => {
    serve([buildSummary({ auditCta: null })]);
    await renderIndex();
    expect(
      within(card('Court AI rules')).queryByRole('link', { name: /audit pack/i }),
    ).not.toBeInTheDocument();
  });

  it('offers the audit funnel when the CTA is enabled', async () => {
    await renderIndex();
    const intro = screen.getByRole('link', { name: 'Build an Audit Pack' });
    expect(intro).toHaveAttribute('href', 'https://audit.policai.org/pack');
    expect(intro).toHaveAttribute('target', '_blank');
    expect(intro).toHaveAttribute('rel', 'noopener noreferrer');
    const banner = screen.getByRole('region', {
      name: 'Turn register tracking into a SHA-256-provenanced Audit Pack',
    });
    expect(within(banner).getByText('Policai Audit')).toBeInTheDocument();
    expect(within(banner).getByRole('link', { name: 'Configure an Audit Pack' })).toHaveAttribute(
      'href',
      'https://audit.policai.org/pack',
    );
    expect(within(banner).getByRole('link', { name: 'Explore the Audit demo' })).toHaveAttribute(
      'href',
      'https://audit.policai.org/demo',
    );
  });

  it('hides the audit funnel when the CTA is disabled', async () => {
    vi.stubEnv('NEXT_PUBLIC_POLICAI_AUDIT_LIVE', 'false');
    vi.resetModules();
    serve([buildSummary({ auditCta: null })]);
    const { default: GuidesIndexPage } = await import('./page');
    render(await GuidesIndexPage());
    expect(screen.queryByRole('link', { name: 'Build an Audit Pack' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Audit Pack/ })).not.toBeInTheDocument();
    expect(
      screen.queryByText('Turn register tracking into a SHA-256-provenanced Audit Pack'),
    ).not.toBeInTheDocument();
  });
});