/* @vitest-environment node */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import {
  extractCandidatesFromHtml,
  extractCandidatesFromRss,
  extractDocumentCandidate,
  extractFromHtml,
  extractFromRss,
  extractPublishedDate,
  extractPublishedDateEvidence,
  parseSourceDate,
} from './extract';

const INDEX_HTML = `
<html><body>
  <nav><a href="/privacy-policy">Privacy policy</a><a href="/contact">Contact us</a></nav>
  <main>
    <ul class="news">
      <li>
        <a href="/news/new-ai-assurance-framework">Government releases new AI assurance framework</a>
        <time datetime="2026-06-15">15 June 2026</time>
      </li>
      <li>
        <a href="https://www.example.gov.au/news/quantum-grants">Quantum computing grants announced</a>
      </li>
      <li>
        <a href="/news/ai-safety-standard-update">Update to the AI safety standard</a>
      </li>
      <li>
        <a href="/news/new-ai-assurance-framework">Government releases new AI assurance framework</a>
      </li>
    </ul>
  </main>
</body></html>
`;

const RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Example media releases</title>
  <item>
    <title>New guidance on artificial intelligence and privacy</title>
    <link>https://www.example.gov.au/media/ai-privacy-guidance</link>
    <pubDate>Wed, 08 Jul 2026 03:00:00 GMT</pubDate>
  </item>
  <item>
    <title>Quarterly financial results</title>
    <link>https://www.example.gov.au/media/quarterly-results</link>
    <pubDate>Tue, 07 Jul 2026 03:00:00 GMT</pubDate>
  </item>
</channel></rss>
`;

describe('extractCandidatesFromHtml', () => {
  it('reports all viable links separately from AI-policy candidates', () => {
    const result = extractFromHtml(
      `<main>
        <article><h2><a href="/news/ai-policy">New AI governance policy</a></h2></article>
        <article><h2><a href="/news/budget">Department budget update</a></h2></article>
      </main>`,
      'https://example.gov.au/news',
    );

    expect(result.itemCount).toBe(2);
    expect(result.candidates).toHaveLength(1);
  });

  it('does not count ordinary navigation on a soft-error page as index coverage', () => {
    const result = extractFromHtml(
      `<html><body>
        <nav><ul><li><a href="/about">About the department</a></li></ul></nav>
        <main><h1>Page not found</h1><a href="/">Return to homepage</a></main>
        <footer><a href="/privacy">Privacy policy</a></footer>
      </body></html>`,
      'https://example.gov.au/missing',
    );

    expect(result.itemCount).toBe(0);
    expect(result.candidates).toEqual([]);
  });

  it('does not count a heading-based help link on a soft-error page as coverage', () => {
    const result = extractFromHtml(
      `<main>
        <h1>Page not found</h1>
        <h2><a href="/help">Help and support</a></h2>
      </main>`,
      'https://example.gov.au/missing',
    );

    expect(result.itemCount).toBe(0);
    expect(result.candidates).toEqual([]);
  });

  it('does not count a generic main-content list as publication coverage', () => {
    const result = extractFromHtml(
      '<main><ul><li><a href="/account">Manage your account</a></li></ul></main>',
      'https://example.gov.au/news',
    );

    expect(result.itemCount).toBe(0);
    expect(result.candidates).toEqual([]);
  });

  it('does not count off-allow-list links as official source coverage', () => {
    const result = extractFromHtml(
      '<main><article><h2><a href="https://example.com/news">External publication update</a></h2></article></main>',
      'https://example.gov.au/news',
    );

    expect(result.itemCount).toBe(0);
  });

  it('extracts entries from Drupal views tables', () => {
    const result = extractFromHtml(
      `<main><table class="cols-3 table">
        <thead><tr>
          <th class="views-field views-field-created"><a href="?sort=asc">Date Sort ascending</a></th>
          <th class="views-field views-field-title">Title</th>
        </tr></thead>
        <tbody>
          <tr>
            <td class="views-field views-field-created"><time datetime="2026-07-17">17 July 2026</time></td>
            <td class="views-field views-field-title"><a href="/news/ai-data-centre-standards">Draft grid standards for AI data centres</a></td>
          </tr>
          <tr>
            <td class="views-field views-field-created"><time datetime="2026-07-10">10 July 2026</time></td>
            <td class="views-field views-field-title"><a href="/news/gas-rules">New Version 92 of the National Gas Rules</a></td>
          </tr>
        </tbody>
      </table></main>`,
      'https://example.gov.au/news-centre/media-releases',
    );

    expect(result.itemCount).toBe(2);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      url: 'https://example.gov.au/news/ai-data-centre-standards',
      dateHint: '2026-07-17',
    });
  });

  it('extracts Victorian legislation whats-new table rows with their effective dates', () => {
    const row = (href: string, title: string, date: string) =>
      `<tbody class="rpl-data-table__row rpl-data-table__row--odd"><tr>
        <td data-label="Title"><div class="rpl-data-table__mobile-label">Title</div>
          <a href="${href}" class="rpl-text-link tide-search-listing__table-titles"><span>${title}</span></a></td>
        <td data-label="Type"><span class="tide-search-listing__table-type">SR as made</span></td>
        <td data-label="Effective date"><span class="tide-search-listing__table-latest--date">${date}</span></td>
      </tr></tbody>`;
    const result = extractFromHtml(
      `<main><table><thead><tr><th scope="col">Title</th><th scope="col">Type</th><th scope="col">Effective date</th></tr></thead>
        ${row('/as-made/statutory-rules/artificial-intelligence-transparency-regulations-2026', 'Artificial Intelligence Transparency Regulations 2026', '16/09/2026')}
        ${row('/in-force/acts/building-act-1993', 'Building Act 1993', '15/09/2026')}
      </table></main>`,
      'https://www.legislation.vic.gov.au/whats-new',
    );

    expect(result.itemCount).toBe(2);
    expect(result.candidates).toEqual([
      expect.objectContaining({
        title: 'Artificial Intelligence Transparency Regulations 2026',
        url: 'https://www.legislation.vic.gov.au/as-made/statutory-rules/artificial-intelligence-transparency-regulations-2026',
        dateHint: '2026-09-16',
      }),
    ]);
  });

  it('extracts ACT legislation register what\'s-new table rows with their dates', () => {
    const html = readFileSync(
      join(__dirname, '../legislation/__fixtures__/state/act-whats-new.html'),
      'utf8',
    ).replace(
      '<a href="/b/db_75186/">Crimes (Anti-Consorting) Amendment Bill 2026</a>',
      '<a href="/b/db_75186/">Crimes (Deepfake Sexual Material) Amendment Bill 2026</a>',
    );
    const result = extractFromHtml(html, 'https://www.legislation.act.gov.au/WhatsNew/Index');

    expect(result.itemCount).toBeGreaterThan(20);
    expect(result.candidates).toEqual([
      expect.objectContaining({
        title: 'Crimes (Deepfake Sexual Material) Amendment Bill 2026',
        url: 'https://www.legislation.act.gov.au/b/db_75186',
        dateHint: '2026-10-21',
      }),
    ]);
  });

  it('extracts the Parliament of Tasmania current bills list', () => {
    const html = readFileSync(
      join(__dirname, '../legislation/__fixtures__/state/tas-bills.html'),
      'utf8',
    ).replace(
      'Conversion Practices Prohibition Bill 2026 (45 of 2026)',
      'Artificial Intelligence (Transparency) Bill 2026 (45 of 2026)',
    );
    const result = extractFromHtml(html, 'https://www.parliament.tas.gov.au/bills');

    expect(result.itemCount).toBeGreaterThan(30);
    expect(result.candidates).toEqual([
      expect.objectContaining({
        title: 'Artificial Intelligence (Transparency) Bill 2026 (45 of 2026)',
        url: 'https://www.parliament.tas.gov.au/bills/bills2026/conversion-practices-prohibition-bill-2026-45-of-2026',
      }),
    ]);
  });

  it('extracts dated OVIC resource cards', () => {
    const result = extractFromHtml(
      `<main>
        <p class="bu-updates__item">
          <a href="/privacy/resources-for-organisations/use-of-enterprise-generative-ai-tools-in-the-victorian-public-sector/">Use of enterprise Generative AI tools in the Victorian public sector</a>
          has been published Updated 26/06/2026
        </p>
        <div class="bu-link">
          <p class="bu-link__title"><a href="/privacy/resources-for-organisations/access-policies/">Access policies</a></p>
        </div>
      </main>`,
      'https://ovic.vic.gov.au/privacy/resources-for-organisations/',
    );

    expect(result.itemCount).toBe(2);
    expect(result.candidates).toEqual([
      expect.objectContaining({
        dateHint: '2026-06-26',
        dateHintPrecision: 'day',
        url: 'https://ovic.vic.gov.au/privacy/resources-for-organisations/use-of-enterprise-generative-ai-tools-in-the-victorian-public-sector',
      }),
    ]);
  });

  it('extracts VCAT news cards titled by their heading, not their path link', () => {
    const result = extractFromHtml(
      `<main><article class="node"><div class="item-list item-list-card"><div class="uk-grid"><div class="uk-width-1-3@s"> <div class="uk-card uk-card-default uk-card-body uk-card-default-hover layout layout--one-col"> <div class="layout__region layout__region--main"> <h3 class="uk-card-title">What to expect when you visit VCAT at 308 La Trobe Street</h3> <div class="item-list-card__link-body"><p>Learn what to expect before you arrive.</p></div> <div class="item-list-card__link"> <a href="/news/plan-your-vcat-visit" class="uk-card-default-link">/news/plan-your-vcat-visit</a> </div> </div> </div> </div><div class="uk-width-1-3@s"> <div class="uk-card uk-card-default uk-card-body uk-card-default-hover layout layout--one-col"> <div class="layout__region layout__region--main"> <h3 class="uk-card-title">Understanding fees for hearings</h3> <div class="item-list-card__link-body"><p>VCAT fees are set by the Victorian Government.</p></div> <div class="item-list-card__link"> <a href="/news/hearing-fees" class="uk-card-default-link">/news/hearing-fees</a> </div> </div> </div> </div><div class="uk-width-1-3@s"> <div class="uk-card uk-card-default uk-card-body uk-card-default-hover layout layout--one-col"> <div class="layout__region layout__region--main"> <h3 class="uk-card-title">VCAT guidance on artificial intelligence in hearings</h3> <div class="item-list-card__link-body"><p>How parties may use generative AI.</p></div> <div class="item-list-card__link"> <a href="/news/ai-in-hearings" class="uk-card-default-link">/news/ai-in-hearings</a> </div> </div> </div> </div></div></div></article></main>`,
      'https://www.vcat.vic.gov.au/news',
    );

    expect(result.itemCount).toBe(3);
    expect(result.candidates).toEqual([
      expect.objectContaining({
        title: 'VCAT guidance on artificial intelligence in hearings',
        url: 'https://www.vcat.vic.gov.au/news/ai-in-hearings',
      }),
    ]);
  });

  it('keeps semantic entry links inside article headers', () => {
    const result = extractFromHtml(
      `<main>
        <article>
          <header>
            <h2><a href="/news/ai-policy">New AI governance policy</a></h2>
            <time datetime="2026-07">July 2026</time>
          </header>
        </article>
      </main>`,
      'https://example.gov.au/news',
    );

    expect(result.itemCount).toBe(1);
    expect(result.candidates[0]).toMatchObject({
      url: 'https://example.gov.au/news/ai-policy',
      dateHint: '2026-07-01',
      dateHintPrecision: 'month',
    });
  });

  it('extracts AI-relevant links with absolute URLs and drops generic pages', () => {
    const candidates = extractCandidatesFromHtml(
      INDEX_HTML,
      'https://www.example.gov.au/news',
    );

    const urls = candidates.map((c) => c.url);
    expect(urls).toContain(
      'https://www.example.gov.au/news/new-ai-assurance-framework',
    );
    expect(urls).toContain(
      'https://www.example.gov.au/news/ai-safety-standard-update',
    );
    expect(urls).not.toContain('https://www.example.gov.au/privacy-policy');
    expect(urls).not.toContain('https://www.example.gov.au/contact');
    // Not AI-relevant
    expect(urls).not.toContain('https://www.example.gov.au/news/quantum-grants');
  });

  it('captures governed data-centre infrastructure without requiring AI in the title', () => {
    const result = extractFromHtml(
      `<main><ul class="news-list">
        <li><a href="/news/draft-grid-rule-data-centres">Draft grid standards for data centre connections</a></li>
        <li><a href="/news/new-data-centre-opens">New data centre opens in regional Australia</a></li>
      </ul></main>`,
      'https://example.gov.au/news',
    );

    expect(result.candidates.map((candidate) => candidate.url)).toEqual([
      'https://example.gov.au/news/draft-grid-rule-data-centres',
    ]);
  });

  it('dedupes repeated links', () => {
    const candidates = extractCandidatesFromHtml(
      INDEX_HTML,
      'https://www.example.gov.au/news',
    );
    const framework = candidates.filter((c) =>
      c.url.endsWith('/new-ai-assurance-framework'),
    );
    expect(framework).toHaveLength(1);
  });

  it('dedupes tracking, fragment, and trailing-slash URL variants', () => {
    const result = extractFromHtml(
      `<main>
        <article><h2><a href="/news/ai-policy/">New AI governance policy released</a></h2></article>
        <article><h2><a href="/news/ai-policy?utm_source=email#details">New AI governance policy released</a></h2></article>
      </main>`,
      'https://example.gov.au/news',
    );

    expect(result.itemCount).toBe(1);
    expect(result.candidates[0]?.url).toBe(
      'https://example.gov.au/news/ai-policy',
    );
  });

  it('caps the number of candidates', () => {
    const links = Array.from(
      { length: 40 },
      (_, i) =>
        `<li><a href="/news/ai-policy-update-${i}">AI policy framework update ${i}</a></li>`,
    ).join('\n');
    const candidates = extractCandidatesFromHtml(
      `<html><body><main><ul class="news-list">${links}</ul></main></body></html>`,
      'https://www.example.gov.au/',
      { maxCandidates: 10 },
    );
    expect(candidates).toHaveLength(10);
  });
});

describe('extractCandidatesFromRss', () => {
  it('marks a valid but empty feed so coverage is not treated as failure', () => {
    const result = extractFromRss(
      `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <title>House Inquiries</title>
        <description>New inquiries</description>
      </channel></rss>`,
      'https://www.aph.gov.au/house/rss/house_inquiries',
    );

    expect(result.itemCount).toBe(0);
    expect(result.feedValid).toBe(true);
  });

  it('does not mark ordinary HTML as a valid feed', () => {
    const result = extractFromRss(
      '<html><body>Checking your browser before accessing</body></html>',
      'https://www.example.gov.au/rss',
    );

    expect(result.itemCount).toBe(0);
    expect(result.feedValid).toBe(false);
  });

  it('reports feed item coverage even when no item is AI-policy relevant', () => {
    const result = extractFromRss(
      `<rss><channel>
        <item><title>Annual report released</title><link>https://example.gov.au/report</link></item>
      </channel></rss>`,
      'https://example.gov.au/feed',
    );

    expect(result.itemCount).toBe(1);
    expect(result.candidates).toEqual([]);
  });

  it('extracts AI-relevant feed items with published dates', () => {
    const candidates = extractCandidatesFromRss(
      RSS_XML,
      'https://www.example.gov.au/rss',
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      url: 'https://www.example.gov.au/media/ai-privacy-guidance',
      title: 'New guidance on artificial intelligence and privacy',
    });
    expect(candidates[0].dateHint).toBe('2026-07-08');
    expect(candidates[0].dateHintPrecision).toBe('day');
  });
});

describe('parseSourceDate', () => {
  it('preserves partial source dates without inventing day precision', () => {
    expect(parseSourceDate('2026-07')).toEqual({
      date: '2026-07-01',
      precision: 'month',
    });
    expect(parseSourceDate('2026')).toEqual({
      date: '2026-01-01',
      precision: 'year',
    });
    expect(parseSourceDate('July 2026')).toEqual({
      date: '2026-07-01',
      precision: 'month',
    });
  });

  it('preserves the source calendar date instead of rolling it through UTC', () => {
    expect(parseSourceDate('2026-07-01T00:30:00+10:00')).toEqual({
      date: '2026-07-01',
      precision: 'day',
    });
  });
});

describe('extractPublishedDate', () => {
  it('reads article publication metadata', () => {
    expect(
      extractPublishedDate(
        '<html><head><meta property="article:published_time" content="2026-05-02T10:00:00+10:00"></head><body></body></html>',
      ),
    ).toBe('2026-05-02');
    expect(
      extractPublishedDateEvidence(
        '<html><head><meta name="dcterms.issued" content="2026-05"></head></html>',
      ),
    ).toEqual({ date: '2026-05-01', precision: 'month' });
    expect(
      extractPublishedDateEvidence(
        '<html><head><meta itemprop="datePublished" content="2026-06-04"></head></html>',
      ),
    ).toEqual({ date: '2026-06-04', precision: 'day' });
  });

  it('uses publication-labelled time elements and rejects ambiguous dates', () => {
    expect(
      extractPublishedDate(
        '<html><body><p>Published: <time datetime="2026-04-16">16 April 2026</time></p></body></html>',
      ),
    ).toBe('2026-04-16');
    expect(
      extractPublishedDate(
        '<html><body><time datetime="2026-04-15">Consultation closes</time><p>Published: <time datetime="2026-04-16">16 April 2026</time></p></body></html>',
      ),
    ).toBe('2026-04-16');
    expect(
      extractPublishedDate(
        '<html><body><time datetime="2026-04-16">16 April 2026</time></body></html>',
      ),
    ).toBeNull();
    expect(
      extractPublishedDate(
        '<html><body><p>Last updated: <time datetime="2026-04-16">16 April 2026</time></p></body></html>',
      ),
    ).toBeNull();
    expect(extractPublishedDate('<html><body>No dates here</body></html>')).toBe(
      null,
    );
  });

  it('prefers an explicit visible publication label over generic CMS date metadata', () => {
    expect(
      extractPublishedDateEvidence(`
        <html>
          <head><meta name="dcterms.date" content="2026-07-13"></head>
          <body><main><h1>AI partnership</h1><p>Date published: 10 July 2026</p></main></body>
        </html>
      `),
    ).toEqual({ date: '2026-07-10', precision: 'day' });
    expect(
      extractPublishedDate(
        '<html><body><main><p>Published Monday 24 February 2025</p></main></body></html>',
      ),
    ).toBe('2025-02-24');
  });

  describe('GovCMS edit-time metadata', () => {
    const disrPage = (extraHead = '') => `
      <html>
        <head>
          <meta name="Generator" content="Drupal 11 (http://drupal.org) + GovCMS (http://govcms.gov.au)">
          <meta name="dcterms.created" content="2026-10-08T09:00:00+11:00">
          <meta name="dcterms.date" content="2026-10-12T12:47:45+1100">
          <meta property="og:updated_time" content="2026-10-12T12:47:45+1100">
          ${extraHead}
        </head>
        <body><main><h1>New report explores safe oversight of advanced AI</h1><p>8 October 2026</p></main></body>
      </html>
    `;

    it('dates the page by dcterms.created, not by the edit time', () => {
      const originalTimeZone = process.env.TZ;
      try {
        for (const timeZone of ['UTC', 'Pacific/Honolulu', 'Australia/Sydney']) {
          process.env.TZ = timeZone;
          expect(extractPublishedDateEvidence(disrPage())).toEqual({
            date: '2026-10-08',
            precision: 'day',
          });
        }
      } finally {
        if (originalTimeZone === undefined) delete process.env.TZ;
        else process.env.TZ = originalTimeZone;
      }
    });

    it('uses dcterms.issued or article:published_time over the edit time when created is absent', () => {
      const editOnly = (publication: string) => `
        <html><head>
          <meta name="dcterms.date" content="2026-10-12T12:47:45+1100">
          ${publication}
        </head></html>
      `;
      expect(
        extractPublishedDate(editOnly('<meta name="dcterms.issued" content="2026-10-06">')),
      ).toBe('2026-10-06');
      expect(
        extractPublishedDate(
          editOnly('<meta property="article:published_time" content="2026-10-05T08:00:00+11:00">'),
        ),
      ).toBe('2026-10-05');
    });

    it('never dates a page by modified-time keys', () => {
      expect(
        extractPublishedDate(`
          <html><head>
            <meta name="dcterms.modified" content="2026-10-12">
            <meta property="article:modified_time" content="2026-10-12T12:47:45+11:00">
            <meta property="og:updated_time" content="2026-10-12T12:47:45+1100">
          </head></html>
        `),
      ).toBeNull();
    });

    const editTimeOnly = (generator = '') => `
      <html><head>
        ${generator}
        <meta name="dcterms.date" content="2026-10-12T12:47:45+1100">
        <meta property="og:updated_time" content="2026-10-12T12:47:45+1100">
      </head><body><h1>Report</h1></body></html>
    `;

    it('never dates a GovCMS or Drupal page by dcterms.date', () => {
      for (const generator of [
        '<meta name="Generator" content="Drupal 11 (http://drupal.org) + GovCMS (http://govcms.gov.au)">',
        '<meta name="generator" content="drupal 10 (https://www.drupal.org)">',
        '<meta name="Generator" content="GOVCMS">',
      ]) {
        expect(extractPublishedDateEvidence(editTimeOnly(generator))).toBeNull();
      }
    });

    it('never dates a GovCMS or Drupal page by date metadata of unknown meaning', () => {
      expect(
        extractPublishedDateEvidence(`
          <html><head>
            <meta name="Generator" content="Drupal 10 (https://www.drupal.org)">
            <meta name="date" content="2026-10-12">
          </head><body><h1>Report</h1></body></html>
        `),
      ).toBeNull();
    });

    it('still dates other pages by dcterms.date as a last resort', () => {
      for (const generator of ['', '<meta name="generator" content="WordPress 6.6">']) {
        expect(extractPublishedDateEvidence(editTimeOnly(generator))).toEqual({
          date: '2026-10-12',
          precision: 'day',
        });
      }
    });
  });
});

describe('extractDocumentCandidate', () => {
  it('uses the document title, content, and source date without extracting links', () => {
    const candidate = extractDocumentCandidate(
      `<html>
        <head>
          <meta property="og:title" content="Artificial intelligence governance policy">
          <meta property="article:published_time" content="2026-07-01">
        </head>
        <body>
          <main><h1>Ignored duplicate heading</h1><p>Policy requirements for agencies.</p></main>
          <a href="/related-ai-framework">Related framework</a>
        </body>
      </html>`,
      'https://example.gov.au/ai-policy',
      'Fallback title',
    );

    expect(candidate).toMatchObject({
      url: 'https://example.gov.au/ai-policy',
      title: 'Artificial intelligence governance policy',
      dateHint: '2026-07-01',
      dateHintPrecision: 'day',
    });
    expect(candidate.text).toContain('Policy requirements for agencies');
    expect(candidate.text).not.toContain('Related framework');
  });
});

describe('extractFromHtml with AFP publication cards', () => {
  const card = (slug: string, title: string, date: string) => `
    <div class="views-row multi-column--item">
      <div class="node node__publication card--secondary card">
        <div class="card--readmore">
          <a href="/news-centre/publications/${slug}" aria-label="${title}" hreflang="en">View</a>
        </div>
        <div class="card--date">${date}</div>
        <div class="card--title"><span>${title}</span></div>
        <div class="card--link">
          <a href="/news-centre/publications/${slug}" aria-label="${title}" hreflang="en">View</a>
        </div>
      </div>
    </div>`;
  const LISTING = `<main>${card(
    'artificial-intelligence-strategy-2026-28',
    'Artificial Intelligence Strategy 2026-28',
    '02 Sep 2026',
  )}${card('corporate-plan-2026-27', 'Corporate Plan 2026-27', '31 Aug 2026')}</main>`;
  const INDEX = 'https://www.afp.gov.au/news-centre?field_article_type_target_id=10';

  it('titles a card from the aria-label of its short View link', () => {
    const result = extractFromHtml(LISTING, INDEX, { titlePattern: /Intelligence/ });
    expect(result.itemCount).toBe(2);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      url: 'https://www.afp.gov.au/news-centre/publications/artificial-intelligence-strategy-2026-28',
      title: 'Artificial Intelligence Strategy 2026-28',
      dateHint: '2026-09-02',
      dateHintPrecision: 'day',
    });
  });

  it('keeps items matching a title pattern even when their titles carry no AI signal', () => {
    const result = extractFromHtml(LISTING, INDEX, { titlePattern: /./ });
    expect(result.candidates.map((c) => c.title)).toEqual([
      'Artificial Intelligence Strategy 2026-28',
      'Corporate Plan 2026-27',
    ]);
  });
});

describe('extractFromRss with a title pattern', () => {
  const HANSARD_XML = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <item><title>BILLS : Copyright Amendment Bill 2026 : Second Reading</title>
    <link>https://parlinfo.aph.gov.au/parlInfo/search/display/display.w3p;query=Id%3A%22chamber%2Fhansards%2F1%2F0001%22</link></item>
  <item><title>Federation Chamber : BILLS : Universities Accord Bill 2026 : Second Reading</title>
    <link>https://parlinfo.aph.gov.au/parlInfo/search/display/display.w3p;query=Id%3A%22chamber%2Fhansardr%2F2%2F0002%22</link></item>
  <item><title>STATEMENTS BY MEMBERS : Artificial Intelligence</title>
    <link>https://parlinfo.aph.gov.au/parlInfo/search/display/display.w3p;query=Id%3A%22chamber%2Fhansardr%2F3%2F0003%22</link></item>
  <item><title>PETITIONS : Road safety</title>
    <link>https://parlinfo.aph.gov.au/parlInfo/search/display/display.w3p;query=Id%3A%22chamber%2Fhansardr%2F4%2F0004%22</link></item>
</channel></rss>`;

  it('keeps items matching the pattern even when their titles carry no AI signal', () => {
    const result = extractFromRss(HANSARD_XML, 'https://parlinfo.aph.gov.au/feed', {
      titlePattern: /^(?:Federation Chamber : )?BILLS : /,
    });
    expect(result.itemCount).toBe(4);
    expect(result.candidates.map((c) => c.title)).toEqual([
      'BILLS : Copyright Amendment Bill 2026 : Second Reading',
      'Federation Chamber : BILLS : Universities Accord Bill 2026 : Second Reading',
    ]);
  });

  it('applies the title-only AI filter when no pattern is given', () => {
    const result = extractFromRss(HANSARD_XML, 'https://parlinfo.aph.gov.au/feed');
    expect(result.candidates.map((c) => c.title)).toEqual([
      'STATEMENTS BY MEMBERS : Artificial Intelligence',
    ]);
  });

  it('parses RSS 1.0 RDF feeds using dc:date', () => {
    const rdfXml = `<?xml version="1.0" encoding="UTF-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns="http://purl.org/rss/1.0/">
  <channel rdf:about="https://www.rba.gov.au/rss/rss-cb-media-releases.xml">
    <title>Reserve Bank of Australia | Media Releases</title>
  </channel>
  <item rdf:about="https://www.rba.gov.au/media-releases/2026/mr-26-99.html">
    <title>RBA Guidance on Artificial Intelligence in Payments</title>
    <link>https://www.rba.gov.au/media-releases/2026/mr-26-99.html</link>
    <description>Media release on AI governance in Australian payments infrastructure.</description>
    <dc:date>2026-12-10T15:45+10:00</dc:date>
  </item>
</rdf:RDF>`;
    const result = extractFromRss(rdfXml, 'https://www.rba.gov.au/rss/rss-cb-media-releases.xml');
    expect(result.feedValid).toBe(true);
    expect(result.itemCount).toBe(1);
    expect(result.candidates).toEqual([
      {
        url: 'https://www.rba.gov.au/media-releases/2026/mr-26-99.html',
        title: 'RBA Guidance on Artificial Intelligence in Payments',
        text: 'Media release on AI governance in Australian payments infrastructure.',
        dateHint: '2026-12-10',
        dateHintPrecision: 'day',
      },
    ]);
  });
});

describe('extractFromHtml with emptyStatePattern', () => {
  const URL = 'https://www.legislation.vic.gov.au/whats-new';
  const PATTERN = /There are currently no records to display\b/i;

  it('marks a rendered empty listing as valid when emptyStatePattern matches', () => {
    const html = '<main><h1>What’s New</h1><p>There are currently no records to display. Please check again later.</p></main>';
    const result = extractFromHtml(html, URL, { emptyStatePattern: PATTERN });
    expect(result).toEqual({ itemCount: 0, candidates: [], feedValid: true });
  });

  it('leaves feedValid unset when an empty page does not match emptyStatePattern', () => {
    const html = '<main><h1>What’s New</h1><div class="loading"></div></main>';
    const result = extractFromHtml(html, URL, { emptyStatePattern: PATTERN });
    expect(result).toEqual({ itemCount: 0, candidates: [] });
  });
});
