/* @vitest-environment node */

import { describe, expect, it } from 'vitest';
import type { RecordVerification, SourceEvidence } from '@/types';
import { validateVerification } from './verification';

const CANONICAL = 'https://www.industry.gov.au/policies/ai-framework';
const HASH = 'a'.repeat(64);

function verification(source: Partial<SourceEvidence> = {}, overrides: Partial<RecordVerification> = {}): RecordVerification {
  return {
    status: 'verified',
    source: { url: CANONICAL, contentHash: HASH, ...source },
    checkedAt: '2026-07-10T00:00:00.000Z',
    checkedBy: 'reviewer',
    method: 'manual',
    ...overrides,
  };
}

const errorsOf = (value: RecordVerification | undefined) =>
  validateVerification('record', CANONICAL, value).errors;

const messagesOf = (value: RecordVerification | undefined) =>
  errorsOf(value).map((error) =>
    error
      .replace(/^record: verification source: /, '')
      .replace(/^record: verification final source: /, '')
      .replace(/^record: /, ''),
  );

describe('validateVerification', () => {
  it('reports missing verification metadata as the only error', () => {
    expect(validateVerification('record', CANONICAL, undefined).errors).toEqual(['record: missing verification metadata']);
    expect(messagesOf({} as unknown as RecordVerification)).toContain('invalid verification status');
    expect(messagesOf({} as unknown as RecordVerification)).toContain('verification source URL is required');
  });

  it('requires a source URL before judging the evidence behind it', () => {
    expect(messagesOf(verification({ url: '' }))).toContain('verification source URL is required');
    expect(messagesOf({ ...verification(), source: undefined as unknown as SourceEvidence })).toContain(
      'verification source URL is required',
    );
  });

  it('accepts a verified record with canonical source evidence and reports nothing', () => {
    const report = validateVerification('record', CANONICAL, verification());
    expect(report).toEqual({ errors: [], warnings: [] });
  });

  it('refuses a source URL that is not canonical or does not match the canonical URL', () => {
    expect(messagesOf(verification({ url: `${CANONICAL}#section` }))).toContain('URL must use the canonical source representation');
    expect(messagesOf(verification({ url: 'https://www.industry.gov.au/policies/other-framework' }))).toContain(
      'verification source URL must match canonical URL',
    );
    expect(messagesOf(verification({ url: 'https://example.com/policies/ai-framework' }))).toContain(
      'verification source is not an allowed host',
    );
  });

  it('judges the final URL against the allowed hosts and canonical form', () => {
    expect(messagesOf(verification({ finalUrl: 'https://example.com/landing' }))).toContain(
      'verification final URL is not an allowed host',
    );
    expect(messagesOf(verification({ finalUrl: `${CANONICAL}#section` }))).toContain(
      'URL must use the canonical source representation',
    );
    expect(messagesOf(verification({ finalUrl: 'https://www.industry.gov.au/landing' }))).toEqual([]);
  });

  it('rejects a non SHA-256 contentHash and malformed publication metadata', () => {
    expect(messagesOf(verification({ contentHash: 'not-a-hash' }))).toContain(
      'verification contentHash must be SHA-256',
    );
    expect(messagesOf(verification({ publishedAt: '2026-13-01' }))).toContain(
      'invalid verification publishedAt "2026-13-01"',
    );
    expect(messagesOf(verification({ publishedAtPrecision: 'decade' as SourceEvidence['publishedAtPrecision'] }))).toContain(
      'invalid source publishedAtPrecision',
    );
    expect(messagesOf(verification({ publishedAt: undefined, publishedAtPrecision: 'day' }))).toContain(
      'source publishedAtPrecision requires publishedAt',
    );
    expect(messagesOf(verification({ publishedAt: '2026-07-01', publishedAtPrecision: 'day' }))).toEqual([]);
  });

  it('rejects malformed timestamps on retrievedAt, checkedAt and lastSourceAuditAt', () => {
    const errors = messagesOf(
      verification(
        { retrievedAt: 'yesterday' },
        { checkedAt: 'not-a-timestamp', lastSourceAuditAt: 'also-not' },
      ),
    );
    expect(errors).toContain('invalid verification retrievedAt "yesterday"');
    expect(errors).toContain('invalid verification checkedAt "not-a-timestamp"');
    expect(errors).toContain('invalid verification lastSourceAuditAt "also-not"');
  });

  it('requires the complete manual extraction evidence set bound to the source contentHash', () => {
    const errors = messagesOf(
      verification({
        contentHash: '',
        manualExtraction: {
          method: 'unreviewed' as 'ocr',
          extractedAt: 'not-a-timestamp',
          extractedBy: '  ',
          notes: '',
          textHash: 'not-a-hash',
          characterCount: 3,
        },
      }),
    );
    expect(errors).toContain('invalid manual extraction method');
    expect(errors).toContain('invalid manual extraction timestamp');
    expect(errors).toContain('manual extraction requires an editor');
    expect(errors).toContain('manual extraction requires notes');
    expect(errors).toContain('manual extraction textHash must be SHA-256');
    expect(errors).toContain('manual extraction characterCount must be at least 20');
    expect(errors).toContain('manual extraction requires a source contentHash');
  });

  it('accepts complete manual extraction evidence of at least 20 characters', () => {
    expect(
      messagesOf(
        verification({
          manualExtraction: {
            method: 'ocr',
            extractedAt: '2026-07-09T00:00:00.000Z',
            extractedBy: 'reviewer',
            notes: 'Transcribed the scanned notice by hand.',
            textHash: HASH,
            characterCount: 20,
          },
        }),
      ),
    ).toEqual([]);
  });

  it('requires substantive browser capture evidence matching the source retrieval', () => {
    const capture = {
      method: 'browser' as const,
      capturedAt: '2026-07-09T00:00:00.000Z',
      capturedBy: 'reviewer',
      notes: 'short',
      pageContentHash: 'not-a-hash',
      characterCount: 10,
    };
    const errors = messagesOf(
      verification(
        { contentHash: '', retrievedAt: '2026-07-10T00:00:00.000Z', browserCapture: capture },
        { checkedAt: '2026-07-11T00:00:00.000Z' },
      ),
    );
    expect(errors).toContain('browser capture requires substantive notes');
    expect(errors).toContain('browser capture pageContentHash must be SHA-256');
    expect(errors).toContain('browser capture characterCount must be between 20 and 500000');
    expect(errors).toContain('browser capture requires a source contentHash');
    expect(errors).toContain('browser capture timestamp must match source retrieval');
  });

  it('accepts a browser capture whose timestamp matches the retrieval', () => {
    expect(
      messagesOf(
        verification({
          retrievedAt: '2026-07-09T00:00:00.000Z',
          browserCapture: {
            method: 'browser',
            capturedAt: '2026-07-09T00:00:00.000Z',
            capturedBy: 'reviewer',
            notes: 'Captured the page rendered in a real browser.',
            pageContentHash: HASH,
            characterCount: 500_000,
          },
        }),
      ),
    ).toEqual([]);
  });

  it('refuses a reviewed date that predates the source retrieval or lacks substantive notes', () => {
    const errors = messagesOf(
      verification({
        retrievedAt: '2026-07-10T00:00:00.000Z',
        reviewedDate: {
          date: 'not-a-date',
          precision: 'decade' as 'day',
          reviewedAt: '2026-07-09T00:00:00.000Z',
          reviewedBy: '',
          notes: 'too short',
        },
      }),
    );
    expect(errors).toContain('reviewed date must be an exact calendar date');
    expect(errors).toContain('invalid reviewed date precision');
    expect(errors).toContain('reviewed date requires an editor');
    expect(errors).toContain('reviewed date requires substantive notes');
    expect(errors).toContain('reviewed date cannot predate source retrieval');
  });

  it('accepts complete reviewed date evidence after retrieval', () => {
    expect(
      messagesOf(
        verification({
          retrievedAt: '2026-07-08T00:00:00.000Z',
          reviewedDate: {
            date: '2026-07-01',
            precision: 'day',
            reviewedAt: '2026-07-09T00:00:00.000Z',
            reviewedBy: 'reviewer',
            notes: 'Confirmed the date in the official source.',
          },
        }),
      ),
    ).toEqual([]);
  });

  it('judges linked documents for public HTTPS, canonical URLs, duplicates and hashes', () => {
    const errors = messagesOf(
      verification({
        contentHash: '',
        linkedDocuments: [
          'not-an-object',
          { url: 'http://www.industry.gov.au/doc', contentHash: HASH },
          { url: 'https://www.industry.gov.au/doc', contentHash: 'not-a-hash' },
          { url: 'https://www.industry.gov.au/other/', contentHash: HASH },
          { url: 'https://www.industry.gov.au/doc?utm_source=x', contentHash: HASH },
        ] as unknown as SourceEvidence['linkedDocuments'],
      }),
    );
    expect(errors).toContain('linkedDocuments require a composite verification contentHash');
    expect(errors).toContain('linkedDocuments[0]: document evidence must be an object');
    expect(errors).toContain('linkedDocuments[1]: URL must be public HTTPS');
    expect(errors).toContain('linkedDocuments[2]: contentHash must be SHA-256');
    expect(errors).toContain('linkedDocuments[3]: URL must use the canonical source representation');
    expect(errors).toContain('linkedDocuments[4]: duplicate URL');
  });

  it('rejects a non-array linkedDocuments and malformed document timestamps and final URLs', () => {
    const errors = messagesOf(
      verification({
        linkedDocuments: { url: 'https://www.industry.gov.au/doc' } as unknown as SourceEvidence['linkedDocuments'],
      }),
    );
    expect(errors).toContain('linkedDocuments must be an array');
    expect(
      messagesOf(
        verification({
          linkedDocuments: [
            { url: 'https://www.industry.gov.au/doc', contentHash: HASH, retrievedAt: 'yesterday', finalUrl: 'http://www.industry.gov.au/final' },
          ],
        }),
      ),
    ).toContain('linkedDocuments[0]: invalid retrievedAt');
    expect(
      messagesOf(
        verification({
          linkedDocuments: [
            { url: 'https://www.industry.gov.au/doc', contentHash: HASH, finalUrl: 'http://www.industry.gov.au/final' },
          ],
        }),
      ),
    ).toContain('linkedDocuments[0]: final URL must be public HTTPS');
  });

  it('requires verified records to carry a fingerprint, check timestamp, reviewer and manual method', () => {
    const errors = messagesOf(
      verification({ contentHash: '' }, { checkedAt: undefined, checkedBy: ' ', method: 'automated' }),
    );
    expect(errors).toContain('verified records require a SHA-256 source fingerprint');
    expect(errors).toContain('verified records require checkedAt');
    expect(errors).toContain('verified records require checkedBy');
    expect(errors).toContain('verified records require manual editorial verification');
  });

  it('refuses a future checkedAt beyond the clock skew tolerance', () => {
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    expect(messagesOf(verification({}, { checkedAt: future }))).toContain(
      'verification checkedAt cannot be in the future',
    );
    const withinSkew = new Date(Date.now() + 60 * 1000).toISOString();
    expect(messagesOf(verification({}, { checkedAt: withinSkew }))).not.toContain(
      'verification checkedAt cannot be in the future',
    );
  });

  it('refuses a retrieval after verification unless lastSourceAuditAt covers it', () => {
    const source = verification(
      { retrievedAt: '2026-07-16T12:00:00.000Z' },
      { checkedAt: '2026-07-16T10:00:00.000Z' },
    );
    expect(messagesOf(source)).toContain(
      'verification source retrieval cannot follow editorial verification without lastSourceAuditAt',
    );
    expect(
      messagesOf(verification({ retrievedAt: '2026-07-16T12:00:00.000Z' }, { checkedAt: '2026-07-16T10:00:00.000Z', lastSourceAuditAt: '2026-07-16T13:00:00.000Z' })),
    ).not.toContain(
      'verification source retrieval cannot follow editorial verification without lastSourceAuditAt',
    );
    expect(
      messagesOf(verification({ retrievedAt: '2026-07-16T12:00:00.000Z' }, { checkedAt: '2026-07-16T10:00:00.000Z', lastSourceAuditAt: '2026-07-16T09:00:00.000Z' })),
    ).toContain(
      'verification source retrieval cannot follow editorial verification without lastSourceAuditAt',
    );
  });

  it('leaves an unverified record to its evidence without the verified gates', () => {
    const report = validateVerification(
      'record',
      CANONICAL,
      verification({ contentHash: 'not-a-hash' }, { status: 'needs_review', checkedAt: undefined, checkedBy: undefined, method: undefined }),
    );
    expect(report.errors).toEqual(['record: verification contentHash must be SHA-256']);
  });
});