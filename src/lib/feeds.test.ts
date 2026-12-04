import { describe, expect, it } from 'vitest';
import { buildPolicy } from '@/test/factories';
import type { Development, Policy } from '@/types';
import {
  jurisdictionFeed,
  registerFeed,
  renderAtomFeed,
  renderJsonFeed,
  themeFeed,
} from './feeds';

function development(id: string, overrides: Partial<Development> = {}): Development {
  const url = `https://example.gov.au/news/${id}`;
  return {
    id,
    title: `${id} title`,
    url,
    sourceId: 'example',
    sourceName: 'Example',
    jurisdiction: 'nsw',
    detectedAt: '2026-10-10T01:00:00.000Z',
    relevanceScore: 0.5,
    classification: 'heuristic',
    verification: { status: 'needs_review', source: { url } },
    status: 'detected',
    ...overrides,
  } as Development;
}

describe('register feed', () => {
  it('caps the feed at 40 items and keeps the detections in their given order', () => {
    const detections = Array.from({ length: 41 }, (_, index) =>
      development(`dev-${index}`, { url: `https://example.gov.au/news/${index}` }),
    );
    const feed = registerFeed(detections);
    expect(feed.items).toHaveLength(40);
    expect(feed.items.map((item) => item.id)).toEqual(
      detections.slice(0, 40).map((detection) => detection.url),
    );
  });

  it('shares one entry id between two detections of the same official page', () => {
    const feed = registerFeed([
      development('first-detection', { url: 'https://example.gov.au/guide' }),
      development('second-detection', { url: 'https://example.gov.au/guide' }),
    ]);
    expect(feed.items.map((item) => item.id)).toEqual([
      'https://example.gov.au/guide',
      'https://example.gov.au/guide',
    ]);
  });

  it('renders without a JSON alternate link because no register JSON feed exists', () => {
    const body = renderAtomFeed(registerFeed([development('dev-1')]));
    expect(body).not.toContain('application/feed+json');
  });

  it('stamps an empty register feed with the render time', () => {
    const body = renderAtomFeed(registerFeed([]), new Date('2026-10-13T00:00:00.000Z'));
    expect(body).toContain('<updated>2026-10-13T00:00:00.000Z</updated>');
  });
});

describe('jurisdiction feed', () => {
  it('applies the item cap after filtering to one jurisdiction', () => {
    const detections = [
      ...Array.from({ length: 45 }, (_, index) => development(`nsw-${index}`)),
      ...Array.from({ length: 5 }, (_, index) =>
        development(`vic-${index}`, { jurisdiction: 'vic' }),
      ),
    ];
    const feed = jurisdictionFeed('nsw', detections);
    expect(feed.items).toHaveLength(40);
    expect(
      feed.items.every((item) => item.url.startsWith('https://example.gov.au/news/nsw-')),
    ).toBe(true);
  });
});

describe('theme feed', () => {
  it('orders records by most recently updated with ids as the tie-break', () => {
    const policies: Policy[] = [
      buildPolicy({ id: 'zulu', updatedAt: '2026-09-01T00:00:00.000Z', themes: ['privacy-data'] }),
      buildPolicy({ id: 'alpha', updatedAt: '2026-09-02T00:00:00.000Z', themes: ['privacy-data'] }),
      buildPolicy({ id: 'bravo', updatedAt: '2026-09-01T00:00:00.000Z', themes: ['privacy-data'] }),
    ];
    expect(themeFeed('privacy-data', policies).items.map((item) => item.id)).toEqual([
      'https://policai.org/policies/alpha',
      'https://policai.org/policies/bravo',
      'https://policai.org/policies/zulu',
    ]);
  });

  it('applies the item cap after filtering to one theme', () => {
    const policies: Policy[] = [
      ...Array.from({ length: 45 }, (_, index) =>
        buildPolicy({ id: `privacy-${index}`, themes: ['privacy-data'] }),
      ),
      ...Array.from({ length: 5 }, (_, index) =>
        buildPolicy({ id: `jobs-${index}`, themes: ['employment'] }),
      ),
    ];
    const feed = themeFeed('privacy-data', policies);
    expect(feed.items).toHaveLength(40);
    expect(feed.items.every((item) => item.id.startsWith('https://policai.org/policies/privacy-'))).toBe(
      true,
    );
  });
});

describe('feed rendering', () => {
  it('escapes third-party text so the rendered Atom stays well-formed', () => {
    const feed = jurisdictionFeed('nsw', [
      development('hostile', {
        title: 'OAIC guidance & "AI" <draft> rules',
        summary: 'Applies to <agencies> & "cloud" services',
        url: 'https://example.gov.au/guide?query=a&sort=1',
      }),
    ]);
    const body = renderAtomFeed(feed);
    const document = new DOMParser().parseFromString(body, 'application/xml');
    expect(document.querySelector('parsererror')).toBeNull();
    expect(document.querySelector('entry > title')?.textContent).toBe(
      'OAIC guidance & "AI" <draft> rules',
    );
    expect(document.querySelector('entry > summary')?.textContent).toBe(
      'Applies to <agencies> & "cloud" services',
    );
    expect(document.querySelector('entry > link[rel="alternate"]')?.getAttribute('href')).toBe(
      'https://example.gov.au/guide?query=a&sort=1',
    );
  });

  it('falls back to the item title when a development carries no summary', () => {
    const feed = jurisdictionFeed('nsw', [
      development('no-summary'),
      development('empty-summary', { summary: '' }),
      development('with-summary', { summary: 'Sets out disclosure duties.' }),
    ]);
    const json = JSON.parse(renderJsonFeed(feed)) as {
      items: Array<{ title: string; content_text: string }>;
    };
    expect(json.items.map((item) => item.content_text)).toEqual([
      'no-summary title',
      'empty-summary title',
      'Sets out disclosure duties.',
    ]);
  });
});