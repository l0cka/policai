import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LegalDocument } from './LegalDocument';

describe('LegalDocument', () => {
  it('renders the document once every review item is resolved', () => {
    const html = renderToStaticMarkup(
      <LegalDocument
        title="Terms"
        sections={[
          { html: '<h2>Website terms</h2>', unresolvedReviewItems: 0 },
          { id: 'commercial-terms', html: '<h2>Commercial terms</h2>', unresolvedReviewItems: 0 },
        ]}
      />,
    );
    expect(html).toContain('<h2>Website terms</h2>');
    expect(html).toContain('id="commercial-terms"');
    expect(html).not.toContain('being finalised');
  });

  it('withholds a draft that still has lawyer review items and says it is not in force', () => {
    const html = renderToStaticMarkup(
      <LegalDocument
        title="Terms"
        sections={[
          { html: '<h2>Website terms</h2>', unresolvedReviewItems: 0 },
          { html: '<p>[REVIEW REQUIRED – CORP-01]</p>', unresolvedReviewItems: 1 },
        ]}
      />,
    );
    expect(html).toContain('being finalised and is not yet in force');
    expect(html).not.toContain('REVIEW REQUIRED');
    expect(html).not.toContain('Website terms');
  });
});
