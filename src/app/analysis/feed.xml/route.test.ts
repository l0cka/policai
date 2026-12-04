import { beforeEach, expect, it, vi } from 'vitest';
import type { PublishedArticle } from '@/types';

function article(
  slug: string,
  overrides: Partial<PublishedArticle> = {},
): PublishedArticle {
  return {
    slug,
    type: 'instrument_note',
    title: `Title ${slug}`,
    summary: `Summary ${slug}`,
    cites: [],
    sources: [],
    corrections: [],
    body: '',
    blocks: [],
    status: 'published',
    publishedAt: '2026-11-01',
    ...overrides,
  };
}

const { getArticles } = vi.hoisted(() => ({ getArticles: vi.fn() }));

vi.mock('@/lib/data-service', () => ({ getArticles }));

beforeEach(() => {
  vi.clearAllMocks();
});

it('serves an Atom feed of published analysis pieces', async () => {
  vi.mocked(getArticles).mockResolvedValue([
    article('newest', { publishedAt: '2026-11-01' }),
    article('oldest', { publishedAt: '2026-10-01' }),
  ]);
  const { GET } = await import('./route');

  const response = await GET();
  const body = await response.text();

  expect(response.headers.get('Content-Type')).toBe(
    'application/atom+xml; charset=utf-8',
  );
  expect(body).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
  expect(body).toContain('<title>Policai analysis</title>');
  expect(body).toContain('<id>https://policai.org/analysis/feed.xml</id>');
  expect(body).toContain(
    '<link href="https://policai.org/analysis/feed.xml" rel="self"/>',
  );
  expect(body).toContain('<id>https://policai.org/analysis/newest</id>');
  expect(body).toContain('<title>Title newest</title>');
  expect(body).toContain('<summary>Summary newest</summary>');
  expect(body).toContain('<published>2026-11-01T00:00:00Z</published>');
  expect(body).toContain('<updated>2026-11-01T00:00:00Z</updated>');
  expect(body).toContain('<category term="Instrument note"/>');
  expect(body).toContain('<author><name>Policai</name></author>');
});

it('escapes XML special characters in article fields', async () => {
  vi.mocked(getArticles).mockResolvedValue([
    article('hostile', {
      title: 'AI & "rules" <for> courts',
      summary: "It's <b>not</b> legal advice",
    }),
  ]);
  const { GET } = await import('./route');

  const body = await (await GET()).text();

  expect(body).toContain('<title>AI &amp; &quot;rules&quot; &lt;for&gt; courts</title>');
  expect(body).toContain('<summary>It&apos;s &lt;b&gt;not&lt;/b&gt; legal advice</summary>');
  expect(body).not.toContain('<b>not</b>');
});

it('stamps the feed with the latest editorial date, not the first entry', async () => {
  vi.mocked(getArticles).mockResolvedValue([
    article('newest', { publishedAt: '2026-11-01' }),
    article('revised', {
      publishedAt: '2026-10-01',
      updatedAt: '2026-11-15',
    }),
  ]);
  const { GET } = await import('./route');

  const body = await (await GET()).text();

  expect(body).toContain('</id>\n  <updated>2026-11-15T00:00:00Z</updated>');
});

it('caps the feed at 40 entries', async () => {
  vi.mocked(getArticles).mockResolvedValue(
    Array.from({ length: 45 }, (_, index) =>
      article(`piece-${String(index).padStart(2, '0')}`),
    ),
  );
  const { GET } = await import('./route');

  const body = await (await GET()).text();

  expect(body.match(/<entry>/g)).toHaveLength(40);
  expect(body).toContain('https://policai.org/analysis/piece-00');
  expect(body).toContain('https://policai.org/analysis/piece-39');
  expect(body).not.toContain('https://policai.org/analysis/piece-40');
});

it('falls back to the current time when there are no pieces', async () => {
  vi.mocked(getArticles).mockResolvedValue([]);
  const { GET } = await import('./route');

  const body = await (await GET()).text();

  expect(body).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
  expect(body).not.toContain('<entry>');
  expect(body).toMatch(
    /<\/id>\n  <updated>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z<\/updated>/,
  );
});