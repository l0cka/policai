import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY, themeInitScript } from '@/components/layout/theme-init';
import { collectionStripProps } from '@/lib/collection-strip';
import { getCollectionMeta, getPolicies } from '@/lib/data-service';
import {
  SITE_ATOM_FEEDS,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_NAME,
  SITE_SOCIAL_DEFAULTS,
  SITE_TITLE,
  SITE_URL,
  siteJsonLd,
} from '@/lib/site-seo';
import { buildPolicy } from '@/test/factories';
import type { CollectionMeta } from '@/types';
import RootLayout, { metadata } from './layout';

vi.mock('next/font/local', () => ({
  default: (options: { variable?: string }) => ({ variable: options.variable ?? '' }),
}));

vi.mock('@/lib/data-service', () => ({
  getCollectionMeta: vi.fn(),
  getPolicies: vi.fn(),
}));

vi.mock('@/components/layout/Header', () => ({
  Header: (props: {
    recordCount: number;
    collectedAt: string | null;
    collectionHealth: string;
  }) => (
    <div
      data-testid="header"
      data-record-count={String(props.recordCount)}
      data-collected-at={props.collectedAt ?? ''}
      data-collection-health={props.collectionHealth}
    />
  ),
}));

vi.mock('@/components/layout/Footer', () => ({
  Footer: (props: { collectedAt: string | null }) => (
    <div data-testid="footer" data-collected-at={props.collectedAt ?? ''} />
  ),
}));

vi.mock('@/components/layout/SectionNav', () => ({
  SectionNav: () => <div data-testid="section-nav" />,
}));

vi.mock('@/components/ui/back-to-top', () => ({
  BackToTop: () => <div data-testid="back-to-top" />,
}));

vi.mock('@/components/webmcp-tools', () => ({
  WebMcpTools: () => null,
}));

function metaFixture(): CollectionMeta {
  return {
    lastCollectedAt: '2026-12-01T00:00:00.000Z',
    lastHealthyAt: '2026-11-30T00:00:00.000Z',
    lastUsableAt: '2026-12-01T00:00:00.000Z',
    lastReviewedAt: null,
    collector: {
      runCount: 10,
      lastRunSources: [],
      lastRunErrors: [],
      health: 'healthy',
      dueSourceCount: 5,
      successfulSourceCount: 5,
      failedSourceCount: 0,
      skippedSourceCount: 0,
      successRate: 1,
      automaticSourceCount: 8,
      manualSourceCount: 2,
      sourceResults: [],
    },
  };
}

async function renderLayout(children: ReactNode = <p>Page body</p>) {
  const markup = renderToStaticMarkup(await RootLayout({ children }));
  return new DOMParser().parseFromString(markup, 'text/html');
}

describe('root layout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCollectionMeta).mockResolvedValue(metaFixture());
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({ id: 'policy-1' }),
      buildPolicy({ id: 'policy-2' }),
      buildPolicy({ id: 'policy-3' }),
    ]);
  });

  it('exposes shared metadata without a root canonical', () => {
    expect(metadata.title).toEqual({ default: SITE_TITLE, template: `%s · ${SITE_NAME}` });
    expect(metadata.description).toBe(SITE_DESCRIPTION);
    expect(metadata.keywords).toEqual([...SITE_KEYWORDS]);
    expect(metadata.metadataBase).toBeInstanceOf(URL);
    expect((metadata.metadataBase as URL).origin).toBe(SITE_URL);
    expect(metadata.alternates?.canonical).toBeUndefined();
    expect(metadata.alternates?.types?.['application/atom+xml']).toEqual([...SITE_ATOM_FEEDS]);
    expect(metadata.openGraph).toEqual(SITE_SOCIAL_DEFAULTS.openGraph);
    expect(metadata.twitter).toEqual(SITE_SOCIAL_DEFAULTS.twitter);
    expect(metadata.robots).toEqual({ index: true, follow: true });
  });

  it('wires the skip link to the main content region', async () => {
    const doc = await renderLayout();

    const skipLink = doc.querySelector('body a[href="#main-content"]');
    expect(skipLink).not.toBeNull();
    expect(skipLink?.textContent).toBe('Skip to content');
    expect(doc.body.firstElementChild).toBe(skipLink);
    const main = doc.querySelector('main');
    expect(main?.id).toBe('main-content');
    expect(main?.getAttribute('tabindex')).toBe('-1');
    expect(main?.textContent).toContain('Page body');
  });

  it('renders the theme init script first in head so the stored choice applies before first paint', async () => {
    const doc = await renderLayout();

    const firstScript = doc.head.querySelector('script');
    expect(firstScript?.textContent).toBe(themeInitScript);
    expect(firstScript?.hasAttribute('src')).toBe(false);
    expect(firstScript?.textContent).toContain(THEME_STORAGE_KEY);
    expect(firstScript?.textContent).toContain('dataset.theme');
  });

  it('renders the escaped site JSON-LD graph in head', async () => {
    const doc = await renderLayout();

    const ldScript = doc.querySelector('script[type="application/ld+json"]');
    expect(ldScript).not.toBeNull();
    expect(ldScript?.textContent).toBe(siteJsonLd());
    expect(ldScript?.textContent).not.toContain('<');
    const graph = JSON.parse(ldScript?.textContent ?? '{}') as {
      '@context': string;
      '@graph': Array<{ '@type': string }>;
    };
    expect(graph['@context']).toBe('https://schema.org');
    expect(graph['@graph'].map((node) => node['@type'])).toEqual(['WebSite', 'Organization']);
  });

  it('hands the header the register count and collection strip, and the footer the collection stamp', async () => {
    const doc = await renderLayout();

    const meta = metaFixture();
    const strip = collectionStripProps(meta);
    const header = doc.querySelector('[data-testid="header"]');
    expect(header?.getAttribute('data-record-count')).toBe('3');
    expect(header?.getAttribute('data-collected-at')).toBe(meta.lastCollectedAt ?? '');
    expect(header?.getAttribute('data-collection-health')).toBe(strip.collectionHealth);
    expect(doc.querySelector('[data-testid="footer"]')?.getAttribute('data-collected-at')).toBe(
      meta.lastCollectedAt ?? '',
    );
  });

  it('marks the document language and font variable on the html element', async () => {
    const doc = await renderLayout();

    expect(doc.documentElement.getAttribute('lang')).toBe('en-AU');
    expect(doc.documentElement.className).toBe('--font-inter');
  });

  it('loads the collection meta and register once per render', async () => {
    await renderLayout();

    expect(getCollectionMeta).toHaveBeenCalledTimes(1);
    expect(getPolicies).toHaveBeenCalledTimes(1);
  });
});