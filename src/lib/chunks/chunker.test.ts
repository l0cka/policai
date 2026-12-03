import { describe, expect, it } from 'vitest';
import { chunkStructuredDocument, inferClauseKind } from './chunker';
import { extractStructuredHtml } from './structured-extract';

describe('chunkStructuredDocument', () => {
  const sampleHtml = `<!doctype html>
    <html>
      <body>
        <main>
          <h1>Practice Note SC Gen 23</h1>
          <h2 id="commencement">1. Commencement and Scope</h2>
          <p>1.1 This Practice Note applies to all civil and criminal proceedings in the Supreme Court of New South Wales.</p>
          <h2 id="affidavits">2. Affidavits and Witness Statements</h2>
          <p>9. Generative AI must not be used to generate the content of an affidavit, witness statement, or character reference.</p>
          <p>10. Practitioners must verify all citations independently before filing submissions.</p>
        </main>
      </body>
    </html>`;

  it('produces deterministic heading-aware chunks with locators, clause kinds, and contextual embedding headers', () => {
    const document = extractStructuredHtml(sampleHtml, 'Practice Note SC Gen 23');
    const result = chunkStructuredDocument({
      policyId: 'nsw-supreme-court-sc-gen-23',
      policyTitle: 'Practice Note SC Gen 23',
      jurisdiction: 'nsw',
      policyType: 'practice_note',
      legalForce: 'binding',
      themes: ['courts-and-tribunals', 'generative-ai'],
      sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      sourceContentHash: 'a'.repeat(64),
      reproduction: {
        tier: 'verbatim_full',
        licenceLabel: 'CC BY 4.0',
        licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
        reason: 'creative_commons:CC-BY-4.0',
      },
      document,
      generatedAt: '2026-12-03T00:00:00.000Z',
    });

    expect(result.publicBundle.chunkCount).toBe(2);
    expect(result.publicBundle.chunks[0].headingPath).toEqual([
      'Practice Note SC Gen 23',
      '1. Commencement and Scope',
    ]);
    expect(result.publicBundle.chunks[0].anchorSlug).toBe('commencement');
    expect(result.publicBundle.chunks[0].clauseKind).toBe('scope');
    expect(result.publicBundle.chunks[0].text).toContain('Supreme Court of New South Wales');

    expect(result.publicBundle.chunks[1].clauseKind).toBe('prohibition');
    expect(result.publicBundle.chunks[1].anchorSlug).toBe('affidavits');
    expect(result.embeddingInputs[1].contextualText).toContain(
      '[NSW | Practice Note SC Gen 23 | binding |',
    );
    expect(result.manifestEntry.outline).toHaveLength(2);
  });

  it('retains full text in privateBundle for embedding while stripping text from publicBundle on pinpoint_excerpt', () => {
    const document = extractStructuredHtml(sampleHtml, 'Practice Note SC Gen 23');
    const result = chunkStructuredDocument({
      policyId: 'nsw-supreme-court-sc-gen-23',
      policyTitle: 'Practice Note SC Gen 23',
      jurisdiction: 'nsw',
      policyType: 'practice_note',
      legalForce: 'binding',
      themes: ['courts-and-tribunals'],
      sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
      sourceContentHash: 'a'.repeat(64),
      reproduction: {
        tier: 'pinpoint_excerpt',
        licenceLabel: 'Custom terms',
        reason: 'restricted_custom',
      },
      document,
      generatedAt: '2026-12-03T00:00:00.000Z',
    });

    expect(result.privateBundle.chunks[1].text).toContain('must not be used');
    expect(result.publicBundle.chunks[1].text).toBeUndefined();
    expect(result.publicBundle.chunks[1].excerpt).toContain('must not be used');
    expect(result.embeddingInputs[1].contextualText).toContain('verify all citations');
  });

  it('does not mislabel non-binding guidance or Overview headings as obligations', () => {
    expect(
      inferClauseKind(
        'This overview describes what an organisation must consider when adopting open-weight models.',
        ['Open-weight AI models', 'Overview'],
        'guidance',
      ),
    ).toBe('background');
    expect(
      inferClauseKind(
        'Organisations must monitor model updates as part of good practice.',
        ['Monitoring and maintenance'],
        'guidance',
      ),
    ).toBe('guidance');
  });
});
