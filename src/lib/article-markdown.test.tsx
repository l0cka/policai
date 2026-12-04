import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseFrontmatter } from './frontmatter';
import { describe, expect, it } from 'vitest';
import path from 'path';
import { readArticleSources } from './articles';
import { validateArticles } from './validate-data';
import { linkOnlyToPublicRecords, renderArticleMarkdown } from './article-markdown';
import { ArticleTable } from '@/components/article-table';
import { buildPolicy } from '@/test/factories';

const FIXTURES = path.join(process.cwd(), 'src/test/fixtures/articles');

function render(source: string, tables: boolean, withTable = false) {
  const content = renderArticleMarkdown(source, {
    tables,
    components: withTable ? { table: ArticleTable } : {},
  });
  return renderToStaticMarkup(createElement('div', null, content));
}

async function fixtureSource(slug: string) {
  const found = (await readArticleSources(FIXTURES)).find((entry) => entry.slug === slug);
  if (!found) throw new Error(`missing fixture ${slug}`);
  return found;
}

describe('article markdown tables', () => {
  it('renders pipe tables with thead, th and td inside a focusable scroll region', async () => {
    const { source } = await fixtureSource('fixture-tables-published');
    const html = render(parseFrontmatter(source).content, true, true);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const tables = doc.querySelectorAll('table');
    expect(tables).toHaveLength(2);
    const wide = tables[1];
    expect(wide.querySelectorAll('thead th')).toHaveLength(6);
    expect(wide.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(wide.querySelectorAll('tbody td')).toHaveLength(12);
    const region = wide.parentElement!;
    expect(region.getAttribute('role')).toBe('region');
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region.getAttribute('aria-label')).toBe('Table');
  });

  it('leaves pipe tables as paragraphs without the plugin', async () => {
    const { source } = await fixtureSource('fixture-tables-published');
    const html = render(parseFrontmatter(source).content, false);
    expect(html).not.toContain('<table');
  });

  it('keeps other GFM syntax inert', async () => {
    const html = render('~~gone~~ https://example.com [^1]\n\n- [ ] task\n', true);
    expect(html).not.toMatch(/<(del|a|input|section)\b/);
  });

  it('renders every other fixture identically with and without the table plugin', async () => {
    const others = (await readArticleSources(FIXTURES)).filter(
      (entry) => entry.slug !== 'fixture-tables-published',
    );
    expect(others.length).toBeGreaterThan(5);
    for (const entry of others) {
      const body = parseFrontmatter(entry.source).content;
      expect(render(body, true), entry.slug).toBe(render(body, false));
    }
  });
});

describe('table cell links', () => {
  const policy = buildPolicy({ id: 'fixture-current' });
  const targets = { images: new Map(), policies: [policy], publicPolicies: [policy] };

  it('validates a link inside a table cell like any body link', async () => {
    const entry = await fixtureSource('fixture-tables-published');
    expect(validateArticles([entry], [], targets)).toEqual({ errors: [], warnings: [] });
    const unlisted = {
      ...entry,
      source: entry.source.replace(
        'https://www.example.gov.au/fixture-instrument).',
        'https://www.example.gov.au/other).',
      ),
    };
    expect(validateArticles([unlisted], [], targets).errors).toEqual([
      expect.stringContaining('body links https://www.example.gov.au/other but sources does not list it'),
    ]);
  });
});

describe('linkOnlyToPublicRecords', () => {
  const markdown =
    'See [the open record](/policies/open-record), [a withheld one](/policies/withheld-record#part), ' +
    '[the weekly](/this-week/2026-10-14) and [source](https://example.gov.au/x).';

  function renderWith(publicIds: string[]) {
    const content = renderArticleMarkdown(markdown, {
      components: linkOnlyToPublicRecords(new Set(publicIds)),
    });
    return renderToStaticMarkup(createElement('div', null, content));
  }

  it('keeps the words but drops the anchor for a record that is not public', () => {
    const html = renderWith(['open-record']);
    expect(html).toContain('<a href="/policies/open-record">the open record</a>');
    expect(html).toContain('a withheld one,');
    expect(html).not.toContain('withheld-record');
  });

  it('leaves non-record and external links alone', () => {
    const html = renderWith([]);
    expect(html).toContain('<a href="/this-week/2026-10-14">the weekly</a>');
    expect(html).toContain('<a href="https://example.gov.au/x">source</a>');
  });
});
