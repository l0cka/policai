/* @vitest-environment node */

import { describe, expect, it } from 'vitest';
import { buildManualDecision } from '@/test/factories';
import type { Candidate } from '@/lib/pipeline/extract';
import {
  emptyWatchState,
  type SeenCandidate,
  type SourceSnapshot,
  type WatchState,
} from '@/lib/pipeline/collect';
import type { WatchSource } from '@/lib/pipeline/sources';
import type {
  ManualSourceReview,
  SourceEvidence,
  SourceMonitoringState,
} from '@/types';
import {
  validateSourceMonitoring,
  validateWatchSources,
  validateWatchState,
} from './collector';

const INDEX = 'https://www.industry.gov.au/news';
const CANDIDATE = 'https://www.industry.gov.au/news/ai-framework';
const MANUAL_URL = 'https://www.health.gov.au/media';
const SEEN_AT = '2026-10-20T00:00:00.000Z';
const HASH = 'a'.repeat(64);
const NOW = new Date('2026-10-22T00:00:00.000Z');

const seenEntry = (overrides: Partial<SeenCandidate> = {}): SeenCandidate => ({
  firstSeenAt: SEEN_AT,
  sourceId: 'example-source',
  ...overrides,
});

const candidate = (overrides: Partial<Candidate> = {}): Candidate => ({
  url: CANDIDATE,
  title: 'AI framework update',
  text: 'The framework text as published.',
  ...overrides,
});

const stateWith = (seen: Record<string, SeenCandidate>): WatchState => ({
  ...emptyWatchState(),
  seen,
});

describe('validateWatchState seen', () => {
  it('accepts a complete entry and an entry without status or candidate', () => {
    expect(
      validateWatchState(
        stateWith({
          [CANDIDATE]: seenEntry({ status: 'pending', candidate: candidate() }),
          [INDEX]: seenEntry(),
        }),
      ).errors,
    ).toEqual([]);
  });

  it('rejects a state key on a disallowed host', () => {
    expect(
      validateWatchState(stateWith({ 'https://example.com/news': seenEntry() })).errors,
    ).toEqual(['watchState:https://example.com/news: URL is not an allowed official source']);
  });

  it('rejects an invalid firstSeenAt', () => {
    expect(
      validateWatchState(stateWith({ [CANDIDATE]: seenEntry({ firstSeenAt: 'yesterday' }) })).errors,
    ).toEqual([`watchState:${CANDIDATE}: invalid firstSeenAt`]);
  });

  it('rejects a status outside the processing states', () => {
    expect(
      validateWatchState(
        stateWith({ [CANDIDATE]: seenEntry({ status: 'archived' as SeenCandidate['status'] }) }),
      ).errors,
    ).toEqual([`watchState:${CANDIDATE}: invalid status`]);
  });

  it.each(['pending', 'awaiting_review', 'approved'] as const)(
    'requires candidate details while %s',
    (status) => {
      expect(
        validateWatchState(stateWith({ [CANDIDATE]: seenEntry({ status }) })).errors,
      ).toEqual([`watchState:${CANDIDATE}: unresolved entry requires candidate details`]);
    },
  );

  it('accepts terminal states without candidate details', () => {
    expect(
      validateWatchState(stateWith({ [CANDIDATE]: seenEntry({ status: 'dismissed' }) })).errors,
    ).toEqual([]);
    expect(
      validateWatchState(
        stateWith({ [CANDIDATE]: seenEntry({ status: 'failed', lastError: 'HTTP 404' }) }),
      ).errors,
    ).toEqual([]);
  });

  it('requires a lastError on failed entries', () => {
    const failed = seenEntry({ status: 'failed', candidate: candidate() });
    expect(validateWatchState(stateWith({ [CANDIDATE]: failed })).errors).toEqual([
      `watchState:${CANDIDATE}: failed entry requires lastError`,
    ]);
    expect(
      validateWatchState(stateWith({ [CANDIDATE]: { ...failed, lastError: '   ' } })).errors,
    ).toEqual([`watchState:${CANDIDATE}: failed entry requires lastError`]);
  });

  it.each([-1, 1.5])('rejects attempt count %j', (attempts) => {
    expect(validateWatchState(stateWith({ [CANDIDATE]: seenEntry({ attempts }) })).errors).toEqual([
      `watchState:${CANDIDATE}: invalid attempts`,
    ]);
  });

  it('reports a malformed entry or candidate URL instead of throwing', () => {
    expect(
      validateWatchState(
        stateWith({
          [INDEX]: null as never,
          [CANDIDATE]: seenEntry({ status: 'pending', candidate: candidate({ url: 'nope' }) }),
        }),
      ).errors,
    ).toEqual([
      `watchState:${INDEX}: must be an object`,
      `watchState:${CANDIDATE}: invalid candidate URL`,
    ]);
  });

  it('accepts zero attempts', () => {
    expect(validateWatchState(stateWith({ [CANDIDATE]: seenEntry({ attempts: 0 }) })).errors).toEqual([]);
  });

  it('requires the candidate URL to be canonical', () => {
    expect(
      validateWatchState(
        stateWith({
          [CANDIDATE]: seenEntry({
            status: 'pending',
            candidate: candidate({ url: `${CANDIDATE}/` }),
          }),
        }),
      ).errors,
    ).toEqual([`watchState:${CANDIDATE}: candidate URL: URL must use the canonical source representation`]);
  });

  it('requires the state key to match the canonical candidate URL', () => {
    expect(
      validateWatchState(
        stateWith({ [INDEX]: seenEntry({ status: 'pending', candidate: candidate() }) }),
      ).errors,
    ).toEqual([`watchState:${INDEX}: state key must match the canonical candidate URL`]);
  });

  it('requires a change fingerprint to appear in the state key', () => {
    const fingerprinted = candidate({ changeFingerprint: `${HASH}:1` });
    expect(
      validateWatchState(
        stateWith({ [CANDIDATE]: seenEntry({ status: 'pending', candidate: fingerprinted }) }),
      ).errors,
    ).toEqual([`watchState:${CANDIDATE}: state key must match the canonical candidate URL`]);
    const keyed = `${CANDIDATE}#policai-change=${HASH}:1`;
    expect(
      validateWatchState(
        stateWith({ [keyed]: seenEntry({ status: 'pending', candidate: fingerprinted }) }),
      ).errors,
    ).toEqual([]);
    expect(
      validateWatchState(
        stateWith({
          [`${CANDIDATE}#policai-change=other`]: seenEntry({
            status: 'pending',
            candidate: fingerprinted,
          }),
        }),
      ).errors,
    ).toEqual([
      `watchState:${CANDIDATE}#policai-change=other: state key must match the canonical candidate URL`,
    ]);
  });
});

describe('validateWatchState lastCheckedBySource', () => {
  const withChecked = (checked: Record<string, string>): WatchState => ({
    ...emptyWatchState(),
    lastCheckedBySource: checked,
  });

  it('accepts source ids paired with timestamps', () => {
    expect(validateWatchState(withChecked({ 'example-source': SEEN_AT })).errors).toEqual([]);
  });

  it('rejects an empty source id or a value that is not a timestamp', () => {
    expect(validateWatchState(withChecked({ '': SEEN_AT })).errors).toEqual([
      'watchState:lastCheckedBySource:: invalid value',
    ]);
    expect(
      validateWatchState(withChecked({ 'example-source': '2026-10-20' })).errors,
    ).toEqual(['watchState:lastCheckedBySource:example-source: invalid value']);
  });
});

describe('validateWatchState sourceSnapshots', () => {
  const snapshot = (overrides: Partial<SourceSnapshot> = {}): SourceSnapshot => ({
    contentHash: HASH,
    firstCheckedAt: SEEN_AT,
    lastCheckedAt: '2026-10-21T00:00:00.000Z',
    ...overrides,
  });
  const withSnapshots = (snapshots: Record<string, SourceSnapshot>): WatchState => ({
    ...emptyWatchState(),
    sourceSnapshots: snapshots,
  });

  it('accepts a snapshot with and without a changeCount', () => {
    expect(validateWatchState(withSnapshots({ 'example-source': snapshot() })).errors).toEqual([]);
    expect(
      validateWatchState(withSnapshots({ 'example-source': snapshot({ changeCount: 0 }) })).errors,
    ).toEqual([]);
  });

  it('rejects a contentHash that is not SHA-256', () => {
    expect(
      validateWatchState(
        withSnapshots({ 'example-source': snapshot({ contentHash: 'A'.repeat(64) }) }),
      ).errors,
    ).toEqual(['watchState:sourceSnapshots:example-source: invalid contentHash']);
  });

  it.each(['firstCheckedAt', 'lastCheckedAt'] as const)('rejects an invalid %s', (field) => {
    const broken =
      field === 'firstCheckedAt'
        ? snapshot({ firstCheckedAt: 'yesterday' })
        : snapshot({ lastCheckedAt: 'yesterday' });
    expect(validateWatchState(withSnapshots({ 'example-source': broken })).errors).toEqual([
      `watchState:sourceSnapshots:example-source: invalid ${field}`,
    ]);
  });

  it.each([-1, 1.5])('rejects changeCount %j', (changeCount) => {
    expect(
      validateWatchState(withSnapshots({ 'example-source': snapshot({ changeCount }) })).errors,
    ).toEqual(['watchState:sourceSnapshots:example-source: invalid changeCount']);
  });
});

describe('validateWatchSources structure', () => {
  const source = (overrides: Partial<WatchSource> = {}): WatchSource => ({
    id: 'example-source',
    bodyId: 'test-body',
    name: 'Example source',
    jurisdiction: 'federal',
    category: 'government',
    url: INDEX,
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    ...overrides,
  });
  const errorsOf = (sources: WatchSource[]) => validateWatchSources(sources, NOW).errors;

  it('accepts a well-formed automatic source', () => {
    expect(errorsOf([source()])).toEqual([]);
    expect(validateWatchSources([source()], NOW).warnings).toEqual([]);
  });

  it('reports a missing id', () => {
    expect(errorsOf([source({ id: '' })])).toEqual(['watchSources:: missing id']);
  });

  it('reports a duplicate id', () => {
    expect(
      errorsOf([source(), source({ id: 'example-source', url: 'https://www.health.gov.au/news' })]),
    ).toEqual(['watchSources:example-source: duplicate id']);
  });

  it('rejects a URL outside the allowed official hosts', () => {
    expect(errorsOf([source({ url: 'https://example.com/news' })])).toEqual([
      'watchSources:example-source: URL is not an allowed official source',
    ]);
  });

  it('rejects a URL that is not canonical', () => {
    expect(errorsOf([source({ url: `${INDEX}/` })])).toEqual([
      'watchSources:example-source: URL must use the canonical source representation',
    ]);
  });

  it('detects duplicate source URLs across different ids', () => {
    expect(errorsOf([source(), source({ id: 'second', url: INDEX })])).toEqual([
      'watchSources:second: duplicate source URL (also on watchSources:example-source)',
    ]);
  });

  it('treats a tracking-parameter variant of one source URL as a duplicate', () => {
    expect(
      errorsOf([source({ url: `${INDEX}?utm_source=x` }), source({ id: 'second', url: INDEX })]),
    ).toEqual([
      'watchSources:example-source: URL must use the canonical source representation',
      'watchSources:second: duplicate source URL (also on watchSources:example-source)',
    ]);
  });

  it('rejects a kind outside the source kinds', () => {
    expect(errorsOf([source({ kind: 'pdf' as WatchSource['kind'] })])).toEqual([
      'watchSources:example-source: invalid kind',
    ]);
  });

  it('couples billList to bill-list sources in both directions', () => {
    expect(errorsOf([source({ kind: 'bill-list' })])).toEqual([
      'watchSources:example-source: billList names the reader of a bill-list source, and only of one',
    ]);
    expect(errorsOf([source({ billList: 'nsw' })])).toEqual([
      'watchSources:example-source: billList names the reader of a bill-list source, and only of one',
    ]);
    expect(errorsOf([source({ kind: 'bill-list', billList: 'nt' })])).toEqual([]);
  });

  it('rejects a schedule outside daily and weekly', () => {
    expect(errorsOf([source({ schedule: 'hourly' as WatchSource['schedule'] })])).toEqual([
      'watchSources:example-source: invalid schedule',
    ]);
  });

  it('validates admittedAt as a calendar date', () => {
    expect(errorsOf([source({ admittedAt: '2026-11-26' })])).toEqual([]);
    expect(errorsOf([source({ admittedAt: '2026-13-01' })])).toEqual([
      'watchSources:example-source: admittedAt must be YYYY-MM-DD',
    ]);
    expect(errorsOf([source({ admittedAt: '26-11-2026' })])).toEqual([
      'watchSources:example-source: admittedAt must be YYYY-MM-DD',
    ]);
  });

  it('requires minimumItemCount to be a non-negative integer', () => {
    expect(errorsOf([source({ minimumItemCount: 0 })])).toEqual([]);
    expect(errorsOf([source({ minimumItemCount: -1 })])).toEqual([
      'watchSources:example-source: minimumItemCount must be a non-negative integer',
    ]);
    expect(errorsOf([source({ minimumItemCount: 1.5 })])).toEqual([
      'watchSources:example-source: minimumItemCount must be a non-negative integer',
    ]);
  });

  it('forbids minimumItemCount on document sources', () => {
    expect(errorsOf([source({ kind: 'document', minimumItemCount: 5 })])).toEqual([
      'watchSources:example-source: document sources cannot set minimumItemCount',
    ]);
  });
});

describe('validateSourceMonitoring', () => {
  const manualSource: WatchSource = {
    id: 'manual-source',
    bodyId: 'test-body',
    name: 'Manual source',
    jurisdiction: 'federal',
    category: 'government',
    url: MANUAL_URL,
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: buildManualDecision(),
  };
  const automaticSource: WatchSource = {
    ...manualSource,
    id: 'automatic-source',
    url: INDEX,
    automation: 'automatic',
  };
  const review = (overrides: Partial<ManualSourceReview> = {}): ManualSourceReview => ({
    sourceId: manualSource.id,
    status: 'checked',
    reviewedAt: '2026-10-20T00:00:00.000Z',
    reviewedBy: 'editor',
    evidence: { url: MANUAL_URL },
    notes: 'Inspected the complete source listing in a browser.',
    ...overrides,
  });
  const run = (
    manualReviews: ManualSourceReview[],
    sources: WatchSource[] = [manualSource],
  ) =>
    validateSourceMonitoring(
      { manualReviews } satisfies SourceMonitoringState,
      sources,
      NOW,
    );
  const errorsOf = (
    manualReviews: ManualSourceReview[],
    sources: WatchSource[] = [manualSource],
  ) => run(manualReviews, sources).errors;

  it('reports a manualReviews field that is not an array', () => {
    expect(
      validateSourceMonitoring(
        { manualReviews: undefined } as unknown as SourceMonitoringState,
        [],
        NOW,
      ),
    ).toEqual({
      errors: ['sourceMonitoring: manualReviews must be an array'],
      warnings: [],
    });
  });

  it('accepts a complete review of a manual source', () => {
    expect(run([review()])).toEqual({ errors: [], warnings: [] });
  });

  it('reports a review that is not an object instead of throwing', () => {
    expect(errorsOf([null as never])).toEqual([
      'sourceMonitoring: manualReviews[0] must be an object',
    ]);
  });

  it('reports a duplicate review once', () => {
    expect(errorsOf([review(), review()])).toEqual([
      'sourceMonitoring:manual-source: duplicate manual source review',
    ]);
  });

  it('reports reviews of unknown sources', () => {
    expect(errorsOf([{ ...review(), sourceId: 'ghost' }])).toEqual([
      'sourceMonitoring:ghost: unknown source id',
    ]);
  });

  it('reports reviews of automatic sources', () => {
    expect(
      errorsOf(
        [review({ sourceId: automaticSource.id, evidence: { url: automaticSource.url } })],
        [automaticSource],
      ),
    ).toEqual(['sourceMonitoring:automatic-source: source is not configured for manual review']);
  });

  it('rejects a status outside the review statuses', () => {
    expect(
      errorsOf([review({ status: 'skipped' as ManualSourceReview['status'] })]),
    ).toEqual(['sourceMonitoring:manual-source: invalid status']);
  });

  it('rejects a malformed reviewedAt and tolerates clock skew inside the window', () => {
    expect(errorsOf([review({ reviewedAt: '2026-10-20' })])).toEqual([
      'sourceMonitoring:manual-source: invalid reviewedAt',
    ]);
    expect(errorsOf([review({ reviewedAt: '2026-10-22T00:04:00.000Z' })])).toEqual([]);
  });

  it('requires the reviewer identity', () => {
    expect(errorsOf([review({ reviewedBy: '   ' })])).toEqual([
      'sourceMonitoring:manual-source: reviewedBy is required',
    ]);
  });

  it('requires substantive notes of at least 20 characters', () => {
    expect(errorsOf([review({ notes: ' '.repeat(25) })])).toEqual([
      'sourceMonitoring:manual-source: substantive inspection notes of at least 20 characters are required',
    ]);
    expect(errorsOf([review({ notes: 'x'.repeat(20) })])).toEqual([]);
  });

  it('requires evidence that matches the source catalogue in canonical form', () => {
    expect(errorsOf([review({ evidence: { url: 'https://www.health.gov.au/other' } })])).toEqual([
      'sourceMonitoring:manual-source: evidence URL must match the source catalogue',
    ]);
    expect(
      errorsOf([review({ evidence: { url: `${MANUAL_URL}?utm_source=x` } })]),
    ).toEqual(['sourceMonitoring:manual-source: evidence URL: URL must use the canonical source representation']);
  });

  it('judges the evidence final URL against the allowed hosts and canonical form', () => {
    expect(
      errorsOf([review({ evidence: { url: MANUAL_URL, finalUrl: 'https://example.com/landing' } })]),
    ).toEqual(['sourceMonitoring:manual-source: evidence final URL must be an allowed source']);
    expect(
      errorsOf([review({ evidence: { url: MANUAL_URL, finalUrl: `${MANUAL_URL}/` } })]),
    ).toEqual(['sourceMonitoring:manual-source: evidence final URL: URL must use the canonical source representation']);
    expect(
      errorsOf([review({ evidence: { url: MANUAL_URL, finalUrl: 'https://www.health.gov.au/landing' } })]),
    ).toEqual([]);
  });

  it('validates the evidence retrieval and publication metadata', () => {
    expect(
      errorsOf([review({ evidence: { url: MANUAL_URL, retrievedAt: 'yesterday' } })]),
    ).toEqual(['sourceMonitoring:manual-source: invalid evidence retrievedAt']);
    expect(
      errorsOf([review({ evidence: { url: MANUAL_URL, contentHash: 'nope' } })]),
    ).toEqual(['sourceMonitoring:manual-source: evidence contentHash must be SHA-256']);
    expect(
      errorsOf([review({ evidence: { url: MANUAL_URL, publishedAt: '2026-13-01' } })]),
    ).toEqual(['sourceMonitoring:manual-source: invalid evidence publishedAt']);
  });

  it('requires a date precision to name a real precision and a publication date', () => {
    expect(
      errorsOf([
        review({
          evidence: {
            url: MANUAL_URL,
            publishedAt: '2026-07-01',
            publishedAtPrecision: 'decade' as SourceEvidence['publishedAtPrecision'],
          },
        }),
      ]),
    ).toEqual(['sourceMonitoring:manual-source: invalid evidence date precision']);
    expect(
      errorsOf([review({ evidence: { url: MANUAL_URL, publishedAtPrecision: 'day' } })]),
    ).toEqual(['sourceMonitoring:manual-source: evidence date precision requires publishedAt']);
    expect(
      errorsOf([
        review({ evidence: { url: MANUAL_URL, publishedAt: '2026-07-01', publishedAtPrecision: 'day' } }),
      ]),
    ).toEqual([]);
  });

  it.each([
    ['title', { title: '  ' }],
    ['publisher', { publisher: '  ' }],
    ['contentType', { contentType: '  ' }],
  ] as const)('rejects a blank evidence %s', (field, evidence) => {
    expect(
      errorsOf([review({ evidence: { url: MANUAL_URL, ...evidence } })]),
    ).toEqual([`sourceMonitoring:manual-source: evidence ${field} cannot be blank`]);
  });

  it('warns for enabled manual sources without a recorded review', () => {
    expect(run([]).warnings).toEqual([
      'sourceMonitoring:manual-source: no manual source review has been recorded',
    ]);
    expect(run([review()]).warnings).toEqual([]);
    expect(run([], [{ ...manualSource, enabled: false }]).warnings).toEqual([]);
  });
});