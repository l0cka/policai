/* @vitest-environment node */

import { unlink, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type {
  Development,
  Policy,
  PolicyDraft,
  SourceReview,
  TimelineEvent,
} from '@/types';

const {
  analyseContentRelevance,
  createPolicy,
  createSourceReview,
  createTimelineEvent,
  documentKindFromBytes,
  extractRetrievedDocument,
  getDevelopments,
  getPolicies,
  getSourceReviewById,
  getSourceReviews,
  getTimelineEvents,
  logMcpAuditEvent,
  markCollectionReviewed,
  retireTimelineEventsCiting,
  retrieveSource,
  sourceUrlExists,
  upsertDevelopment,
  upsertManualSourceReview,
  updateDevelopment,
  updatePolicy,
  updateTimelineEvent,
  updateSourceReview,
} = vi.hoisted(() => ({
  analyseContentRelevance: vi.fn(),
  createPolicy: vi.fn(),
  createSourceReview: vi.fn(),
  createTimelineEvent: vi.fn(),
  documentKindFromBytes: vi.fn(),
  extractRetrievedDocument: vi.fn(),
  getDevelopments: vi.fn(),
  getPolicies: vi.fn(),
  getSourceReviewById: vi.fn(),
  getSourceReviews: vi.fn(),
  getTimelineEvents: vi.fn(),
  logMcpAuditEvent: vi.fn(),
  markCollectionReviewed: vi.fn(),
  retireTimelineEventsCiting: vi.fn(),
  retrieveSource: vi.fn(),
  sourceUrlExists: vi.fn(),
  upsertDevelopment: vi.fn(),
  upsertManualSourceReview: vi.fn(),
  updateDevelopment: vi.fn(),
  updatePolicy: vi.fn(),
  updateTimelineEvent: vi.fn(),
  updateSourceReview: vi.fn(),
}));

vi.mock('@/lib/analysis', () => ({ analyseContentRelevance }));
vi.mock('@/lib/pipeline/content', () => ({ extractRetrievedDocument }));
vi.mock('@/lib/pipeline/fetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/pipeline/fetch')>();
  return {
    documentKindFromBytes,
    matchesRetrievedContent: actual.matchesRetrievedContent,
    looksLikeBotChallenge: actual.looksLikeBotChallenge,
    SourceFetchError: actual.SourceFetchError,
    retrieveSource,
  };
});
const courtFile = vi.hoisted(() => ({ requirements: [] as unknown[] }));
vi.mock('@/lib/file-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/file-store')>();
  const isCourtFile = (file: string) => file.endsWith('court-requirements.json');
  return {
    ...actual,
    readJsonFile: async (file: string, fallback: unknown) =>
      isCourtFile(file) ? courtFile.requirements : actual.readJsonFile(file, fallback),
    writeJsonFile: async (file: string, value: unknown) => {
      if (!isCourtFile(file)) return actual.writeJsonFile(file, value);
      courtFile.requirements = value as unknown[];
    },
  };
});
vi.mock('@/lib/data-service', () => ({
  createPolicy,
  createSourceReview,
  createTimelineEvent,
  getDevelopments,
  getPolicies,
  getSourceReviewById,
  getSourceReviews,
  getTimelineEvents,
  logMcpAuditEvent,
  markCollectionReviewed,
  retireTimelineEventsCiting,
  sourceUrlExists,
  upsertDevelopment,
  upsertManualSourceReview,
  updateDevelopment,
  updatePolicy,
  updateTimelineEvent,
  updateSourceReview,
}));

import {
  approveStagedSource,
  policyRevisionHash,
  publishStagedSource,
  recordManualSourceReview,
  rejectStagedSource,
  RETAINED_SNAPSHOT_APPROVAL_NOTE,
  stageSourceCapture,
  stageSourceUrl,
} from './source-ingest';
import { SourceFetchError } from '@/lib/pipeline/fetch';
import { timelineRevisionHash } from './policy-revision';
import { buildPolicy } from '@/test/factories';
import { THEMES } from '@/lib/themes';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { followLegislation, followTargets } from '@/lib/legislation/follow';
import { parseFrlTitle } from '@/lib/legislation/frl-title';

const SOURCE_URL = 'https://example.gov.au/policy';
const DISCOVERY_URL = 'https://policy.example.com/analysis';

function buildDraft(overrides: Partial<PolicyDraft> = {}): PolicyDraft {
  const dates =
    overrides.dates ??
    (overrides.effectiveDate
      ? [
          {
            type: 'published' as const,
            date: overrides.effectiveDate,
            precision: 'day' as const,
            primary: true,
            source: {
              url: SOURCE_URL,
              contentHash: 'a'.repeat(64),
              publishedAt:
                overrides.effectiveDate instanceof Date
                  ? overrides.effectiveDate.toISOString().slice(0, 10)
                  : overrides.effectiveDate,
              publishedAtPrecision: 'day' as const,
            },
          },
        ]
      : undefined);
  return {
    id: 'draft-policy',
    title: 'Draft AI policy',
    description: 'A source-backed policy description.',
    jurisdiction: 'federal',
    type: 'policy',
    status: 'active',
    agencies: ['Example Department'],
    sourceUrl: SOURCE_URL,
    content: 'Verified key policy details.',
    aiSummary: 'Machine-assisted summary.',
    tags: ['ai'],
    themes: ['ai-governance'],
    createdAt: '2026-07-16T00:00:00.000Z',
    updatedAt: '2026-07-16T00:00:00.000Z',
    dates,
    ...overrides,
  };
}

function legislativeDraft(): PolicyDraft {
  return buildDraft({
    id: 'example-bill-2026',
    title: 'Example Bill 2026',
    type: 'legislation',
    status: 'proposed',
    effectiveDate: '2026-07-01',
    legislative: {
      kind: 'bill',
      ref: { register: 'aph', billId: 'r9999' },
      origin: 'private_member',
      events: [
        { date: '2026-07-01', precision: 'day', event: { kind: 'introduced', chamber: 'lower' }, source: { url: SOURCE_URL } },
      ],
    },
  });
}

function buildTimelineEventFixture(overrides: Partial<TimelineEvent>): TimelineEvent {
  return {
    id: 'tl-event',
    date: '2026-07-01',
    title: 'Example Bill 2026 introduced',
    description: 'Introduced in the House of Representatives.',
    type: 'milestone',
    jurisdiction: 'federal',
    sourceUrl: SOURCE_URL,
    verification: { status: 'verified', source: { url: SOURCE_URL } },
    ...overrides,
  };
}

function buildReview(
  overrides: Partial<SourceReview> = {},
): SourceReview {
  return {
    id: 'source-review-1',
    sourceUrl: SOURCE_URL,
    title: 'Draft AI policy',
    entryKind: 'policy',
    status: 'pending_review',
    discoveredAt: '2026-07-16T00:00:00.000Z',
    createdBy: 'collector',
    analysis: {
      isRelevant: true,
      relevanceScore: 0.9,
      suggestedType: 'policy',
      suggestedJurisdiction: 'federal',
      summary: 'A source-backed policy description.',
    },
    sourceEvidence: {
      url: SOURCE_URL,
      retrievedAt: '2026-07-16T00:00:00.000Z',
      contentHash: 'a'.repeat(64),
    },
    proposedRecord: buildDraft(),
    updatedAt: '2026-07-16T00:00:00.000Z',
    ...overrides,
  };
}

function buildLinkedDevelopment(
  overrides: Partial<Development> = {},
): Development {
  return {
    id: 'dev-policy-update',
    title: 'Detected AI policy',
    url: SOURCE_URL,
    sourceId: 'test-source',
    sourceName: 'Test source',
    jurisdiction: 'federal',
    detectedAt: '2026-07-16T00:00:00.000Z',
    summary: 'Detected source-backed policy development.',
    relevanceScore: 0.9,
    classification: 'heuristic',
    assessment: {
      method: 'heuristic',
      assessedAt: '2026-07-16T00:00:00.000Z',
      promptVersion: 'test',
    },
    verification: {
      status: 'needs_review',
      source: { url: SOURCE_URL },
    },
    status: 'detected',
    ...overrides,
  };
}

describe('source ingest approval workflow', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-16T12:00:00.000Z'));
    vi.clearAllMocks();
    getDevelopments.mockResolvedValue([]);
    getPolicies.mockResolvedValue([]);
    getSourceReviews.mockResolvedValue([]);
    getTimelineEvents.mockResolvedValue([]);
    sourceUrlExists.mockResolvedValue(false);
    documentKindFromBytes.mockReturnValue('pdf');
    retrieveSource.mockResolvedValue({
      body: '<main>Official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'a'.repeat(64),
      },
    });
    extractRetrievedDocument.mockResolvedValue({
      title: 'Official AI policy',
      text: 'Official source-backed policy text.',
      publishedAt: '2026-07-01',
      publishedAtPrecision: 'day',
    });
    analyseContentRelevance.mockResolvedValue({
      isRelevant: true,
      relevanceScore: 0.8,
      policyType: 'policy',
      jurisdiction: 'federal',
      summary: 'Relevant official AI policy.',
      tags: ['ai'],
      agencies: ['Example Department'],
      keyDates: [],
      relatedTopics: [],
    });
    createSourceReview.mockImplementation(async (review) => review);
    updatePolicy.mockImplementation(async (_id, policy) => policy);
    updateTimelineEvent.mockImplementation(async (_id, event) => event);
    updateDevelopment.mockResolvedValue({ id: 'existing-development' });
    upsertDevelopment.mockImplementation(async (development) => development);
    upsertManualSourceReview.mockImplementation(async (review) => ({
      manualReviews: [review],
    }));
    updateSourceReview.mockImplementation(
      async (_id: string, updates: Partial<SourceReview>) => ({
        ...buildReview(),
        ...updates,
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('excludes automated retrieval metadata from the editorial policy revision', () => {
    const draft = buildDraft({ effectiveDate: '2026-07-01' });
    const policy: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          retrievedAt: '2026-07-01T00:00:00.000Z',
          etag: '"old"',
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
        lastSourceAuditAt: '2026-07-01T00:00:00.000Z',
      },
    };
    const audited = {
      ...policy,
      verification: {
        ...policy.verification,
        source: {
          ...policy.verification.source,
          finalUrl: 'https://example.gov.au/canonical-policy',
          retrievedAt: '2026-07-16T00:00:00.000Z',
          etag: '"new"',
          lastModified: 'Thu, 16 Jul 2026 00:00:00 GMT',
        },
        lastSourceAuditAt: '2026-07-16T00:00:00.000Z',
      },
    };

    expect(policyRevisionHash(audited)).toBe(
      policyRevisionHash(policy),
    );
    expect(
      policyRevisionHash({
        ...audited,
        verification: {
          ...audited.verification,
          source: {
            ...audited.verification.source,
            contentHash: 'b'.repeat(64),
          },
        },
      }),
    ).not.toBe(policyRevisionHash(policy));
  });

  it('includes manual extraction provenance in the editorial policy revision', () => {
    const draft = buildDraft({ effectiveDate: '2026-07-01' });
    const policy: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          manualExtraction: {
            method: 'ocr',
            extractedAt: '2026-07-01T00:00:00.000Z',
            extractedBy: 'first-reviewer',
            notes: 'OCR checked against the source image.',
            textHash: 'b'.repeat(64),
            characterCount: 1200,
          },
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'first-reviewer',
        method: 'manual',
      },
    };
    const revised: Policy = {
      ...policy,
      verification: {
        ...policy.verification,
        source: {
          ...policy.verification.source,
          manualExtraction: {
            ...policy.verification.source.manualExtraction!,
            extractedBy: 'second-reviewer',
          },
        },
      },
    };

    expect(policyRevisionHash(revised)).not.toBe(policyRevisionHash(policy));
  });

  it('refuses approval when the official source supplied no date', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());
    extractRetrievedDocument.mockResolvedValueOnce({
      title: 'Official AI policy',
      text: 'Official source-backed policy text.',
    });

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
      }),
    ).rejects.toThrow('labelled primary policy date is required');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('rejects an editor-supplied primary date without source-backed evidence', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());
    extractRetrievedDocument.mockResolvedValueOnce({
      title: 'Official AI policy',
      text: 'Official source-backed policy text.',
    });

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }),
      }),
    ).rejects.toThrow('explicit reviewedDate evidence');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('approves a legislative record on a bill page a hand-typed timeline event cites, and no other record', async () => {
    getTimelineEvents.mockResolvedValue([
      buildTimelineEventFixture({ id: 'tl-bill-introduced', sourceUrl: SOURCE_URL }),
    ]);
    getSourceReviewById.mockResolvedValue(buildReview({ proposedRecord: legislativeDraft() }));

    await expect(
      approveStagedSource({ id: 'source-review-1', actor: 'Jane Reviewer', proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }) }),
    ).rejects.toThrow('is already used by tracked or staged content');
    await expect(
      approveStagedSource({ id: 'source-review-1', actor: 'Jane Reviewer', proposedRecord: legislativeDraft() }),
    ).resolves.toMatchObject({ status: 'approved' });
  });

  it('binds explicit reviewed date evidence to the current source fingerprint', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());
    extractRetrievedDocument.mockResolvedValueOnce({
      title: 'Official AI policy',
      text: 'Official source-backed policy text.',
    });

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'Jane Reviewer',
      proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }),
      reviewedDate: {
        date: '2026-07-01',
        precision: 'day',
        notes: 'Confirmed the publication date in the official instrument.',
      },
    });

    expect(approved).toMatchObject({
      sourceEvidence: {
        contentHash: 'a'.repeat(64),
        reviewedDate: {
          date: '2026-07-01',
          precision: 'day',
          reviewedBy: 'Jane Reviewer',
          notes: 'Confirmed the publication date in the official instrument.',
        },
      },
      proposedRecord: {
        dates: [
          {
            source: {
              contentHash: 'a'.repeat(64),
              reviewedDate: {
                date: '2026-07-01',
                reviewedBy: 'Jane Reviewer',
              },
            },
          },
        ],
      },
    });
  });

  it('does not stamp unsupported non-primary dates with primary evidence', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
      proposedRecord: buildDraft({
        dates: [
          {
            type: 'published',
            date: '2026-07-01',
            precision: 'day',
            primary: true,
          },
          {
            type: 'effective',
            date: '2026-07-15',
            precision: 'day',
          },
        ],
      }),
    });

    const policy = approved.proposedRecord as Policy;
    expect(policy.dates[0].source).toMatchObject({ contentHash: 'a'.repeat(64) });
    expect(policy.dates[1].source).toBeUndefined();
  });

  it('links a manually staged source to an existing radar development', async () => {
    const linkedDevelopment = {
      id: 'dev-existing-radar-lead',
      title: 'Existing radar lead',
      url: SOURCE_URL,
      sourceId: 'test-source',
      sourceName: 'Test source',
      jurisdiction: 'federal' as const,
      detectedAt: '2026-07-15T00:00:00.000Z',
      relevanceScore: 0.7,
      classification: 'heuristic' as const,
      assessment: {
        method: 'heuristic' as const,
        assessedAt: '2026-07-15T00:00:00.000Z',
        promptVersion: 'test',
      },
      verification: {
        status: 'needs_review' as const,
        source: { url: SOURCE_URL },
      },
      status: 'detected' as const,
    };
    getDevelopments.mockResolvedValue([linkedDevelopment]);

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'policy',
      actor: 'reviewer',
    });

    expect(createSourceReview).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceUrl: SOURCE_URL,
        linkedDevelopment,
      }),
    );
  });

  it('canonicalizes source identity before staging and duplicate checks', async () => {
    await stageSourceUrl({
      url: `${SOURCE_URL}/?utm_source=email#details`,
      entryKind: 'policy',
      actor: 'reviewer',
    });

    expect(sourceUrlExists).toHaveBeenCalledWith(SOURCE_URL, { legislativeRecord: false });
    expect(retrieveSource).toHaveBeenCalledWith(SOURCE_URL, {
      destinationPolicy: 'official',
      timeoutMs: 60_000,
    });
    expect(createSourceReview).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceUrl: SOURCE_URL,
        sourceEvidence: expect.objectContaining({ url: SOURCE_URL }),
      }),
    );
  });

  it('refreshes an unresolved new-source review in place after source drift', async () => {
    const linkedDevelopment = buildLinkedDevelopment();
    const existingReview = buildReview({
      status: 'approved',
      linkedDevelopment,
      reviewedAt: '2026-07-15T00:00:00.000Z',
      reviewedBy: 'first-reviewer',
      approvalNotes: 'Approved before the source changed.',
      sourceEvidence: {
        url: SOURCE_URL,
        retrievedAt: '2026-07-15T00:00:00.000Z',
        contentHash: 'a'.repeat(64),
      },
    });
    getSourceReviews.mockResolvedValue([existingReview]);
    sourceUrlExists.mockResolvedValue(true);
    retrieveSource.mockResolvedValueOnce({
      body: '<main>Updated official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'b'.repeat(64),
      },
    });

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'policy',
      actor: 'second-reviewer',
    });

    expect(sourceUrlExists).not.toHaveBeenCalled();
    expect(updateSourceReview).toHaveBeenCalledWith(
      existingReview.id,
      expect.objectContaining({
        status: 'pending_review',
        createdBy: existingReview.createdBy,
        linkedDevelopment,
        sourceEvidence: expect.objectContaining({
          contentHash: 'b'.repeat(64),
        }),
        reviewedAt: undefined,
        reviewedBy: undefined,
        approvalNotes: undefined,
      }),
    );
    expect(createSourceReview).not.toHaveBeenCalled();
  });

  it('corrects an unresolved new-source review kind without dismissing its radar lead', async () => {
    const linkedDevelopment = buildLinkedDevelopment();
    const existingReview = buildReview({
      entryKind: 'policy',
      linkedDevelopment,
    });
    getSourceReviews.mockResolvedValue([existingReview]);
    sourceUrlExists.mockResolvedValue(true);

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'timeline_event',
      actor: 'reviewer',
    });

    expect(sourceUrlExists).not.toHaveBeenCalled();
    expect(updateDevelopment).not.toHaveBeenCalled();
    expect(updateSourceReview).toHaveBeenCalledWith(
      existingReview.id,
      expect.objectContaining({
        entryKind: 'timeline_event',
        status: 'pending_review',
        linkedDevelopment,
        proposedRecord: expect.objectContaining({
          date: '2026-07-01',
          sourceUrl: SOURCE_URL,
        }),
      }),
    );
    expect(createSourceReview).not.toHaveBeenCalled();
  });

  it('rejects a redirect alias whose destination is already tracked', async () => {
    const aliasUrl = 'https://alias.example.gov.au/ai-policy';
    const existingDraft = buildDraft({
      id: 'existing-canonical-policy',
      sourceUrl: SOURCE_URL,
      effectiveDate: '2026-07-01',
    });
    const existingPolicy: Policy = {
      ...existingDraft,
      effectiveDate: '2026-07-01',
      dates: existingDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([existingPolicy]);
    retrieveSource.mockResolvedValueOnce({
      body: '<main>Official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: aliasUrl,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'a'.repeat(64),
      },
    });

    await expect(
      stageSourceUrl({
        url: aliasUrl,
        entryKind: 'policy',
        actor: 'reviewer',
      }),
    ).rejects.toThrow('redirected source URL already exists');
    expect(createSourceReview).not.toHaveBeenCalled();
  });

  it('stages a tracked policy source as an explicit re-verification review', async () => {
    const target: Policy = {
      ...buildDraft({
        id: 'existing-policy',
        effectiveDate: '2026-07-01',
      }),
      effectiveDate: '2026-07-01',
      dates: [
        {
          type: 'published',
          date: '2026-07-01',
          precision: 'day',
          primary: true,
        },
      ],
      lastReviewedAt: '2026-01-01T00:00:00.000Z',
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([target]);

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'policy',
      actor: 'reviewer',
    });

    expect(sourceUrlExists).not.toHaveBeenCalled();
    expect(createSourceReview).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceUrl: SOURCE_URL,
        title: target.title,
        targetPolicyId: target.id,
        targetPolicyBaseRevisionHash: policyRevisionHash(target),
        status: 'pending_review',
        notes:
          'Existing tracked record staged for explicit editorial re-verification.',
        proposedRecord: expect.objectContaining({
          id: target.id,
          sourceUrl: SOURCE_URL,
        }),
      }),
    );
    const staged = createSourceReview.mock.calls[0][0] as SourceReview;
    expect(staged.proposedRecord).not.toHaveProperty('verification');
    expect(staged.proposedRecord).not.toHaveProperty('lastReviewedAt');
  });

  it('stages a browser-fingerprinted tracked source without persisting local paths', async () => {
    const targetDraft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...targetDraft,
      effectiveDate: '2026-07-01',
      dates: targetDraft.dates ?? [],
      verification: {
        status: 'stale',
        source: { url: SOURCE_URL },
      },
    };
    getPolicies.mockResolvedValue([target]);
    const capturedDocumentUrl = 'https://example.gov.au/policy.pdf';
    const capturedDocumentPath = `/tmp/policai-capture-${Date.now()}.pdf`;
    await writeFile(capturedDocumentPath, '%PDF-1.4\n% test fixture\n');

    try {
      await stageSourceCapture({
        url: SOURCE_URL,
        entryKind: 'policy',
        targetRecordId: target.id,
        actor: 'local-mcp-admin',
        browserCapture: {
          pageTitle: 'Official AI policy',
          pageText: 'Official browser-captured policy text for review.',
          references: [capturedDocumentUrl],
          capturedAt: new Date().toISOString(),
          capturedBy: 'Jane Reviewer',
          notes: 'Captured in a controlled browser from the official source.',
          linkedDocuments: [{
            url: capturedDocumentUrl,
            filePath: capturedDocumentPath,
          }],
        },
      });
    } finally {
      await unlink(capturedDocumentPath).catch(() => undefined);
    }

    expect(retrieveSource).not.toHaveBeenCalled();
    expect(analyseContentRelevance).not.toHaveBeenCalled();
    const staged = createSourceReview.mock.calls[0][0] as SourceReview;
    expect(staged.sourceEvidence).toEqual(
      expect.objectContaining({
        contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        browserCapture: expect.objectContaining({
          capturedBy: 'Jane Reviewer',
          characterCount: 49,
          pageContentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
        linkedDocuments: [
          expect.objectContaining({
            url: capturedDocumentUrl,
            contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          }),
        ],
      }),
    );
    expect(JSON.stringify(staged)).not.toContain(capturedDocumentPath);
  });

  it('stages an HTML-only browser capture when the official page exposes no document', async () => {
    const targetDraft = buildDraft({
      id: 'html-only-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...targetDraft,
      effectiveDate: '2026-07-01',
      dates: targetDraft.dates ?? [],
      verification: {
        status: 'stale',
        source: { url: SOURCE_URL },
      },
    };
    getPolicies.mockResolvedValue([target]);

    await stageSourceCapture({
      url: SOURCE_URL,
      entryKind: 'policy',
      targetRecordId: target.id,
      actor: 'local-mcp-admin',
      browserCapture: {
        pageTitle: 'Official HTML-only AI policy',
        pageText: 'Official browser-captured HTML policy text for editorial review.',
        references: ['https://example.gov.au/related-guidance'],
        capturedAt: new Date().toISOString(),
        capturedBy: 'Jane Reviewer',
        notes: 'Captured from an official page that exposes no canonical document.',
        linkedDocuments: [],
      },
    });

    expect(retrieveSource).not.toHaveBeenCalled();
    const staged = createSourceReview.mock.calls[0][0] as SourceReview;
    expect(staged.sourceEvidence).toEqual(
      expect.objectContaining({
        contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        browserCapture: expect.objectContaining({
          capturedBy: 'Jane Reviewer',
          pageContentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      }),
    );
    expect(staged.sourceEvidence.linkedDocuments).toEqual([]);
  });

  it('stages a new official browser capture only with an explicit proposed record', async () => {
    const proposedRecord = buildDraft({
      id: 'browser-captured-new-policy',
      effectiveDate: '2026-07-01',
    });
    const browserCapture = {
      pageTitle: 'New official AI policy',
      pageText: 'Official browser-captured policy text for a new editorial proposal.',
      references: [SOURCE_URL],
      capturedAt: new Date().toISOString(),
      capturedBy: 'Jane Reviewer',
      notes: 'Captured from the official source after automated analysis was unavailable.',
      linkedDocuments: [],
    };

    await stageSourceCapture({
      url: SOURCE_URL,
      entryKind: 'policy',
      proposedRecord,
      actor: 'local-mcp-admin',
      browserCapture,
    });

    const staged = createSourceReview.mock.calls[0][0] as SourceReview;
    expect(staged.targetPolicyId).toBeUndefined();
    expect(staged.proposedRecord).toEqual(proposedRecord);
    expect(staged.sourceEvidence.browserCapture).toEqual(
      expect.objectContaining({ capturedBy: 'Jane Reviewer' }),
    );

    await expect(
      stageSourceCapture({
        url: 'https://example.gov.au/another-policy',
        entryKind: 'policy',
        actor: 'local-mcp-admin',
        browserCapture,
      }),
    ).rejects.toThrow('require an explicitly reviewed proposedRecord');
  });

  it('lets a new timeline event take its related policy\'s source page, and no other record\'s', async () => {
    const draft = buildDraft({ id: 'related-policy', effectiveDate: '2026-07-01' });
    const relatedPolicy: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: { url: SOURCE_URL, contentHash: 'a'.repeat(64) },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([relatedPolicy]);
    getSourceReviews.mockResolvedValue([
      buildReview({
        id: 'related-policy-review',
        status: 'published',
        proposedRecord: { ...draft, sourceUrl: SOURCE_URL },
      }),
    ]);
    const browserCapture = {
      pageTitle: 'Ministers announce an AI decision',
      pageText: 'Official browser-captured announcement text.',
      references: [SOURCE_URL],
      capturedAt: new Date().toISOString(),
      capturedBy: 'Jane Reviewer',
      notes: 'Captured from the announcement page.',
      linkedDocuments: [],
    };
    const event = {
      id: 'tl-related-policy-announced',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'Ministers announce an AI decision',
      description: 'Timeline context from the related policy page.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
    };

    await expect(
      stageSourceCapture({
        url: SOURCE_URL,
        entryKind: 'timeline_event',
        proposedRecord: event,
        actor: 'local-mcp-admin',
        browserCapture,
      }),
    ).rejects.toThrow('Source URL belongs to tracked policy records');
    await expect(
      stageSourceCapture({
        url: SOURCE_URL,
        entryKind: 'timeline_event',
        proposedRecord: { ...event, relatedPolicyId: 'another-policy' },
        actor: 'local-mcp-admin',
        browserCapture,
      }),
    ).rejects.toThrow('Source URL belongs to tracked policy records');

    const staged = await stageSourceCapture({
      url: SOURCE_URL,
      entryKind: 'timeline_event',
      proposedRecord: { ...event, relatedPolicyId: relatedPolicy.id },
      actor: 'local-mcp-admin',
      browserCapture,
    });

    expect(staged).toMatchObject({
      entryKind: 'timeline_event',
      proposedRecord: { id: event.id, relatedPolicyId: relatedPolicy.id, sourceUrl: SOURCE_URL },
    });
    expect(staged.targetPolicyId).toBeUndefined();
    expect(staged.targetTimelineEventId).toBeUndefined();

    getSourceReviewById.mockResolvedValue(staged);
    getSourceReviews.mockResolvedValue([
      buildReview({
        id: 'related-policy-review',
        status: 'published',
        proposedRecord: { ...draft, sourceUrl: SOURCE_URL },
      }),
      staged,
    ]);
    updateSourceReview.mockImplementationOnce(async (_id, updates) => ({ ...staged, ...updates }));
    await expect(
      approveStagedSource({ id: staged.id, actor: 'timeline-reviewer', reuseStagedCapture: true }),
    ).resolves.toMatchObject({
      status: 'approved',
      proposedRecord: { id: event.id, relatedPolicyId: relatedPolicy.id },
    });
  });

  it('lets a legislative record take a bill page only hand-typed timeline events cite', async () => {
    getTimelineEvents.mockResolvedValue([
      buildTimelineEventFixture({ id: 'tl-bill-introduced', sourceUrl: SOURCE_URL }),
    ]);
    const browserCapture = {
      pageTitle: 'Example Bill 2026',
      pageText: 'Official browser-captured bill page.',
      references: [SOURCE_URL],
      capturedAt: new Date().toISOString(),
      capturedBy: 'Jane Reviewer',
      notes: 'Captured from the bill page.',
      linkedDocuments: [],
    };

    await expect(
      stageSourceCapture({
        url: SOURCE_URL,
        entryKind: 'policy',
        proposedRecord: buildDraft({ id: 'plain-policy', effectiveDate: '2026-07-01' }),
        actor: 'local-mcp-admin',
        browserCapture,
      }),
    ).rejects.toThrow('Source URL belongs to tracked timeline records');

    await stageSourceCapture({
      url: SOURCE_URL,
      entryKind: 'policy',
      proposedRecord: legislativeDraft(),
      actor: 'local-mcp-admin',
      browserCapture,
    });
    expect(sourceUrlExists).toHaveBeenLastCalledWith(SOURCE_URL, { legislativeRecord: true });
    expect((createSourceReview.mock.calls[0][0] as SourceReview).proposedRecord.id).toBe('example-bill-2026');
  });

  it('stages an explicit browser-verified replacement for a dead target source', async () => {
    const replacementUrl = 'https://example.gov.au/replacement-policy';
    const targetDraft = buildDraft({
      id: 'policy-with-dead-source',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...targetDraft,
      effectiveDate: '2026-07-01',
      dates: targetDraft.dates ?? [],
      verification: {
        status: 'stale',
        source: { url: SOURCE_URL },
      },
    };
    getPolicies.mockResolvedValue([target]);
    const proposedRecord = {
      ...targetDraft,
      sourceUrl: replacementUrl,
    };

    await stageSourceCapture({
      url: replacementUrl,
      entryKind: 'policy',
      targetRecordId: target.id,
      proposedRecord,
      replaceTargetSource: true,
      actor: 'local-mcp-admin',
      browserCapture: {
        pageTitle: 'Replacement official AI policy',
        pageText: 'Official replacement policy text captured for editorial review.',
        references: [replacementUrl],
        capturedAt: new Date().toISOString(),
        capturedBy: 'Jane Reviewer',
        notes: 'Captured after confirming that the previous canonical URL is dead.',
        linkedDocuments: [],
      },
    });

    const staged = createSourceReview.mock.calls[0][0] as SourceReview;
    expect(staged).toEqual(
      expect.objectContaining({
        sourceUrl: replacementUrl,
        targetPolicyId: target.id,
        targetPolicyPreviousSourceUrl: SOURCE_URL,
        proposedRecord: expect.objectContaining({
          id: target.id,
          sourceUrl: replacementUrl,
        }),
      }),
    );
  });

  it('refreshes an unresolved target review when its official source is replaced', async () => {
    const replacementUrl = 'https://example.gov.au/replacement-policy';
    const targetDraft = buildDraft({
      id: 'policy-with-moved-source',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...targetDraft,
      effectiveDate: '2026-07-01',
      dates: targetDraft.dates ?? [],
      verification: {
        status: 'stale',
        source: { url: SOURCE_URL },
      },
    };
    const pending = buildReview({
      id: 'source-review-existing-target',
      targetPolicyId: target.id,
      proposedRecord: targetDraft,
    });
    const proposedRecord = {
      ...targetDraft,
      sourceUrl: replacementUrl,
    };
    getPolicies.mockResolvedValue([target]);
    getSourceReviews.mockResolvedValue([pending]);
    updateSourceReview.mockImplementation(async (id, updates) => ({
      ...pending,
      ...updates,
      id,
    }));

    await stageSourceCapture({
      url: replacementUrl,
      entryKind: 'policy',
      targetRecordId: target.id,
      proposedRecord,
      replaceTargetSource: true,
      actor: 'local-mcp-admin',
      browserCapture: {
        pageTitle: 'Replacement official AI policy',
        pageText: 'Official replacement policy text captured for editorial review.',
        references: [replacementUrl],
        capturedAt: new Date().toISOString(),
        capturedBy: 'Jane Reviewer',
        notes: 'Captured after confirming that the previous canonical URL moved.',
        linkedDocuments: [],
      },
    });

    expect(updateSourceReview).toHaveBeenCalledWith(
      pending.id,
      expect.objectContaining({
        sourceUrl: replacementUrl,
        targetPolicyPreviousSourceUrl: SOURCE_URL,
        proposedRecord: expect.objectContaining({
          id: target.id,
          sourceUrl: replacementUrl,
        }),
      }),
    );
    expect(createSourceReview).not.toHaveBeenCalled();
  });

  it('rejects tracked re-verification that redirects to another policy identity', async () => {
    const otherUrl = 'https://example.gov.au/other-policy';
    const targetDraft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const otherDraft = buildDraft({
      id: 'other-policy',
      sourceUrl: otherUrl,
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...targetDraft,
      effectiveDate: '2026-07-01',
      dates: targetDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const other: Policy = {
      ...otherDraft,
      effectiveDate: '2026-07-01',
      dates: otherDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: { url: otherUrl, contentHash: 'b'.repeat(64) },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([target, other]);
    retrieveSource.mockResolvedValueOnce({
      body: '<main>Other official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: otherUrl,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'b'.repeat(64),
      },
    });

    await expect(
      stageSourceUrl({
        url: SOURCE_URL,
        entryKind: 'policy',
        targetRecordId: target.id,
        actor: 'reviewer',
      }),
    ).rejects.toThrow('identity owned by another record or review');
    expect(createSourceReview).not.toHaveBeenCalled();
  });

  it('stages an unreadable tracked source for manual extraction at approval', async () => {
    const draft = buildDraft({
      id: 'image-only-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([target]);
    retrieveSource.mockResolvedValueOnce({
      body: '%PDF-1.4 image-only document',
      bytes: Uint8Array.from(Buffer.from('%PDF-1.4 image-only document')),
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'application/pdf',
        contentHash: 'b'.repeat(64),
      },
    });
    extractRetrievedDocument.mockRejectedValueOnce(
      new Error('PDF contains no extractable text; OCR is required'),
    );

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'policy',
      actor: 'reviewer',
    });

    expect(analyseContentRelevance).not.toHaveBeenCalled();
    expect(createSourceReview).toHaveBeenCalledWith(
      expect.objectContaining({
        targetPolicyId: target.id,
        notes: expect.stringContaining('approval requires reviewed OCR'),
        sourceEvidence: expect.objectContaining({
          contentHash: 'b'.repeat(64),
          contentType: 'application/pdf',
        }),
        analysis: expect.objectContaining({
          isRelevant: true,
          summary: target.description,
        }),
      }),
    );
  });

  it('uses entry kind to disambiguate policy and timeline records sharing a source', async () => {
    const draft = buildDraft({
      id: 'shared-source-policy',
      effectiveDate: '2026-07-01',
    });
    const policy: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const timelineEvent = {
      id: 'shared-source-timeline-event',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'Shared-source announcement',
      description: 'Timeline context from the same official source.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: policy.verification,
    };
    getPolicies.mockResolvedValue([policy]);
    getTimelineEvents.mockResolvedValue([timelineEvent]);

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'policy',
      actor: 'reviewer',
    });

    expect(createSourceReview).toHaveBeenCalledWith(
      expect.objectContaining({
        targetPolicyId: policy.id,
        proposedRecord: expect.objectContaining({ id: policy.id }),
      }),
    );
  });

  it('requires a target record id when timeline records share a source', async () => {
    const timelineEvents = ['first-event', 'second-event'].map((id) => ({
      id,
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: id,
      description: 'Source-backed timeline context.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    }));
    getTimelineEvents.mockResolvedValue(timelineEvents);

    await expect(
      stageSourceUrl({
        url: SOURCE_URL,
        entryKind: 'timeline_event',
        actor: 'reviewer',
      }),
    ).rejects.toThrow('targetRecordId is required');

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'timeline_event',
      targetRecordId: timelineEvents[1].id,
      actor: 'reviewer',
    });
    expect(createSourceReview).toHaveBeenCalledWith(
      expect.objectContaining({
        targetTimelineEventId: timelineEvents[1].id,
        proposedRecord: expect.objectContaining({ id: timelineEvents[1].id }),
      }),
    );
  });

  it('refreshes an unresolved re-verification review in place after source drift', async () => {
    const draft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([target]);
    getSourceReviews.mockResolvedValue([
      buildReview({
        id: 'existing-reverification',
        targetPolicyId: target.id,
        targetPolicyBaseRevisionHash: policyRevisionHash(target),
        targetPolicyRevisionHash: policyRevisionHash(target),
        status: 'approved',
        reviewedAt: '2026-07-15T00:00:00.000Z',
        reviewedBy: 'first-reviewer',
        approvalNotes: 'Previously reviewed before the source drifted.',
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-15T00:00:00.000Z',
          contentHash: 'b'.repeat(64),
        },
      }),
    ]);

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'policy',
      actor: 'reviewer',
    });

    expect(updateSourceReview).toHaveBeenCalledWith(
      'existing-reverification',
      expect.objectContaining({
        status: 'pending_review',
        targetPolicyId: target.id,
        targetPolicyBaseRevisionHash: policyRevisionHash(target),
        targetPolicyRevisionHash: undefined,
        reviewedAt: undefined,
        reviewedBy: undefined,
        sourceEvidence: expect.objectContaining({
          contentHash: 'a'.repeat(64),
        }),
      }),
    );
    expect(createSourceReview).not.toHaveBeenCalled();
  });

  it('preserves a collector transition sequence when refreshing the same source version', async () => {
    const draft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: { url: SOURCE_URL, contentHash: '0'.repeat(64) },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const linkedDevelopment = buildLinkedDevelopment();
    const existingReview = buildReview({
      id: 'collector-transition-review',
      targetPolicyId: target.id,
      sourceVersionSequence: 4,
      discoveredAt: '2026-07-15T00:00:00.000Z',
      sourceEvidence: {
        url: SOURCE_URL,
        retrievedAt: '2026-07-15T00:00:00.000Z',
        contentHash: 'a'.repeat(64),
      },
      linkedDevelopment,
    });
    getPolicies.mockResolvedValue([target]);
    getSourceReviews.mockResolvedValue([existingReview]);

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'policy',
      actor: 'reviewer',
    });

    expect(updateSourceReview).toHaveBeenCalledWith(
      existingReview.id,
      expect.objectContaining({
        sourceVersionSequence: 4,
        discoveredAt: existingReview.discoveredAt,
        linkedDevelopment,
      }),
    );
  });

  it('refreshes pending ordered collector evidence with a browser capture before approval', async () => {
    const draft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: { url: SOURCE_URL, contentHash: '0'.repeat(64) },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const existingReview = buildReview({
      id: 'collector-transition-review',
      targetPolicyId: target.id,
      targetPolicyBaseRevisionHash: policyRevisionHash(target),
      sourceVersionSequence: 4,
      sourceEvidence: {
        url: SOURCE_URL,
        retrievedAt: '2026-07-15T00:00:00.000Z',
        contentHash: 'a'.repeat(64),
      },
    });
    getPolicies.mockResolvedValue([target]);
    getSourceReviews.mockResolvedValue([existingReview]);

    await stageSourceCapture({
      url: SOURCE_URL,
      entryKind: 'policy',
      targetRecordId: target.id,
      actor: 'local-mcp-admin',
      browserCapture: {
        pageTitle: 'Official AI policy',
        pageText: 'Fresh official browser-captured policy text for editorial review.',
        references: [SOURCE_URL],
        capturedAt: new Date().toISOString(),
        capturedBy: 'Jane Reviewer',
        notes: 'Captured because the official source blocks the server-side retriever.',
        linkedDocuments: [],
      },
    });

    expect(updateSourceReview).toHaveBeenCalledWith(
      existingReview.id,
      expect.objectContaining({
        status: 'pending_review',
        sourceVersionSequence: 4,
        discoveredAt: existingReview.discoveredAt,
        sourceEvidence: expect.objectContaining({
          browserCapture: expect.objectContaining({
            capturedBy: 'Jane Reviewer',
          }),
        }),
      }),
    );
    expect(createSourceReview).not.toHaveBeenCalled();
  });

  it('refuses to rewrite an ordered collector review as a different source version', async () => {
    const draft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: { url: SOURCE_URL, contentHash: '0'.repeat(64) },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([target]);
    getSourceReviews.mockResolvedValue([
      buildReview({
        id: 'collector-transition-review',
        targetPolicyId: target.id,
        sourceVersionSequence: 4,
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-15T00:00:00.000Z',
          contentHash: 'b'.repeat(64),
        },
      }),
    ]);

    await expect(
      stageSourceUrl({
        url: SOURCE_URL,
        entryKind: 'policy',
        actor: 'reviewer',
      }),
    ).rejects.toThrow('run collection again');
    expect(updateSourceReview).not.toHaveBeenCalled();
    expect(createSourceReview).not.toHaveBeenCalled();
  });

  it('refreshes an ordered collector review staged under the legacy fingerprint when the page is unchanged (#249)', async () => {
    const draft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: { url: SOURCE_URL, contentHash: '0'.repeat(64) },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([target]);
    getSourceReviews.mockResolvedValue([
      buildReview({
        id: 'collector-transition-review',
        targetPolicyId: target.id,
        sourceVersionSequence: 4,
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-15T00:00:00.000Z',
          contentHash: 'a'.repeat(64),
        },
      }),
    ]);
    retrieveSource.mockResolvedValue({
      body: '<main>Official AI policy</main>',
      durationMs: 1,
      earlierContentHashes: ['a'.repeat(64)],
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'c'.repeat(64),
      },
    });

    await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'policy',
      actor: 'reviewer',
    });

    expect(updateSourceReview).toHaveBeenCalledWith(
      'collector-transition-review',
      expect.objectContaining({
        sourceVersionSequence: 4,
        sourceEvidence: expect.objectContaining({
          contentHash: 'c'.repeat(64),
        }),
      }),
    );
    expect(createSourceReview).not.toHaveBeenCalled();
  });

  it('re-verifies a tracked timeline event whose source is shared by tracked records', async () => {
    const relatedPolicyDraft = buildDraft({
      id: 'related-policy',
      effectiveDate: '2026-07-01',
    });
    const relatedPolicy: Policy = {
      ...relatedPolicyDraft,
      effectiveDate: '2026-07-01',
      dates: relatedPolicyDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const targetEvent = {
      id: 'existing-timeline-event',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'Existing AI policy announcement',
      description: 'Existing source-backed timeline description.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      relatedPolicyId: relatedPolicy.id,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const siblingEvent = {
      ...targetEvent,
      id: 'sibling-timeline-event',
      title: 'Related milestone from the same official source',
    };
    getPolicies.mockResolvedValue([relatedPolicy]);
    getTimelineEvents.mockResolvedValue([targetEvent, siblingEvent]);
    getSourceReviews.mockResolvedValue([
      buildReview({
        id: 'related-policy-review',
        targetPolicyId: relatedPolicy.id,
      }),
    ]);

    const staged = await stageSourceUrl({
      url: SOURCE_URL,
      entryKind: 'timeline_event',
      targetRecordId: targetEvent.id,
      actor: 'reviewer',
    });

    expect(sourceUrlExists).not.toHaveBeenCalled();
    expect(staged).toMatchObject({
      entryKind: 'timeline_event',
      proposedRecord: {
        id: targetEvent.id,
        sourceUrl: SOURCE_URL,
      },
      targetTimelineEventId: targetEvent.id,
      targetTimelineRevisionHash: timelineRevisionHash(targetEvent),
    });
    expect(staged.proposedRecord).not.toHaveProperty('verification');

    getSourceReviewById.mockResolvedValue(staged);
    updateSourceReview.mockImplementationOnce(async (_id, updates) => ({
      ...staged,
      ...updates,
    }));
    const approved = await approveStagedSource({
      id: staged.id,
      actor: 'timeline-reviewer',
    });
    getSourceReviewById.mockResolvedValue(approved);

    await publishStagedSource(staged.id);

    expect(approved).toMatchObject({
      status: 'approved',
      targetTimelineEventId: targetEvent.id,
      targetTimelineRevisionHash: timelineRevisionHash(targetEvent),
      proposedRecord: {
        id: targetEvent.id,
        verification: {
          status: 'verified',
          checkedBy: 'timeline-reviewer',
          method: 'manual',
        },
      },
    });
    expect(updateTimelineEvent).toHaveBeenCalledWith(
      targetEvent.id,
      expect.objectContaining({
        id: targetEvent.id,
        sourceUrl: SOURCE_URL,
      }),
    );
  });

  it('retires older timeline update reviews when the newest version is published', async () => {
    const targetEvent = {
      id: 'existing-timeline-event',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'Existing AI policy announcement',
      description: 'Existing source-backed timeline description.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: { url: SOURCE_URL, contentHash: 'b'.repeat(64) },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const newestReview = buildReview({
      id: 'source-review-timeline-newest',
      entryKind: 'timeline_event',
      targetTimelineEventId: targetEvent.id,
      targetTimelineRevisionHash: timelineRevisionHash(targetEvent),
      sourceVersionSequence: 3,
      status: 'approved',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'reviewer',
      sourceEvidence: {
        url: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentHash: 'a'.repeat(64),
      },
      proposedRecord: {
        ...targetEvent,
        verification: {
          ...targetEvent.verification,
          source: {
            url: SOURCE_URL,
            contentHash: 'a'.repeat(64),
            publishedAt: '2026-07-01',
            publishedAtPrecision: 'day' as const,
          },
        },
      },
    });
    const olderReview = buildReview({
      id: 'source-review-timeline-older',
      entryKind: 'timeline_event',
      targetTimelineEventId: targetEvent.id,
      targetTimelineRevisionHash: timelineRevisionHash(targetEvent),
      sourceVersionSequence: 2,
      linkedDevelopment: buildLinkedDevelopment({ id: 'dev-timeline-older' }),
      proposedRecord: targetEvent,
    });
    const olderPublishedReview = buildReview({
      id: 'source-review-timeline-already-published',
      entryKind: 'timeline_event',
      targetTimelineEventId: targetEvent.id,
      targetTimelineRevisionHash: timelineRevisionHash(targetEvent),
      sourceVersionSequence: 1,
      status: 'published',
      linkedDevelopment: buildLinkedDevelopment({
        id: 'dev-timeline-already-published',
        status: 'promoted',
      }),
      proposedRecord: targetEvent,
    });
    getSourceReviewById.mockResolvedValue(newestReview);
    getSourceReviews.mockResolvedValue([
      olderPublishedReview,
      olderReview,
      newestReview,
    ]);
    getTimelineEvents.mockResolvedValue([targetEvent]);

    await publishStagedSource(newestReview.id);

    expect(updateSourceReview).toHaveBeenCalledWith(
      olderReview.id,
      expect.objectContaining({
        status: 'rejected',
        rejectionReason: `Superseded by newer source update ${newestReview.id}`,
      }),
    );
    expect(updateDevelopment).toHaveBeenCalledWith(
      olderReview.linkedDevelopment?.id,
      expect.objectContaining({
        status: 'dismissed',
        dismissalReason: `Superseded by newer source update ${newestReview.id}`,
      }),
    );
    expect(updateDevelopment).toHaveBeenCalledWith(
      olderPublishedReview.linkedDevelopment?.id,
      expect.objectContaining({
        status: 'dismissed',
        dismissalReason: `Superseded by newer source update ${newestReview.id}`,
      }),
    );
    expect(updateSourceReview).not.toHaveBeenCalledWith(
      olderPublishedReview.id,
      expect.objectContaining({ status: 'rejected' }),
    );
  });

  it('dismisses older published timeline developments when publication is retried', async () => {
    const targetEvent = {
      id: 'existing-timeline-event',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'Existing AI policy announcement',
      description: 'Current source-backed timeline description.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const newestReview = buildReview({
      id: 'source-review-timeline-newest',
      entryKind: 'timeline_event',
      targetTimelineEventId: targetEvent.id,
      targetTimelineRevisionHash: timelineRevisionHash(targetEvent),
      sourceVersionSequence: 3,
      status: 'published',
      publishedAt: '2026-07-16T00:00:00.000Z',
      linkedDevelopment: buildLinkedDevelopment({
        id: 'dev-timeline-newest',
        status: 'promoted',
      }),
      proposedRecord: targetEvent,
    });
    const olderPublishedReview = buildReview({
      id: 'source-review-timeline-older-published',
      entryKind: 'timeline_event',
      targetTimelineEventId: targetEvent.id,
      targetTimelineRevisionHash: timelineRevisionHash(targetEvent),
      sourceVersionSequence: 2,
      status: 'published',
      linkedDevelopment: buildLinkedDevelopment({
        id: 'dev-timeline-older-published',
        status: 'promoted',
      }),
      proposedRecord: targetEvent,
    });
    getSourceReviewById.mockResolvedValue(newestReview);
    getSourceReviews.mockResolvedValue([olderPublishedReview, newestReview]);

    await publishStagedSource(newestReview.id);

    expect(updateDevelopment).toHaveBeenCalledWith(
      olderPublishedReview.linkedDevelopment?.id,
      expect.objectContaining({
        status: 'dismissed',
        dismissalReason: `Superseded by newer source update ${newestReview.id}`,
      }),
    );
    expect(updateSourceReview).not.toHaveBeenCalledWith(
      olderPublishedReview.id,
      expect.anything(),
    );
  });

  it('keeps a timeline re-verification review bound to its staged event', async () => {
    const replacementUrl = 'https://example.gov.au/replacement-timeline-source';
    const review = buildReview({
      entryKind: 'timeline_event',
      targetTimelineEventId: 'tracked-timeline-event',
      targetTimelineRevisionHash: 'a'.repeat(64),
      proposedRecord: {
        id: 'tracked-timeline-event',
        date: '2026-07-01',
        datePrecision: 'day',
        title: 'Tracked timeline event',
        description: 'Original source-backed event.',
        type: 'announcement',
        jurisdiction: 'federal',
        sourceUrl: SOURCE_URL,
      },
    });
    getSourceReviewById.mockResolvedValue(review);

    await expect(
      approveStagedSource({
        id: review.id,
        actor: 'reviewer',
        officialSourceUrl: replacementUrl,
        proposedRecord: {
          id: 'replacement-event',
          date: '2026-07-02',
          datePrecision: 'day',
          title: 'Replacement timeline event',
          description: 'A different event that must not detach the review.',
          type: 'announcement',
          jurisdiction: 'federal',
          sourceUrl: replacementUrl,
        },
      }),
    ).rejects.toThrow('cannot replace their canonical source URL');
    expect(retrieveSource).not.toHaveBeenCalled();
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('rejects a stale submitted draft when a target timeline event changed after staging', async () => {
    const stagedEvent = {
      id: 'tracked-timeline-event',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'Tracked timeline event',
      description: 'Original source-backed event.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const editedEvent = {
      ...stagedEvent,
      title: 'Editorially corrected timeline title',
    };
    getTimelineEvents.mockResolvedValue([editedEvent]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        entryKind: 'timeline_event',
        targetTimelineEventId: stagedEvent.id,
        targetTimelineRevisionHash: timelineRevisionHash(stagedEvent),
        proposedRecord: stagedEvent,
      }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: stagedEvent,
      }),
    ).rejects.toThrow('expectedTargetRevisionHash');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('stamps verification metadata during explicit approval', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
      approvalNotes: 'Checked against the official instrument.',
      proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }),
    });

    expect(approved.status).toBe('approved');
    expect(approved.reviewedBy).toBe('reviewer');
    expect(approved.proposedRecord).toMatchObject({
      effectiveDate: '2026-07-01',
      verification: {
        status: 'verified',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    });
    expect(retrieveSource).toHaveBeenCalledWith(SOURCE_URL, {
      timeoutMs: 60_000,
    });
  });

  it('refuses approval until the editor assigns themes', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: buildDraft({ effectiveDate: '2026-07-01', themes: [] }),
      }),
    ).rejects.toThrow('draft-policy: themes must list 1 to 5 themes, not 0');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('names the valid theme ids and the offending value when approval refuses a theme', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());

    const error = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
      proposedRecord: buildDraft({
        effectiveDate: '2026-07-01',
        themes: ['courts'] as unknown as Policy['themes'],
      }),
    }).then(
      () => null,
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain(
      `draft-policy: unknown theme "courts"; valid theme ids are ${THEMES.map(({ key }) => key).join(', ')}`,
    );
    expect(message).not.toContain('[object Object]');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('refuses approval when a new-policy draft id belongs to another policy', async () => {
    const existingDraft = buildDraft({
      id: 'draft-policy',
      sourceUrl: 'https://example.gov.au/existing-policy',
      effectiveDate: '2026-06-01',
    });
    const existingPolicy: Policy = {
      ...existingDraft,
      effectiveDate: '2026-06-01',
      dates: existingDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: 'https://example.gov.au/existing-policy',
          contentHash: 'c'.repeat(64),
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getSourceReviewById.mockResolvedValue(buildReview());
    getPolicies.mockResolvedValue([existingPolicy]);

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }),
      }),
    ).rejects.toThrow('already used by an existing register record');

    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('refuses approval when a timeline draft id belongs to another event', async () => {
    const proposedEvent = {
      id: 'timeline-collision',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'New AI policy event',
      description: 'A new source-backed timeline event.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
    };
    const existingEvent = {
      ...proposedEvent,
      title: 'Existing unrelated event',
      sourceUrl: 'https://example.gov.au/existing-event',
      verification: {
        status: 'verified' as const,
        source: {
          url: 'https://example.gov.au/existing-event',
          contentHash: 'c'.repeat(64),
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        entryKind: 'timeline_event',
        proposedRecord: proposedEvent,
      }),
    );
    getTimelineEvents.mockResolvedValue([existingEvent]);

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: proposedEvent,
      }),
    ).rejects.toThrow('already used by an existing record');

    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('re-approves and updates the matching partial policy publication', async () => {
    const oldDraft = buildDraft({
      id: 'partial-policy',
      effectiveDate: '2026-07-01',
    });
    const partialPolicy: Policy = {
      ...oldDraft,
      effectiveDate: '2026-07-01',
      dates: oldDraft.dates ?? [],
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const review = buildReview({
      status: 'approved',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'reviewer',
      proposedRecord: partialPolicy,
    });
    getSourceReviewById.mockResolvedValue(review);
    getPolicies.mockResolvedValue([partialPolicy]);

    await approveStagedSource({
      id: review.id,
      actor: 'second-reviewer',
      proposedRecord: buildDraft({
        id: partialPolicy.id,
        effectiveDate: '2026-07-01',
        description: 'Re-approved source-backed description.',
      }),
    });

    expect(updateSourceReview).toHaveBeenCalledWith(
      review.id,
      expect.objectContaining({
        status: 'approved',
        targetPolicyId: partialPolicy.id,
        targetPolicyRevisionHash: policyRevisionHash(partialPolicy),
      }),
    );
  });

  it('re-approves and updates the matching partial timeline publication', async () => {
    const partialEvent = {
      id: 'partial-timeline-event',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'AI policy event',
      description: 'Original approved description.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const review = buildReview({
      entryKind: 'timeline_event',
      status: 'approved',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'reviewer',
      proposedRecord: partialEvent,
    });
    const revisedDraft = {
      ...partialEvent,
      description: 'Re-approved source-backed description.',
      verification: undefined,
    };
    getSourceReviewById.mockResolvedValue(review);
    getTimelineEvents.mockResolvedValue([partialEvent]);
    updateSourceReview.mockImplementationOnce(async (_id, updates) => ({
      ...review,
      ...updates,
    }));

    const reapproved = await approveStagedSource({
      id: review.id,
      actor: 'second-reviewer',
      proposedRecord: revisedDraft,
    });
    getSourceReviewById.mockResolvedValue(reapproved);

    await publishStagedSource(review.id);

    expect(reapproved.targetTimelineRevisionHash).toEqual(
      expect.stringMatching(/^[a-f0-9]{64}$/),
    );
    expect(updateTimelineEvent).toHaveBeenCalledWith(
      partialEvent.id,
      expect.objectContaining({
        id: partialEvent.id,
        description: revisedDraft.description,
      }),
    );
  });

  it('renews the promoted developments on its page when a timeline event is published', async () => {
    const previousVerification = {
      status: 'verified' as const,
      source: {
        url: SOURCE_URL,
        contentHash: 'c'.repeat(64),
        publishedAt: '2026-07-01',
        publishedAtPrecision: 'day' as const,
      },
      checkedAt: '2026-04-20T00:00:00.000Z',
      checkedBy: 'reviewer',
      method: 'manual' as const,
    };
    const existingEvent = {
      id: 'renewed-timeline-event',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'AI policy event',
      description: 'Source-backed timeline description.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: previousVerification,
    };
    const publishedEvent = {
      ...existingEvent,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'Daniel Alkurdi',
        method: 'manual' as const,
      },
    };
    const development = (
      id: string,
      overrides: Partial<Development> = {},
    ): Development => ({
      ...buildLinkedDevelopment({
        id,
        classification: 'curated',
        status: 'promoted',
        relatedTimelineEventId: existingEvent.id,
        verification: previousVerification,
      }),
      ...overrides,
    });
    getDevelopments.mockResolvedValue([
      development('dev-same-evidence'),
      development('dev-other-evidence', {
        verification: {
          ...previousVerification,
          source: { ...previousVerification.source, contentHash: 'd'.repeat(64) },
        },
      }),
      development('dev-other-page', {
        url: 'https://example.gov.au/catalogue',
        verification: {
          ...previousVerification,
          source: { ...previousVerification.source, url: 'https://example.gov.au/catalogue' },
        },
      }),
      development('dev-detected', { status: 'detected' }),
      development('dev-dismissed', { status: 'dismissed' }),
      development('dev-unrelated', { relatedTimelineEventId: 'another-event' }),
    ]);
    const review = buildReview({
      entryKind: 'timeline_event',
      status: 'approved',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'Daniel Alkurdi',
      targetTimelineEventId: existingEvent.id,
      targetTimelineRevisionHash: timelineRevisionHash(existingEvent),
      proposedRecord: publishedEvent,
    });
    getSourceReviewById.mockResolvedValue(review);
    getTimelineEvents.mockResolvedValue([existingEvent]);

    await publishStagedSource(review.id);

    expect(updateTimelineEvent).toHaveBeenCalledWith(
      existingEvent.id,
      expect.objectContaining({ verification: publishedEvent.verification }),
    );
    expect(updateDevelopment.mock.calls).toEqual([
      ['dev-same-evidence', { url: SOURCE_URL, verification: publishedEvent.verification }],
      ['dev-other-evidence', { url: SOURCE_URL, verification: publishedEvent.verification }],
    ]);
  });

  it('moves a promoted development to the new page when the published review moves its record', async () => {
    const catalogueUrl = 'https://example.gov.au/catalogue';
    const previousVerification = {
      status: 'verified' as const,
      source: {
        url: catalogueUrl,
        contentHash: 'c'.repeat(64),
        publishedAt: '2026-07-01',
        publishedAtPrecision: 'day' as const,
      },
      checkedAt: '2026-04-20T00:00:00.000Z',
      checkedBy: 'reviewer',
      method: 'manual' as const,
    };
    const existingEvent = {
      id: 'moved-timeline-event',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'AI policy event',
      description: 'Source-backed timeline description.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: catalogueUrl,
      verification: previousVerification,
    };
    const publishedEvent = {
      ...existingEvent,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'Daniel Alkurdi',
        method: 'manual' as const,
      },
    };
    getDevelopments.mockResolvedValue([
      {
        ...buildLinkedDevelopment({
          id: 'dev-on-old-page',
          classification: 'curated',
          status: 'promoted',
          relatedTimelineEventId: existingEvent.id,
          verification: previousVerification,
        }),
        url: catalogueUrl,
      },
    ]);
    const review = buildReview({
      entryKind: 'timeline_event',
      status: 'approved',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'Daniel Alkurdi',
      targetTimelineEventId: existingEvent.id,
      targetTimelineEventPreviousSourceUrl: catalogueUrl,
      targetTimelineRevisionHash: timelineRevisionHash(existingEvent),
      proposedRecord: publishedEvent,
    });
    getSourceReviewById.mockResolvedValue(review);
    getTimelineEvents.mockResolvedValue([existingEvent]);

    await publishStagedSource(review.id);

    expect(updateDevelopment.mock.calls).toEqual([
      ['dev-on-old-page', { url: SOURCE_URL, verification: publishedEvent.verification }],
    ]);
  });

  it('does not promote a timeline development before publication is terminal', async () => {
    const event = {
      id: 'timeline-publication-boundary',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'AI policy event',
      description: 'Editorially verified timeline development.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const linkedDevelopment = {
      id: 'dev-timeline-publication-boundary',
      title: event.title,
      url: SOURCE_URL,
      sourceId: 'test-source',
      sourceName: 'Test source',
      jurisdiction: 'federal' as const,
      detectedAt: '2026-07-16T00:00:00.000Z',
      summary: event.description,
      relevanceScore: 1,
      classification: 'heuristic' as const,
      assessment: {
        method: 'heuristic' as const,
        assessedAt: '2026-07-16T00:00:00.000Z',
        promptVersion: 'test',
      },
      verification: {
        status: 'needs_review' as const,
        source: { url: SOURCE_URL },
      },
      status: 'detected' as const,
    };
    const review = buildReview({
      id: 'source-review-dev-timeline-publication-boundary',
      entryKind: 'timeline_event',
      status: 'approved',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'reviewer',
      proposedRecord: event,
      linkedDevelopment,
    });
    getSourceReviewById.mockResolvedValue(review);
    updateSourceReview.mockRejectedValueOnce(
      new Error('terminal review write failed'),
    );

    await expect(publishStagedSource(review.id)).rejects.toThrow(
      'terminal review write failed',
    );

    expect(createTimelineEvent).toHaveBeenCalledWith(event, {
      excludeSourceReviewId: review.id,
    });
    expect(updateDevelopment).not.toHaveBeenCalled();
    expect(upsertDevelopment).not.toHaveBeenCalled();
    expect(markCollectionReviewed).not.toHaveBeenCalled();
  });

  it('refuses approval when the official source changed after staging', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());
    retrieveSource.mockResolvedValueOnce({
      body: '<main>Changed official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'b'.repeat(64),
      },
    });

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }),
      }),
    ).rejects.toThrow('changed after staging');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('approves from the collector-retained snapshot when live re-fetch returns HTTP 403', async () => {
    const stagedHash = 'a'.repeat(64);
    const review = buildReview({
      sourceEvidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-15T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: stagedHash,
        title: 'Draft AI policy',
        publishedAt: '2026-07-01',
        publishedAtPrecision: 'day',
      },
      proposedRecord: buildDraft({
        effectiveDate: '2026-07-01',
        content: 'Verified key policy details retained at collection time.',
      }),
    });
    getSourceReviewById.mockResolvedValue(review);
    retrieveSource.mockRejectedValueOnce(
      new SourceFetchError(`HTTP 403 at ${SOURCE_URL}`, {
        status: 403,
        url: SOURCE_URL,
      }),
    );

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
      approvalNotes: 'Signal approve after host refusal.',
      proposedRecord: review.proposedRecord as PolicyDraft,
    });

    expect(extractRetrievedDocument).not.toHaveBeenCalled();
    expect(approved.status).toBe('approved');
    expect(approved.sourceEvidence.contentHash).toBe(stagedHash);
    expect(approved.approvalNotes).toContain('Signal approve after host refusal.');
    expect(approved.approvalNotes).toContain(RETAINED_SNAPSHOT_APPROVAL_NOTE);
  });

  it('approves from the retained snapshot when live re-fetch returns HTTP 429', async () => {
    const review = buildReview({
      sourceEvidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-15T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'a'.repeat(64),
        title: 'Draft AI policy',
        publishedAt: '2026-07-01',
        publishedAtPrecision: 'day',
      },
      proposedRecord: buildDraft({
        effectiveDate: '2026-07-01',
        content: 'Verified key policy details retained at collection time.',
      }),
    });
    getSourceReviewById.mockResolvedValue(review);
    retrieveSource.mockRejectedValueOnce(
      new SourceFetchError(`HTTP 429 at ${SOURCE_URL}`, {
        status: 429,
        retryable: true,
        url: SOURCE_URL,
      }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: review.proposedRecord as PolicyDraft,
      }),
    ).resolves.toMatchObject({
      status: 'approved',
      sourceEvidence: { contentHash: 'a'.repeat(64) },
    });
  });

  it('does not fall back to the retained snapshot for HTTP 404', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());
    retrieveSource.mockRejectedValueOnce(
      new SourceFetchError(`HTTP 404 at ${SOURCE_URL}`, {
        status: 404,
        url: SOURCE_URL,
      }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }),
      }),
    ).rejects.toThrow(/HTTP 404/);
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('publishes when live re-fetch returns HTTP 403 by reusing the retained snapshot', async () => {
    const stagedHash = 'a'.repeat(64);
    const approvedReview = buildReview({
      status: 'approved',
      reviewedAt: '2026-07-16T11:00:00.000Z',
      reviewedBy: 'reviewer',
      approvalNotes: 'Approved earlier.',
      sourceEvidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-15T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: stagedHash,
        title: 'Draft AI policy',
        publishedAt: '2026-07-01',
        publishedAtPrecision: 'day',
      },
      proposedRecord: buildDraft({
        effectiveDate: '2026-07-01',
        content: 'Verified key policy details retained at collection time.',
        verification: {
          status: 'verified',
          source: {
            url: SOURCE_URL,
            finalUrl: SOURCE_URL,
            retrievedAt: '2026-07-15T00:00:00.000Z',
            contentType: 'text/html',
            contentHash: stagedHash,
            title: 'Draft AI policy',
            publishedAt: '2026-07-01',
            publishedAtPrecision: 'day',
          },
          checkedAt: '2026-07-16T11:00:00.000Z',
          checkedBy: 'reviewer',
          method: 'manual',
        },
      }),
    });
    getSourceReviewById.mockResolvedValue(approvedReview);
    retrieveSource.mockRejectedValueOnce(
      new SourceFetchError(`HTTP 403 at ${SOURCE_URL}`, {
        status: 403,
        url: SOURCE_URL,
      }),
    );
    createPolicy.mockImplementation(async (policy) => policy);

    await expect(publishStagedSource('source-review-1')).resolves.toMatchObject({
      status: 'published',
    });
    expect(createPolicy).toHaveBeenCalled();
  });

  it('refuses approval when the page gained dcterms.created after staging under its current fingerprint (#262)', async () => {
    const { retrieveSource: retrieveLive } =
      await vi.importActual<typeof import('@/lib/pipeline/fetch')>(
        '@/lib/pipeline/fetch',
      );
    const retrievePage = (head: string) =>
      retrieveLive(SOURCE_URL, {
        fetchImpl: (async () =>
          new Response(
            `<html><head>${head}</head><body><main>Official AI policy</main></body></html>`,
            { headers: { 'content-type': 'text/html' } },
          )) as unknown as typeof fetch,
        hashLinkedDocuments: false,
      });
    const staged = await retrievePage('');
    getSourceReviewById.mockResolvedValue(
      buildReview({
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-16T00:00:00.000Z',
          contentHash: staged.evidence.contentHash as string,
        },
      }),
    );
    retrieveSource.mockResolvedValueOnce(
      await retrievePage('<meta name="dcterms.created" content="2026-06-01">'),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }),
      }),
    ).rejects.toThrow('changed after staging');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('approves a review staged before dcterms.created and the date platform were fingerprinted', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());
    retrieveSource.mockResolvedValueOnce({
      body: '<main>Official AI policy</main>',
      durationMs: 1,
      earlierContentHashes: ['a'.repeat(64)],
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'c'.repeat(64),
      },
    });

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
      proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }),
    });

    expect(approved.status).toBe('approved');
    expect(approved.sourceEvidence.contentHash).toBe('c'.repeat(64));
  });

  describe('re-approval of a review approved under the legacy fingerprint (#249)', () => {
    const reviewedDate = {
      date: '2026-07-01',
      precision: 'day' as const,
      reviewedAt: '2026-07-16T06:00:00.000Z',
      reviewedBy: 'reviewer',
      notes: 'Checked the printed date on page one.',
    };
    const legacyEvidence = {
      url: SOURCE_URL,
      finalUrl: SOURCE_URL,
      retrievedAt: '2026-07-15T00:00:00.000Z',
      contentHash: 'a'.repeat(64),
      reviewedDate,
    };
    const unchangedPageUnderTheCurrentKeys = {
      body: '<main>Official AI policy</main>',
      durationMs: 1,
      earlierContentHashes: ['a'.repeat(64)],
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'c'.repeat(64),
      },
    };

    beforeEach(() => {
      retrieveSource.mockResolvedValue(unchangedPageUnderTheCurrentKeys);
      extractRetrievedDocument.mockResolvedValue({
        title: 'Official AI policy',
        text: 'Official source-backed policy text.',
        publishedAt: '2026-05-05',
        publishedAtPrecision: 'day',
      });
    });

    it('keeps the manual reviewed date of a policy review (#249)', async () => {
      getSourceReviewById.mockResolvedValue(
        buildReview({
          status: 'approved',
          reviewedAt: '2026-07-16T06:00:00.000Z',
          reviewedBy: 'reviewer',
          sourceEvidence: legacyEvidence,
        }),
      );

      const approved = await approveStagedSource({
        id: 'source-review-1',
        actor: 'second-reviewer',
        proposedRecord: buildDraft({ effectiveDate: '2026-07-01' }),
      });

      expect(approved.sourceEvidence).toMatchObject({
        contentHash: 'c'.repeat(64),
        reviewedDate,
      });
    });

    it('keeps the manual reviewed date of a timeline review (#249)', async () => {
      getSourceReviewById.mockResolvedValue(
        buildReview({
          entryKind: 'timeline_event',
          status: 'approved',
          reviewedAt: '2026-07-16T06:00:00.000Z',
          reviewedBy: 'reviewer',
          sourceEvidence: legacyEvidence,
          proposedRecord: {
            id: 'timeline-ai-policy',
            date: '2026-07-01',
            datePrecision: 'day',
            title: 'AI policy announced',
            description: 'An official AI policy announcement.',
            type: 'announcement',
            jurisdiction: 'federal',
            sourceUrl: SOURCE_URL,
          },
        }),
      );

      const approved = await approveStagedSource({
        id: 'source-review-1',
        actor: 'second-reviewer',
      });

      expect(approved.sourceEvidence).toMatchObject({
        contentHash: 'c'.repeat(64),
        reviewedDate,
      });
    });
  });

  it('refuses approval when staged evidence has no fingerprint', async () => {
    getSourceReviewById.mockResolvedValue(
      buildReview({
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-16T00:00:00.000Z',
        },
      }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
      }),
    ).rejects.toThrow('must be re-staged');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('approves an unreadable changed document only with reviewed OCR evidence', async () => {
    const targetDraft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...targetDraft,
      effectiveDate: '2026-07-01',
      dates: targetDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const changedHash = 'b'.repeat(64);
    getPolicies.mockResolvedValue([target]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        targetPolicyId: target.id,
        targetPolicyBaseRevisionHash: policyRevisionHash(target),
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-16T00:00:00.000Z',
          contentHash: changedHash,
        },
        proposedRecord: target,
      }),
    );
    retrieveSource.mockResolvedValueOnce({
      body: '%PDF-1.4 image-only document',
      bytes: Uint8Array.from(Buffer.from('%PDF-1.4 image-only document')),
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:01:00.000Z',
        contentType: 'application/pdf',
        contentHash: changedHash,
      },
    });
    extractRetrievedDocument.mockRejectedValueOnce(
      new Error('PDF contains no extractable text; OCR is required'),
    );
    const ocrText =
      'OCR transcription of the changed official AI policy instrument.';

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
      proposedRecord: {
        ...target,
        description: 'Reviewed description of the changed instrument.',
      },
      approvalNotes: 'Compared the OCR output with every page of the PDF.',
      manualExtraction: {
        method: 'ocr',
        title: 'Changed official AI policy',
        text: ocrText,
        publishedAt: '2026-07-01',
        publishedAtPrecision: 'day',
        notes: 'OCR output manually checked against the image-only PDF.',
      },
    });

    expect(approved).toMatchObject({
      status: 'approved',
      sourceEvidence: {
        contentHash: changedHash,
        manualExtraction: {
          method: 'ocr',
          extractedBy: 'reviewer',
          notes: expect.stringContaining('OCR output manually checked'),
          textHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          characterCount: ocrText.length,
        },
      },
      proposedRecord: {
        id: target.id,
        verification: {
          source: {
            contentHash: changedHash,
            manualExtraction: expect.objectContaining({ method: 'ocr' }),
          },
        },
      },
    });
  });

  it('re-fetches an official source before approving a stage-only lead', async () => {
    const linkedDevelopment = {
      id: 'dev-stage-only-policy',
      title: 'Discovery-source policy lead',
      url: DISCOVERY_URL,
      sourceId: 'manual-stage',
      sourceName: 'Manual stage',
      jurisdiction: 'federal' as const,
      detectedAt: '2026-07-15T00:00:00.000Z',
      relevanceScore: 0.7,
      classification: 'heuristic' as const,
      assessment: {
        method: 'heuristic' as const,
        assessedAt: '2026-07-15T00:00:00.000Z',
        promptVersion: 'test',
      },
      verification: {
        status: 'needs_review' as const,
        source: { url: DISCOVERY_URL },
      },
      status: 'detected' as const,
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        sourceUrl: DISCOVERY_URL,
        sourceEvidence: {
          url: DISCOVERY_URL,
          retrievedAt: '2026-07-15T00:00:00.000Z',
          contentHash: 'a'.repeat(64),
        },
        proposedRecord: buildDraft({
          sourceUrl: DISCOVERY_URL,
          dates: [
            {
              type: 'published',
              date: '2026-07-01',
              precision: 'day',
              primary: true,
              source: {
                url: DISCOVERY_URL,
                retrievedAt: '2026-07-15T00:00:00.000Z',
              },
            },
          ],
        }),
        linkedDevelopment,
      }),
    );
    extractRetrievedDocument.mockResolvedValueOnce({
      title: 'Official AI policy',
      text: 'Official source-backed policy text.',
      publishedAt: '2026-07-01',
      publishedAtPrecision: 'month',
    });

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
      officialSourceUrl: SOURCE_URL,
      proposedRecord: buildDraft({
        title: 'Official AI policy',
        description: 'Official source-backed policy description.',
        sourceUrl: SOURCE_URL,
        content: 'Official source-backed policy text.',
        aiSummary: 'Editorial summary of the official policy.',
        dates: [
          {
            type: 'published',
            date: '2026-07-01',
            precision: 'month',
            primary: true,
          },
        ],
      }),
      approvalNotes: 'Matched the lead to the official publication.',
    });

    expect(retrieveSource).toHaveBeenCalledWith(SOURCE_URL, {
      timeoutMs: 60_000,
    });
    expect(extractRetrievedDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        evidence: expect.objectContaining({ url: SOURCE_URL }),
      }),
      SOURCE_URL,
      'example.gov.au',
    );
    expect(approved).toMatchObject({
      sourceUrl: SOURCE_URL,
      sourceEvidence: {
        url: SOURCE_URL,
        publishedAt: '2026-07-01',
        publishedAtPrecision: 'month',
      },
      linkedDevelopment: {
        id: linkedDevelopment.id,
        title: 'Official AI policy',
        url: SOURCE_URL,
        verification: {
          status: 'needs_review',
          source: { url: SOURCE_URL },
        },
      },
      proposedRecord: {
        sourceUrl: SOURCE_URL,
        dates: [
          {
            source: { url: SOURCE_URL },
          },
        ],
        verification: {
          source: { url: SOURCE_URL },
        },
      },
    });
  });

  it('rebases a timeline radar snapshot when approval replaces its source', async () => {
    const linkedDevelopment = {
      id: 'dev-stage-only-timeline',
      title: 'Discovery-source timeline lead',
      url: DISCOVERY_URL,
      sourceId: 'manual-stage',
      sourceName: 'Manual stage',
      jurisdiction: 'federal' as const,
      detectedAt: '2026-07-15T00:00:00.000Z',
      relevanceScore: 0.7,
      classification: 'heuristic' as const,
      assessment: {
        method: 'heuristic' as const,
        assessedAt: '2026-07-15T00:00:00.000Z',
        promptVersion: 'test',
      },
      verification: {
        status: 'needs_review' as const,
        source: { url: DISCOVERY_URL },
      },
      status: 'detected' as const,
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        sourceUrl: DISCOVERY_URL,
        entryKind: 'timeline_event',
        sourceEvidence: {
          url: DISCOVERY_URL,
          retrievedAt: '2026-07-15T00:00:00.000Z',
          contentHash: 'a'.repeat(64),
        },
        proposedRecord: {
          id: 'timeline-discovery-lead',
          date: '2026-07-01',
          datePrecision: 'month',
          title: 'Discovery-source timeline lead',
          description: 'A discovery-source description.',
          type: 'announcement',
          jurisdiction: 'federal',
          sourceUrl: DISCOVERY_URL,
        },
        linkedDevelopment,
      }),
    );
    extractRetrievedDocument.mockResolvedValueOnce({
      title: 'Official AI policy',
      text: 'Official source-backed policy text.',
      publishedAt: '2026-07-01',
      publishedAtPrecision: 'month',
    });

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
      officialSourceUrl: SOURCE_URL,
      proposedRecord: {
        id: 'timeline-official-policy',
        date: '2026-07-01',
        datePrecision: 'month',
        title: 'Official AI policy announced',
        description: 'Official source-backed announcement.',
        type: 'announcement',
        jurisdiction: 'federal',
        sourceUrl: SOURCE_URL,
      },
    });

    expect(approved.linkedDevelopment).toMatchObject({
      id: linkedDevelopment.id,
      title: 'Official AI policy announced',
      url: SOURCE_URL,
      summary: 'Official source-backed announcement.',
      verification: {
        status: 'needs_review',
        source: { url: SOURCE_URL },
      },
    });
  });

  it('rejects an official policy URL already owned by another record before approval', async () => {
    const existingDraft = buildDraft({
      id: 'existing-policy',
      sourceUrl: SOURCE_URL,
      effectiveDate: '2026-07-01',
    });
    const existingPolicy: Policy = {
      ...existingDraft,
      effectiveDate: '2026-07-01',
      dates: existingDraft.dates ?? [],
      verification: {
        status: 'verified',
        checkedAt: '2026-07-15T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
        },
      },
    };
    getPolicies.mockResolvedValue([existingPolicy]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        sourceUrl: DISCOVERY_URL,
        sourceEvidence: {
          url: DISCOVERY_URL,
          retrievedAt: '2026-07-15T00:00:00.000Z',
          contentHash: 'b'.repeat(64),
        },
        proposedRecord: buildDraft({ sourceUrl: DISCOVERY_URL }),
      }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        officialSourceUrl: SOURCE_URL,
        proposedRecord: buildDraft({
          id: 'new-policy',
          sourceUrl: SOURCE_URL,
          effectiveDate: '2026-07-01',
        }),
      }),
    ).rejects.toThrow('already used by tracked or staged content');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('rejects an approved source alias that redirects to a tracked policy', async () => {
    const aliasUrl = 'https://alias.example.gov.au/ai-policy';
    const existingDraft = buildDraft({
      id: 'existing-redirect-destination',
      sourceUrl: SOURCE_URL,
      effectiveDate: '2026-07-01',
    });
    const existingPolicy: Policy = {
      ...existingDraft,
      effectiveDate: '2026-07-01',
      dates: existingDraft.dates ?? [],
      verification: {
        status: 'verified',
        checkedAt: '2026-07-15T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
        },
      },
    };
    getPolicies.mockResolvedValue([existingPolicy]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        sourceUrl: aliasUrl,
        sourceEvidence: {
          url: aliasUrl,
          finalUrl: SOURCE_URL,
          retrievedAt: '2026-07-15T00:00:00.000Z',
          contentHash: 'a'.repeat(64),
        },
        proposedRecord: buildDraft({
          id: 'duplicate-via-alias',
          sourceUrl: aliasUrl,
          effectiveDate: '2026-07-01',
        }),
      }),
    );
    retrieveSource.mockResolvedValueOnce({
      body: '<main>Official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: aliasUrl,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'a'.repeat(64),
      },
    });

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
      }),
    ).rejects.toThrow('already used by tracked or staged content');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('rejects approval when tracked re-verification adopts another policy redirect', async () => {
    const otherUrl = 'https://example.gov.au/other-policy';
    const targetDraft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const otherDraft = buildDraft({
      id: 'other-policy',
      sourceUrl: otherUrl,
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...targetDraft,
      effectiveDate: '2026-07-01',
      dates: targetDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const other: Policy = {
      ...otherDraft,
      effectiveDate: '2026-07-01',
      dates: otherDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: { url: otherUrl, contentHash: 'b'.repeat(64) },
        checkedAt: '2026-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([target, other]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        targetPolicyId: target.id,
        targetPolicyBaseRevisionHash: policyRevisionHash(target),
        sourceEvidence: {
          url: SOURCE_URL,
          finalUrl: otherUrl,
          retrievedAt: '2026-07-15T00:00:00.000Z',
          contentHash: 'b'.repeat(64),
        },
        proposedRecord: buildDraft({
          id: target.id,
          effectiveDate: '2026-07-01',
        }),
      }),
    );
    retrieveSource.mockResolvedValueOnce({
      body: '<main>Other official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: otherUrl,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentType: 'text/html',
        contentHash: 'b'.repeat(64),
      },
    });

    await expect(
      approveStagedSource({ id: 'source-review-1', actor: 'reviewer' }),
    ).rejects.toThrow('identity owned by another tracked or staged record');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('rejects an official timeline URL already owned by another event before approval', async () => {
    getTimelineEvents.mockResolvedValue([
      {
        id: 'existing-timeline-event',
        date: '2026-07-01',
        datePrecision: 'day',
        title: 'Existing event',
        description: 'Existing source-backed timeline event.',
        type: 'announcement',
        jurisdiction: 'federal',
        sourceUrl: SOURCE_URL,
        verification: {
          status: 'verified',
          checkedAt: '2026-07-15T00:00:00.000Z',
          checkedBy: 'reviewer',
          method: 'manual',
          source: {
            url: SOURCE_URL,
            contentHash: 'a'.repeat(64),
          },
        },
      },
    ]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        sourceUrl: DISCOVERY_URL,
        entryKind: 'timeline_event',
        sourceEvidence: {
          url: DISCOVERY_URL,
          retrievedAt: '2026-07-15T00:00:00.000Z',
          contentHash: 'b'.repeat(64),
        },
        proposedRecord: {
          id: 'timeline-discovery-lead',
          date: '2026-07-01',
          datePrecision: 'day',
          title: 'Discovery lead',
          description: 'Discovery-source description.',
          type: 'announcement',
          jurisdiction: 'federal',
          sourceUrl: DISCOVERY_URL,
        },
      }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        officialSourceUrl: SOURCE_URL,
        proposedRecord: {
          id: 'new-timeline-event',
          date: '2026-07-01',
          datePrecision: 'day',
          title: 'New event',
          description: 'Official source-backed timeline event.',
          type: 'announcement',
          jurisdiction: 'federal',
          sourceUrl: SOURCE_URL,
        },
      }),
    ).rejects.toThrow('already used by tracked or staged content');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('requires an explicit replacement draft for a stage-only approval', async () => {
    getSourceReviewById.mockResolvedValue(
      buildReview({
        sourceUrl: DISCOVERY_URL,
        sourceEvidence: {
          url: DISCOVERY_URL,
          retrievedAt: '2026-07-15T00:00:00.000Z',
        },
        proposedRecord: buildDraft({ sourceUrl: DISCOVERY_URL }),
      }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        officialSourceUrl: SOURCE_URL,
      }),
    ).rejects.toThrow('explicitly reviewed replacement proposedRecord');
    expect(retrieveSource).not.toHaveBeenCalled();
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('derives timeline date precision from matching source evidence', async () => {
    getSourceReviewById.mockResolvedValue(
      buildReview({
        entryKind: 'timeline_event',
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-16T00:00:00.000Z',
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'month',
        },
        proposedRecord: {
          id: 'timeline-ai-policy',
          date: '2026-07-01',
          title: 'AI policy announced',
          description: 'An official AI policy announcement.',
          type: 'announcement',
          jurisdiction: 'federal',
          sourceUrl: SOURCE_URL,
        },
      }),
    );
    extractRetrievedDocument.mockResolvedValueOnce({
      title: 'Official AI policy',
      text: 'Official source-backed policy text.',
      publishedAt: '2026-07-01',
      publishedAtPrecision: 'month',
    });

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
    });

    expect(approved.proposedRecord).toMatchObject({
      date: '2026-07-01',
      datePrecision: 'month',
    });
  });

  it('rejects timeline approval when source date precision is unknown', async () => {
    getSourceReviewById.mockResolvedValue(
      buildReview({
        entryKind: 'timeline_event',
        proposedRecord: {
          id: 'timeline-ai-policy',
          date: '2026-07-01',
          title: 'AI policy announced',
          description: 'An official AI policy announcement.',
          type: 'announcement',
          jurisdiction: 'federal',
          sourceUrl: SOURCE_URL,
        },
      }),
    );
    extractRetrievedDocument.mockResolvedValueOnce({
      title: 'Official AI policy',
      text: 'Official source-backed policy text.',
      publishedAt: '2026-07-01',
    });

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
      }),
    ).rejects.toThrow('date precision is required');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('approves a changed-document review as an update to its target policy', async () => {
    const target: Policy = {
      ...buildDraft({
        id: 'existing-policy',
        effectiveDate: '2026-07-01',
      }),
      effectiveDate: '2026-07-01',
      dates: [
        {
          type: 'published',
          date: '2026-07-01',
          precision: 'day',
          primary: true,
          source: {
            url: SOURCE_URL,
            contentHash: 'b'.repeat(64),
            publishedAt: '2026-07-01',
            publishedAtPrecision: 'day',
          },
        },
      ],
      verification: {
        status: 'verified' as const,
        source: { url: SOURCE_URL },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getPolicies.mockResolvedValue([target]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        targetPolicyId: target.id,
        targetPolicyBaseRevisionHash: policyRevisionHash(target),
        proposedRecord: buildDraft({
          id: target.id,
          effectiveDate: '2026-07-01',
        }),
      }),
    );

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
    });

    expect(approved).toMatchObject({
      status: 'approved',
      targetPolicyRevisionHash: policyRevisionHash(target),
      proposedRecord: {
        id: target.id,
        sourceUrl: SOURCE_URL,
      },
    });
  });

  it('rejects a stale submitted draft when a target policy changed after staging', async () => {
    const stagedTarget: Policy = {
      ...buildDraft({
        id: 'existing-policy',
        effectiveDate: '2026-07-01',
      }),
      effectiveDate: '2026-07-01',
      dates: [{
        type: 'published',
        date: '2026-07-01',
        precision: 'day',
        primary: true,
      }],
      verification: {
        status: 'verified',
        source: { url: SOURCE_URL },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const editedTarget: Policy = {
      ...stagedTarget,
      title: 'Editorially corrected policy title',
      updatedAt: '2026-07-15T00:00:00.000Z',
    };
    getPolicies.mockResolvedValue([editedTarget]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        targetPolicyId: stagedTarget.id,
        targetPolicyBaseRevisionHash: policyRevisionHash(stagedTarget),
        proposedRecord: stagedTarget,
      }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: stagedTarget,
      }),
    ).rejects.toThrow('expectedTargetRevisionHash');

    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('records the current target revision after an explicit update rebase', async () => {
    const stagedTarget = {
      ...buildDraft({
        id: 'existing-policy',
        effectiveDate: '2026-07-01',
      }),
      effectiveDate: '2026-07-01',
      dates: [
        {
          type: 'published' as const,
          date: '2026-07-01',
          precision: 'day' as const,
          primary: true,
        },
      ],
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    } satisfies Policy;
    const editedTarget: Policy = {
      ...stagedTarget,
      title: 'Editorially corrected policy title',
      updatedAt: '2026-07-16T00:00:00.000Z',
    };
    getPolicies.mockResolvedValue([editedTarget]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        targetPolicyId: stagedTarget.id,
        targetPolicyBaseRevisionHash: policyRevisionHash(stagedTarget),
        proposedRecord: stagedTarget,
      }),
    );

    const approved = await approveStagedSource({
      id: 'source-review-1',
      actor: 'reviewer',
      expectedTargetRevisionHash: policyRevisionHash(editedTarget),
      proposedRecord: buildDraft({
        id: editedTarget.id,
        title: editedTarget.title,
        effectiveDate: '2026-07-01',
      }),
    });

    expect(approved).toMatchObject({
      status: 'approved',
      targetPolicyBaseRevisionHash: policyRevisionHash(editedTarget),
      targetPolicyRevisionHash: policyRevisionHash(editedTarget),
    });
  });

  it('refuses approval when discovery or retrieval timestamps are in the future', async () => {
    getSourceReviewById.mockResolvedValue(
      buildReview({
        discoveredAt: '2999-07-16T00:00:00.000Z',
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2999-07-16T00:00:00.000Z',
          contentHash: 'a'.repeat(64),
        },
      }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
      }),
    ).rejects.toThrow('before it was discovered');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('rejects malformed editor JSON before approving a canonical record', async () => {
    const malformed = buildDraft({
      effectiveDate: '2026-07-01',
      tags: [null] as unknown as string[],
    });
    getSourceReviewById.mockResolvedValue(
      buildReview({ proposedRecord: malformed }),
    );

    await expect(
      approveStagedSource({
        id: 'source-review-1',
        actor: 'reviewer',
        proposedRecord: malformed,
      }),
    ).rejects.toThrow('tags must contain non-empty strings');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('refuses to publish a pending review', async () => {
    getSourceReviewById.mockResolvedValue(buildReview());

    await expect(publishStagedSource('source-review-1')).rejects.toThrow(
      'explicitly approved',
    );
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it('requires re-approval when editorial verification expired before publication', async () => {
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2025-01-01T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2025-01-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2025-01-01T00:00:00.000Z',
        reviewedBy: 'reviewer',
        proposedRecord: approvedPolicy,
      }),
    );
    getPolicies.mockResolvedValue([approvedPolicy]);

    await expect(
      publishStagedSource('source-review-1'),
    ).rejects.toThrow('verification has expired');
    expect(createPolicy).not.toHaveBeenCalled();
    expect(updatePolicy).not.toHaveBeenCalled();
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('requires re-approval when the page gained dcterms.created after approval under its current fingerprint (#262)', async () => {
    const { retrieveSource: retrieveLive } =
      await vi.importActual<typeof import('@/lib/pipeline/fetch')>(
        '@/lib/pipeline/fetch',
      );
    const retrievePage = (head: string) =>
      retrieveLive(SOURCE_URL, {
        fetchImpl: (async () =>
          new Response(
            `<html><head>${head}</head><body><main>Official AI policy</main></body></html>`,
            { headers: { 'content-type': 'text/html' } },
          )) as unknown as typeof fetch,
        hashLinkedDocuments: false,
      });
    const approved = await retrievePage('');
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: approved.evidence.contentHash as string,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-16T00:00:00.000Z',
          contentHash: approved.evidence.contentHash as string,
        },
        proposedRecord: approvedPolicy,
      }),
    );
    retrieveSource.mockResolvedValueOnce(
      await retrievePage('<meta name="dcterms.created" content="2026-06-01">'),
    );

    await expect(
      publishStagedSource('source-review-1'),
    ).rejects.toThrow('changed after approval');
    expect(createPolicy).not.toHaveBeenCalled();
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('requires re-approval when the official source changes after approval', async () => {
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        proposedRecord: approvedPolicy,
      }),
    );
    retrieveSource.mockResolvedValueOnce({
      body: '<main>Changed official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:01:00.000Z',
        contentType: 'text/html',
        contentHash: 'b'.repeat(64),
      },
    });

    await expect(
      publishStagedSource('source-review-1'),
    ).rejects.toThrow('changed after approval');
    expect(createPolicy).not.toHaveBeenCalled();
    expect(updatePolicy).not.toHaveBeenCalled();
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('requires re-approval when the redirect destination changes after approval', async () => {
    const approvedDestination = 'https://example.gov.au/current-policy';
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          finalUrl: approvedDestination,
          contentHash: 'a'.repeat(64),
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        sourceEvidence: approvedPolicy.verification.source,
        proposedRecord: approvedPolicy,
      }),
    );
    retrieveSource.mockResolvedValueOnce({
      body: '<main>Same normalized AI policy content</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: 'https://example.gov.au/replacement-policy',
        retrievedAt: '2026-07-16T00:01:00.000Z',
        contentType: 'text/html',
        contentHash: 'a'.repeat(64),
      },
    });

    await expect(
      publishStagedSource('source-review-1'),
    ).rejects.toThrow('redirect destination changed after approval');
    expect(createPolicy).not.toHaveBeenCalled();
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('blocks publication when an update redirect identity belongs to another policy', async () => {
    const otherUrl = 'https://example.gov.au/other-policy';
    const targetDraft = buildDraft({
      id: 'existing-policy',
      effectiveDate: '2026-07-01',
    });
    const target: Policy = {
      ...targetDraft,
      effectiveDate: '2026-07-01',
      dates: targetDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const otherDraft = buildDraft({
      id: 'other-policy',
      sourceUrl: otherUrl,
      effectiveDate: '2026-07-01',
    });
    const other: Policy = {
      ...otherDraft,
      effectiveDate: '2026-07-01',
      dates: otherDraft.dates ?? [],
      verification: {
        status: 'verified',
        source: { url: otherUrl, contentHash: 'b'.repeat(64) },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    const approvedPolicy: Policy = {
      ...target,
      updatedAt: '2026-07-16T00:00:00.000Z',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified',
        source: {
          url: SOURCE_URL,
          finalUrl: otherUrl,
          contentHash: 'b'.repeat(64),
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    };
    getPolicies.mockResolvedValue([target, other]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        targetPolicyId: target.id,
        targetPolicyBaseRevisionHash: policyRevisionHash(target),
        targetPolicyRevisionHash: policyRevisionHash(target),
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        sourceEvidence: approvedPolicy.verification.source,
        proposedRecord: approvedPolicy,
      }),
    );

    await expect(publishStagedSource('source-review-1')).rejects.toThrow(
      'identity is now owned by another tracked or staged record',
    );
    expect(retrieveSource).not.toHaveBeenCalled();
    expect(updatePolicy).not.toHaveBeenCalled();
  });

  describe('a register stage update from a follow watch', () => {
    const frl = (name: string) => readFileSync(join(__dirname, 'legislation/__fixtures__/frl', `${name}.json`), 'utf8');
    const titleRecord = frl('F2026L01223');
    const registered = parseFrlTitle(titleRecord).events.slice(0, 1);
    const target = {
      ...buildDraft({
        id: 'asic-rules',
        type: 'regulation',
        effectiveDate: '2026-07-01',
        legislative: {
          kind: 'instrument',
          ref: { register: 'frl', titleId: 'F2026L01223' },
          issuerBodyId: 'asic',
          enablingAct: 'Corporations Act 2001, s 798G(1)',
          events: registered,
        } as PolicyDraft['legislative'],
      }),
      effectiveDate: '2026-07-01',
      dates: [
        ...buildDraft({ effectiveDate: '2026-07-01' }).dates!,
        { type: 'commenced' as const, date: '2028-03-17', precision: 'day' as const },
      ],
      lastReviewedAt: '2026-10-20T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-10-20T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    } as Policy;
    /** The register API: the title record, the principal it amends, and the principal's versions. */
    const register = (title: string, contentHash = 'c'.repeat(64)) =>
      retrieveSource.mockImplementation(async (url: string) => ({
        body: url.includes('/Search(') ? frl('search-affects-F2026L01223-amending') : url.includes('/Versions?') ? frl('F2017L01474.versions') : title,
        durationMs: 1,
        evidence: { url, retrievedAt: new Date().toISOString(), contentType: 'application/json', contentHash },
      }));
    let staged: SourceReview;
    const approve = () => approveStagedSource({ id: staged.id, actor: 'reviewer' });
    const approvedReview = () => ({ ...staged, ...updateSourceReview.mock.calls[0][1] }) as SourceReview;

    beforeEach(async () => {
      vi.setSystemTime(new Date('2026-10-22T05:00:00.000Z'));
      getPolicies.mockResolvedValue([target]);
      register(titleRecord);
      const followed = await followLegislation({
        targets: followTargets([target]),
        existingReviews: [],
        retrieve: (url) => retrieveSource(url),
        now: new Date(),
      });
      staged = followed.reviews[0];
      getSourceReviewById.mockImplementation(async () => staged);
      retrieveSource.mockClear();
    });

    it('approves on the register record it was staged from, keeping the record page verification', async () => {
      expect(staged.legislativeUpdate?.added.map(({ event }) => event.kind)).toEqual(['tabled', 'tabled']);

      const approved = await approve();

      expect(retrieveSource.mock.calls.map(([url]) => url)).not.toContain(SOURCE_URL);
      expect(approved).toMatchObject({
        status: 'approved',
        proposedRecord: { id: target.id, sourceUrl: SOURCE_URL, verification: target.verification },
      });
      expect((approved.proposedRecord as Policy).legislative?.events.map(({ event }) => event.kind)).toEqual(['registered', 'tabled', 'tabled']);
    });

    it('approves when the register response changed only in fields the stages do not come from', async () => {
      register(JSON.stringify({ ...JSON.parse(titleRecord), publishComments: 'Compilation note added' }), 'd'.repeat(64));

      await expect(approve()).resolves.toMatchObject({ status: 'approved' });
    });

    it('refuses approval when the register no longer shows the staged stages', async () => {
      const moved = JSON.parse(titleRecord);
      moved.parliamentaryScrutinySummary = { lastDateForDisallowanceInHoR: '2026-12-03T00:00:00', lastDateForDisallowanceInSenate: null };
      register(JSON.stringify(moved), 'd'.repeat(64));

      await expect(approve()).rejects.toThrow('register no longer shows this stage update');
      expect(updateSourceReview).not.toHaveBeenCalled();
    });

    it('refuses approval when the register refuses the live read, instead of trusting the staged fingerprint', async () => {
      retrieveSource.mockRejectedValue(new SourceFetchError('HTTP 403 at https://api.prod.legislation.gov.au/v1', { status: 403 }));

      await expect(approve()).rejects.toThrow('HTTP 403');
      expect(updateSourceReview).not.toHaveBeenCalled();
    });

    it('publishes the approved stages onto the record', async () => {
      await approve();
      getSourceReviewById.mockResolvedValue(approvedReview());

      await publishStagedSource(staged.id);

      expect(updatePolicy).toHaveBeenCalledWith(
        target.id,
        expect.objectContaining({ verification: target.verification, legislative: expect.objectContaining({ events: expect.arrayContaining(registered) }) }),
      );
      expect(retrieveSource.mock.calls.map(([url]) => url)).not.toContain(SOURCE_URL);
    });

    it('publishes the approved stages when the record page verification is past its review interval', async () => {
      vi.setSystemTime(new Date('2027-03-01T00:00:00.000Z'));
      await approve();
      getSourceReviewById.mockResolvedValue(approvedReview());

      await publishStagedSource(staged.id);

      expect(updatePolicy).toHaveBeenCalledWith(target.id, expect.objectContaining({ verification: target.verification }));
    });
  });

  it('publishes a validated approved record and updates editorial freshness', async () => {
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        proposedRecord: approvedPolicy,
      }),
    );

    await publishStagedSource('source-review-1');

    expect(createPolicy).toHaveBeenCalledWith(approvedPolicy);
    expect(retireTimelineEventsCiting).not.toHaveBeenCalled();
    expect(markCollectionReviewed).toHaveBeenCalledWith(
      '2026-07-16T00:00:00.000Z',
    );
    expect(updateSourceReview.mock.invocationCallOrder[0]).toBeLessThan(
      markCollectionReviewed.mock.invocationCallOrder[0],
    );
  });

  it('retires the hand-typed timeline events on a bill page when its legislative record publishes', async () => {
    const approvedBill = {
      ...legislativeDraft(),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        title: approvedBill.title,
        proposedRecord: approvedBill,
      }),
    );

    await publishStagedSource('source-review-1');

    expect(sourceUrlExists).toHaveBeenCalledWith(SOURCE_URL, {
      excludeSourceReviewId: 'source-review-1',
      legislativeRecord: true,
    });
    expect(createPolicy).toHaveBeenCalledWith(approvedBill);
    expect(retireTimelineEventsCiting).toHaveBeenCalledWith(SOURCE_URL);
    expect(createPolicy.mock.invocationCallOrder[0]).toBeLessThan(
      retireTimelineEventsCiting.mock.invocationCallOrder[0],
    );
  });

  it.each([
    ['emptied', [], 'themes must list 1 to 5 themes, not 0'],
    ['unknown', ['courts'], 'unknown theme "courts"'],
    ['missing', undefined, 'themes must be an array of theme ids'],
    [
      'nested',
      [['generative-ai']],
      'theme entries must be theme id strings, not object ["generative-ai"]',
    ],
    [
      'six',
      [
        'generative-ai',
        'courts-tribunals',
        'ai-governance',
        'privacy-data',
        'standards',
        'employment',
      ],
      'themes must list 1 to 5 themes, not 6',
    ],
  ])('refuses to publish an approved snapshot with %s themes', async (_case, themes, message) => {
    const approvedPolicy: Partial<Policy> = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
      themes: themes as Policy['themes'],
    };
    if (themes === undefined) delete approvedPolicy.themes;
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        proposedRecord: approvedPolicy as Policy,
      }),
    );

    const error = await publishStagedSource('source-review-1').then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(Error);
    const text = (error as Error).message;
    expect(text).toContain(`Policy is not publishable: draft-policy: ${message}`);
    const validIds = `; valid theme ids are ${THEMES.map(({ key }) => key).join(', ')}`;
    expect(text.slice(-validIds.length)).toBe(validIds);
    expect(text).not.toContain('[object Object]');
    expect(createPolicy).not.toHaveBeenCalled();
    expect(updatePolicy).not.toHaveBeenCalled();
  });

  it('publishes a superseded record whose successor is already in the register', async () => {
    getPolicies.mockResolvedValue([
      buildPolicy({
        id: 'successor-policy',
        sourceUrl: 'https://example.gov.au/successor',
      }),
    ]);
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      status: 'superseded' as const,
      supersededBy: 'successor-policy',
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        proposedRecord: approvedPolicy,
      }),
    );

    await publishStagedSource('source-review-1');

    expect(createPolicy).toHaveBeenCalledWith(approvedPolicy);
  });

  it('serializes concurrent publications across the complete transaction', async () => {
    const firstUrl = 'https://one.example.gov.au/policy';
    const secondUrl = 'https://two.example.gov.au/policy';
    const makePolicy = (
      id: string,
      sourceUrl: string,
      contentHash: string,
    ): Policy => {
      const draft = buildDraft({
        id,
        sourceUrl,
        effectiveDate: '2026-07-01',
      });
      return {
        ...draft,
        effectiveDate: '2026-07-01',
        dates: draft.dates ?? [],
        lastReviewedAt: '2026-07-16T00:00:00.000Z',
        verification: {
          status: 'verified',
          source: { url: sourceUrl, contentHash },
          checkedAt: '2026-07-16T00:00:00.000Z',
          checkedBy: 'reviewer',
          method: 'manual',
        },
      };
    };
    const firstPolicy = makePolicy('first-policy', firstUrl, 'a'.repeat(64));
    const secondPolicy = makePolicy(
      'second-policy',
      secondUrl,
      'b'.repeat(64),
    );
    const reviews = new Map([
      [
        'first-review',
        buildReview({
          id: 'first-review',
          sourceUrl: firstUrl,
          status: 'approved',
          reviewedAt: '2026-07-16T00:00:00.000Z',
          reviewedBy: 'reviewer',
          sourceEvidence: {
            url: firstUrl,
            retrievedAt: '2026-07-16T00:00:00.000Z',
            contentHash: 'a'.repeat(64),
          },
          proposedRecord: firstPolicy,
        }),
      ],
      [
        'second-review',
        buildReview({
          id: 'second-review',
          sourceUrl: secondUrl,
          status: 'approved',
          reviewedAt: '2026-07-16T00:00:00.000Z',
          reviewedBy: 'reviewer',
          sourceEvidence: {
            url: secondUrl,
            retrievedAt: '2026-07-16T00:00:00.000Z',
            contentHash: 'b'.repeat(64),
          },
          proposedRecord: secondPolicy,
        }),
      ],
    ]);
    const canonicalPolicies: Policy[] = [];
    getSourceReviewById.mockImplementation(async (id: string) =>
      reviews.get(id),
    );
    getPolicies.mockImplementation(async () => [...canonicalPolicies]);
    createPolicy.mockImplementation(async (policy: Policy) => {
      canonicalPolicies.push(policy);
      return policy;
    });
    let activeRetrievals = 0;
    let maximumActiveRetrievals = 0;
    retrieveSource.mockImplementation(async (url: string) => {
      activeRetrievals++;
      maximumActiveRetrievals = Math.max(
        maximumActiveRetrievals,
        activeRetrievals,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      activeRetrievals--;
      const contentHash = url === firstUrl ? 'a'.repeat(64) : 'b'.repeat(64);
      return {
        body: '<main>Official AI policy</main>',
        durationMs: 20,
        evidence: {
          url,
          finalUrl: url,
          retrievedAt: '2026-07-16T00:01:00.000Z',
          contentType: 'text/html',
          contentHash,
        },
      };
    });

    await Promise.all([
      publishStagedSource('first-review'),
      publishStagedSource('second-review'),
    ]);

    expect(maximumActiveRetrievals).toBe(1);
    expect(canonicalPolicies.map((policy) => policy.id).sort()).toEqual([
      'first-policy',
      'second-policy',
    ]);
  });

  it('promotes the matching development when a collector review is published', async () => {
    const approvedPolicy = {
      ...buildDraft({
        title: 'Editorially corrected AI policy',
        description: 'Editorially verified description.',
        jurisdiction: 'nsw',
        effectiveDate: '2026-07-01',
      }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        id: 'source-review-dev-policy-update',
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        proposedRecord: approvedPolicy,
      }),
    );

    await publishStagedSource('source-review-dev-policy-update');

    expect(updateDevelopment).toHaveBeenCalledWith(
      'dev-policy-update',
      expect.objectContaining({
        status: 'promoted',
        relatedPolicyId: approvedPolicy.id,
        verification: approvedPolicy.verification,
        title: approvedPolicy.title,
        url: approvedPolicy.sourceUrl,
        summary: approvedPolicy.description,
        jurisdiction: approvedPolicy.jurisdiction,
        publishedAt: '2026-07-01',
        publishedAtPrecision: 'day',
        relevanceScore: 1,
        classification: 'curated',
        assessment: {
          method: 'editorial',
          assessedAt: '2026-07-16T00:00:00.000Z',
          promptVersion: 'editorial-review-v1',
        },
      }),
    );
  });

  it('preserves later development edits when retrying an already-published review', async () => {
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const publishedReview = buildReview({
      id: 'source-review-dev-policy-update',
      status: 'published',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'reviewer',
      publishedAt: '2026-07-16T00:01:00.000Z',
      proposedRecord: approvedPolicy,
    });
    getSourceReviewById.mockResolvedValue(publishedReview);
    getDevelopments.mockResolvedValue([
      {
        id: 'dev-policy-update',
        title: 'Later editorial correction',
        status: 'dismissed',
        dismissalReason: 'Later editorial decision',
      },
    ]);

    await expect(
      publishStagedSource(publishedReview.id),
    ).resolves.toEqual(publishedReview);

    expect(createPolicy).not.toHaveBeenCalled();
    expect(updateDevelopment).not.toHaveBeenCalled();
    expect(upsertDevelopment).not.toHaveBeenCalled();
    expect(markCollectionReviewed).toHaveBeenCalledWith(
      publishedReview.reviewedAt,
    );
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('repairs an unpromoted development when retrying a published review', async () => {
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const linkedDevelopment = buildLinkedDevelopment();
    const publishedReview = buildReview({
      id: 'source-review-dev-policy-update',
      status: 'published',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'reviewer',
      publishedAt: '2026-07-16T00:01:00.000Z',
      proposedRecord: approvedPolicy,
      linkedDevelopment,
    });
    getSourceReviewById.mockResolvedValue(publishedReview);
    getDevelopments.mockResolvedValue([
      {
        ...linkedDevelopment,
        title: 'Canonical detected title before approval',
        verification: {
          ...linkedDevelopment.verification,
          source: {
            ...linkedDevelopment.verification.source,
            retrievedAt: '2026-07-15T12:00:00.000Z',
          },
        },
      },
    ]);

    await publishStagedSource(publishedReview.id);

    expect(updateDevelopment).toHaveBeenCalledWith(
      linkedDevelopment.id,
      expect.objectContaining({
        status: 'promoted',
        classification: 'curated',
        verification: approvedPolicy.verification,
        relatedPolicyId: approvedPolicy.id,
      }),
    );
    expect(upsertDevelopment).not.toHaveBeenCalled();
  });

  it('persists the canonical timeline relationship when promoting a development', async () => {
    const event = {
      id: 'timeline-promoted-development',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'AI policy timeline event',
      description: 'Editorially verified timeline development.',
      type: 'announcement' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const linkedDevelopment = buildLinkedDevelopment();
    const publishedReview = buildReview({
      id: 'source-review-dev-policy-update',
      entryKind: 'timeline_event',
      status: 'published',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'reviewer',
      publishedAt: '2026-07-16T00:01:00.000Z',
      proposedRecord: event,
      linkedDevelopment,
    });
    getSourceReviewById.mockResolvedValue(publishedReview);
    getDevelopments.mockResolvedValue([linkedDevelopment]);

    await publishStagedSource(publishedReview.id);

    expect(updateDevelopment).toHaveBeenCalledWith(
      linkedDevelopment.id,
      expect.objectContaining({
        status: 'promoted',
        relatedTimelineEventId: event.id,
        verification: event.verification,
      }),
    );
  });

  it('reconstructs a missing development from the staged review snapshot', async () => {
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const linkedDevelopment = {
      id: 'dev-policy-update',
      title: approvedPolicy.title,
      url: SOURCE_URL,
      sourceId: 'test-source',
      sourceName: 'Test source',
      jurisdiction: 'federal' as const,
      detectedAt: '2026-07-16T00:00:00.000Z',
      summary: approvedPolicy.description,
      relevanceScore: 1,
      classification: 'heuristic' as const,
      assessment: {
        method: 'heuristic' as const,
        assessedAt: '2026-07-16T00:00:00.000Z',
        promptVersion: 'test',
      },
      verification: {
        status: 'needs_review' as const,
        source: { url: SOURCE_URL },
      },
      status: 'detected' as const,
    };
    getSourceReviewById.mockResolvedValue(
      buildReview({
        id: 'source-review-dev-policy-update',
        status: 'published',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        publishedAt: '2026-07-16T00:01:00.000Z',
        proposedRecord: approvedPolicy,
        linkedDevelopment,
      }),
    );
    await publishStagedSource('source-review-dev-policy-update');

    expect(upsertDevelopment).toHaveBeenCalledWith(
      expect.objectContaining({
        id: linkedDevelopment.id,
        status: 'promoted',
        relatedPolicyId: approvedPolicy.id,
        verification: approvedPolicy.verification,
      }),
    );
  });

  it('finishes an approved publication retry when the canonical policy was already written', async () => {
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getPolicies.mockResolvedValue([approvedPolicy]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        proposedRecord: approvedPolicy,
      }),
    );

    await publishStagedSource('source-review-1');

    expect(createPolicy).not.toHaveBeenCalled();
    expect(sourceUrlExists).not.toHaveBeenCalled();
    expect(retrieveSource).toHaveBeenCalledWith(SOURCE_URL, {
      timeoutMs: 60_000,
    });
    expect(markCollectionReviewed).toHaveBeenCalled();
    expect(updateSourceReview).toHaveBeenCalledWith(
      'source-review-1',
      expect.objectContaining({ status: 'published' }),
    );
  });

  it('keeps an already-written policy withheld when its source changed before retry', async () => {
    const approvedPolicy = {
      ...buildDraft({ effectiveDate: '2026-07-01' }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getPolicies.mockResolvedValue([approvedPolicy]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        proposedRecord: approvedPolicy,
      }),
    );
    retrieveSource.mockResolvedValue({
      body: '<main>Newer official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:01:00.000Z',
        contentType: 'text/html',
        contentHash: 'b'.repeat(64),
      },
    });

    await expect(
      publishStagedSource('source-review-1'),
    ).rejects.toThrow('changed after approval');

    expect(createPolicy).not.toHaveBeenCalled();
    expect(markCollectionReviewed).not.toHaveBeenCalled();
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('recovers an already-written timeline event after rechecking its source', async () => {
    const event = {
      id: 'timeline-ai-policy',
      date: '2026-07-01',
      datePrecision: 'day' as const,
      title: 'AI policy issued',
      description: 'The official AI policy was issued.',
      type: 'policy_introduced' as const,
      jurisdiction: 'federal' as const,
      sourceUrl: SOURCE_URL,
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    getTimelineEvents.mockResolvedValue([event]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        entryKind: 'timeline_event',
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        proposedRecord: event,
      }),
    );

    await publishStagedSource('source-review-1');

    expect(retrieveSource).toHaveBeenCalledWith(SOURCE_URL, {
      timeoutMs: 60_000,
    });
    expect(createTimelineEvent).not.toHaveBeenCalled();
    expect(updateSourceReview).toHaveBeenCalledWith(
      'source-review-1',
      expect.objectContaining({ status: 'published' }),
    );
  });

  it('publishes an approved changed-document review by updating the target policy', async () => {
    const approvedPolicy: Policy = {
      ...buildDraft({
        id: 'existing-policy',
        effectiveDate: '2026-07-01',
      }),
      effectiveDate: '2026-07-01',
      dates: [
        {
          type: 'published',
          date: '2026-07-01',
          precision: 'day',
          primary: true,
          source: {
            url: SOURCE_URL,
            contentHash: 'b'.repeat(64),
            publishedAt: '2026-07-01',
            publishedAtPrecision: 'day',
          },
        },
      ],
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'b'.repeat(64),
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const existingPolicy = {
      ...approvedPolicy,
      verification: {
        ...approvedPolicy.verification,
        checkedAt: '2026-07-01T00:00:00.000Z',
        lastSourceAuditAt: '2026-07-15T00:00:00.000Z',
        source: {
          ...approvedPolicy.verification.source,
          contentHash: 'a'.repeat(64),
        },
      },
    };
    getPolicies.mockResolvedValue([existingPolicy]);
    sourceUrlExists.mockResolvedValue(true);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        targetPolicyId: approvedPolicy.id,
        targetPolicyRevisionHash: policyRevisionHash(existingPolicy),
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-16T00:00:00.000Z',
          contentHash: 'b'.repeat(64),
        },
        proposedRecord: approvedPolicy,
      }),
    );
    retrieveSource.mockResolvedValue({
      body: '<main>Changed official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:01:00.000Z',
        contentType: 'text/html',
        contentHash: 'b'.repeat(64),
      },
    });

    await publishStagedSource('source-review-1');

    expect(sourceUrlExists).not.toHaveBeenCalled();
    expect(createPolicy).not.toHaveBeenCalled();
    expect(updatePolicy).toHaveBeenCalledWith(
      approvedPolicy.id,
      expect.objectContaining({
        ...approvedPolicy,
        verification: expect.objectContaining({
          ...approvedPolicy.verification,
          lastSourceAuditAt: '2026-07-15T00:00:00.000Z',
        }),
      }),
    );
  });

  it('renews a court record\'s unchanged requirements with its own signature', async () => {
    const quote = 'Parties must not use AI to write evidence.';
    const requirement = (id: string, text: string) => ({
      id, policyId: 'court-note', actor: 'Parties', modality: 'must_not',
      action: 'Use AI to write evidence.', conditions: [], exceptions: [], topics: ['evidence'],
      source: { url: SOURCE_URL, contentHash: 'a'.repeat(64), locator: 'paragraph 1', quote: text },
      extraction: { method: 'ai', extractedAt: '2026-08-26T00:00:00Z', extractedBy: 'test' },
      verification: { status: 'verified', reviewedAt: '2026-08-26T00:00:00Z', reviewedBy: 'reviewer' },
    });
    courtFile.requirements = [requirement('kept', quote), requirement('gone', 'Words the court removed.')];
    onTestFinished(() => { courtFile.requirements = []; });
    const draft = buildDraft({ id: 'court-note', type: 'practice_note', effectiveDate: '2026-07-01' });
    const record = (contentHash: string): Policy => ({
      ...draft,
      effectiveDate: '2026-07-01',
      dates: draft.dates ?? [],
      verification: {
        status: 'verified',
        source: { url: SOURCE_URL, contentHash },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual',
      },
    });
    const evidence = {
      url: SOURCE_URL, finalUrl: SOURCE_URL, retrievedAt: '2026-07-16T00:00:00.000Z',
      contentType: 'text/html', contentHash: 'b'.repeat(64),
    };
    getPolicies.mockResolvedValue([record('a'.repeat(64))]);
    retrieveSource.mockResolvedValue({ body: '<main></main>', durationMs: 1, evidence });
    extractRetrievedDocument.mockResolvedValue({ title: 'Practice note', text: `Note. ${quote}` });

    await stageSourceUrl({ url: SOURCE_URL, entryKind: 'policy', targetRecordId: 'court-note', actor: 'local-mcp-admin' });
    const { courtRequirements } = createSourceReview.mock.calls[0][0] as SourceReview;
    expect(courtRequirements?.map(({ id }) => id)).toEqual(['kept']);

    getSourceReviewById.mockResolvedValue(
      buildReview({
        targetPolicyId: 'court-note',
        targetPolicyRevisionHash: policyRevisionHash(record('a'.repeat(64))),
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        sourceEvidence: evidence,
        proposedRecord: record('b'.repeat(64)),
        courtRequirements,
      }),
    );
    updatePolicy.mockImplementation(async () => {
      getPolicies.mockResolvedValue([record('b'.repeat(64))]);
      return record('b'.repeat(64));
    });
    await publishStagedSource('source-review-1');

    expect(courtFile.requirements).toMatchObject([
      { id: 'kept', source: { contentHash: 'b'.repeat(64) }, verification: { status: 'verified' } },
      { id: 'gone', source: { contentHash: 'a'.repeat(64) }, verification: { status: 'pending_review' } },
    ]);
  });

  it('refuses to overwrite a target policy edited after update approval', async () => {
    const baselinePolicy: Policy = {
      ...buildDraft({
        id: 'existing-policy',
        effectiveDate: '2026-07-01',
      }),
      effectiveDate: '2026-07-01',
      dates: [
        {
          type: 'published',
          date: '2026-07-01',
          precision: 'day',
          primary: true,
          source: {
            url: SOURCE_URL,
            contentHash: 'a'.repeat(64),
            publishedAt: '2026-07-01',
            publishedAtPrecision: 'day',
          },
        },
      ],
      lastReviewedAt: '2026-07-01T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const approvedPolicy = {
      ...baselinePolicy,
      description: 'Approved description for the changed source.',
      updatedAt: '2026-07-16T00:00:00.000Z',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        ...baselinePolicy.verification,
        source: { url: SOURCE_URL, contentHash: 'b'.repeat(64) },
        checkedAt: '2026-07-16T00:00:00.000Z',
      },
    };
    const concurrentlyEditedPolicy = {
      ...baselinePolicy,
      description: 'A separate editorial correction.',
      updatedAt: '2026-07-16T00:30:00.000Z',
    };
    getPolicies.mockResolvedValue([concurrentlyEditedPolicy]);
    getSourceReviewById.mockResolvedValue(
      buildReview({
        targetPolicyId: approvedPolicy.id,
        targetPolicyRevisionHash: policyRevisionHash(baselinePolicy),
        status: 'approved',
        reviewedAt: '2026-07-16T00:00:00.000Z',
        reviewedBy: 'reviewer',
        sourceEvidence: {
          url: SOURCE_URL,
          retrievedAt: '2026-07-16T00:00:00.000Z',
          contentHash: 'b'.repeat(64),
        },
        proposedRecord: approvedPolicy,
      }),
    );
    retrieveSource.mockResolvedValue({
      body: '<main>Changed official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:01:00.000Z',
        contentType: 'text/html',
        contentHash: 'b'.repeat(64),
      },
    });

    await expect(
      publishStagedSource('source-review-1'),
    ).rejects.toThrow('changed after approval');
    expect(updatePolicy).not.toHaveBeenCalled();
  });

  it('retries publication after the approved policy was written but side effects failed', async () => {
    const baselinePolicy: Policy = {
      ...buildDraft({
        id: 'existing-policy',
        effectiveDate: '2026-07-01',
      }),
      effectiveDate: '2026-07-01',
      dates: [
        {
          type: 'published',
          date: '2026-07-01',
          precision: 'day',
          primary: true,
          source: {
            url: SOURCE_URL,
            contentHash: 'a'.repeat(64),
            publishedAt: '2026-07-01',
            publishedAtPrecision: 'day',
          },
        },
      ],
      lastReviewedAt: '2026-07-01T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-01T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const approvedPolicy = {
      ...baselinePolicy,
      description: 'Approved description for the changed source.',
      updatedAt: '2026-07-16T00:00:00.000Z',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        ...baselinePolicy.verification,
        source: { url: SOURCE_URL, contentHash: 'b'.repeat(64) },
        checkedAt: '2026-07-16T00:00:00.000Z',
      },
    };
    const review = buildReview({
      targetPolicyId: approvedPolicy.id,
      targetPolicyRevisionHash: policyRevisionHash(baselinePolicy),
      status: 'approved',
      reviewedAt: '2026-07-16T00:00:00.000Z',
      reviewedBy: 'reviewer',
      sourceEvidence: {
        url: SOURCE_URL,
        retrievedAt: '2026-07-16T00:00:00.000Z',
        contentHash: 'b'.repeat(64),
      },
      proposedRecord: approvedPolicy,
    });
    getSourceReviewById.mockResolvedValue(review);
    getPolicies
      .mockResolvedValueOnce([baselinePolicy])
      .mockResolvedValueOnce([baselinePolicy])
      .mockResolvedValueOnce([baselinePolicy])
      .mockResolvedValueOnce([approvedPolicy])
      .mockResolvedValueOnce([approvedPolicy])
      .mockResolvedValueOnce([approvedPolicy]);
    markCollectionReviewed
      .mockRejectedValueOnce(new Error('metadata write failed'))
      .mockResolvedValueOnce(undefined);
    retrieveSource.mockResolvedValue({
      body: '<main>Changed official AI policy</main>',
      durationMs: 1,
      evidence: {
        url: SOURCE_URL,
        finalUrl: SOURCE_URL,
        retrievedAt: '2026-07-16T00:01:00.000Z',
        contentType: 'text/html',
        contentHash: 'b'.repeat(64),
      },
    });

    await expect(
      publishStagedSource(review.id),
    ).rejects.toThrow('metadata write failed');
    await expect(publishStagedSource(review.id)).resolves.toMatchObject({
      status: 'published',
    });

    expect(updatePolicy).toHaveBeenCalledTimes(1);
    expect(updateSourceReview).toHaveBeenCalledWith(
      review.id,
      expect.objectContaining({ status: 'published' }),
    );
  });

  it('orders update reviews by immutable source sequence after an older version is re-approved', async () => {
    const approvedPolicy = {
      ...buildDraft({
        id: 'existing-policy',
        effectiveDate: '2026-07-01',
      }),
      effectiveDate: '2026-07-01',
      lastReviewedAt: '2026-07-16T00:00:00.000Z',
      verification: {
        status: 'verified' as const,
        source: {
          url: SOURCE_URL,
          contentHash: 'a'.repeat(64),
          publishedAt: '2026-07-01',
          publishedAtPrecision: 'day' as const,
        },
        checkedAt: '2026-07-16T00:00:00.000Z',
        checkedBy: 'reviewer',
        method: 'manual' as const,
      },
    };
    const olderReview = buildReview({
      targetPolicyId: approvedPolicy.id,
      sourceVersionSequence: 1,
      status: 'approved',
      discoveredAt: '2026-07-16T01:00:00.000Z',
      reviewedAt: '2026-07-16T01:30:00.000Z',
      reviewedBy: 'reviewer',
      sourceEvidence: {
        url: SOURCE_URL,
        retrievedAt: '2026-07-16T04:00:00.000Z',
        contentHash: 'a'.repeat(64),
      },
      proposedRecord: approvedPolicy,
    });
    const newerReview = buildReview({
      id: 'source-review-newer',
      targetPolicyId: approvedPolicy.id,
      sourceVersionSequence: 2,
      discoveredAt: '2026-07-16T02:00:00.000Z',
      sourceEvidence: {
        url: SOURCE_URL,
        retrievedAt: '2026-07-16T02:00:00.000Z',
        contentHash: 'b'.repeat(64),
      },
    });
    getSourceReviewById.mockResolvedValue(olderReview);
    getSourceReviews.mockResolvedValue([olderReview, newerReview]);

    await expect(
      publishStagedSource(olderReview.id),
    ).rejects.toThrow('newer source update review exists');

    newerReview.sourceVersionSequence = 1;
    await expect(
      publishStagedSource(olderReview.id),
    ).rejects.toThrow('newer source update review exists');
    expect(updatePolicy).not.toHaveBeenCalled();
  });

  it('keeps changed-source reviews pending until they are re-verified', async () => {
    getSourceReviewById.mockResolvedValue(
      buildReview({ targetPolicyId: 'existing-policy' }),
    );

    await expect(
      rejectStagedSource('source-review-1', 'No material change'),
    ).rejects.toThrow('cannot be rejected');
    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('dismisses the matching development when a new-source review is rejected', async () => {
    getSourceReviewById.mockResolvedValue(
      buildReview({ id: 'source-review-dev-rejected-lead' }),
    );

    await rejectStagedSource(
      'source-review-dev-rejected-lead',
      'Duplicate lead',
    );

    expect(updateDevelopment).toHaveBeenCalledWith(
      'dev-rejected-lead',
      {
        status: 'dismissed',
        dismissalReason: 'Duplicate lead',
      },
    );
  });

  it('dismisses a lead before making its rejection terminal', async () => {
    getSourceReviewById.mockResolvedValue(
      buildReview({ id: 'source-review-dev-rejection-boundary' }),
    );
    updateSourceReview.mockRejectedValueOnce(
      new Error('terminal rejection write failed'),
    );

    await expect(
      rejectStagedSource(
        'source-review-dev-rejection-boundary',
        'Duplicate lead',
      ),
    ).rejects.toThrow('terminal rejection write failed');

    expect(updateDevelopment).toHaveBeenCalledWith(
      'dev-rejection-boundary',
      {
        status: 'dismissed',
        dismissalReason: 'Duplicate lead',
      },
    );
    expect(updateDevelopment.mock.invocationCallOrder[0]).toBeLessThan(
      updateSourceReview.mock.invocationCallOrder[0],
    );
  });

  it('keeps a review retryable when development dismissal fails', async () => {
    getSourceReviewById.mockResolvedValue(
      buildReview({ id: 'source-review-dev-dismissal-failure' }),
    );
    updateDevelopment.mockRejectedValueOnce(
      new Error('development dismissal failed'),
    );

    await expect(
      rejectStagedSource(
        'source-review-dev-dismissal-failure',
        'Duplicate lead',
      ),
    ).rejects.toThrow('development dismissal failed');

    expect(updateSourceReview).not.toHaveBeenCalled();
  });

  it('repairs development dismissal when retrying a rejected review', async () => {
    const rejected = buildReview({
      id: 'source-review-dev-rejected-retry',
      status: 'rejected',
      rejectionReason: 'Duplicate lead',
    });
    getSourceReviewById.mockResolvedValue(rejected);

    await rejectStagedSource(rejected.id);

    expect(updateSourceReview).not.toHaveBeenCalled();
    expect(updateDevelopment).toHaveBeenCalledWith(
      'dev-rejected-retry',
      {
        status: 'dismissed',
        dismissalReason: 'Duplicate lead',
      },
    );
  });

  it('records an explicit check for a manual-only catalogue source', async () => {
    const review = await recordManualSourceReview({
      sourceId: 'sa-office-for-ai',
      status: 'checked',
      actor: 'reviewer',
      notes: 'Checked in a browser.',
    });

    expect(review).toMatchObject({
      sourceId: 'sa-office-for-ai',
      status: 'checked',
      reviewedBy: 'reviewer',
      evidence: {
        url: 'https://www.ai.sa.gov.au/',
      },
      notes: 'Checked in a browser.',
    });
    expect(upsertManualSourceReview).toHaveBeenCalledWith(review);
  });

  it('requires an explanation when a manual source is unavailable', async () => {
    await expect(
      recordManualSourceReview({
        sourceId: 'sa-office-for-ai',
        status: 'source_unavailable',
        actor: 'reviewer',
      }),
    ).rejects.toThrow('require substantive inspection notes');
    expect(upsertManualSourceReview).not.toHaveBeenCalled();
  });

  it('requires substantive notes for a successful manual source check', async () => {
    await expect(
      recordManualSourceReview({
        sourceId: 'sa-office-for-ai',
        status: 'checked',
        actor: 'reviewer',
        notes: 'Checked.',
      }),
    ).rejects.toThrow('require substantive inspection notes');
    expect(upsertManualSourceReview).not.toHaveBeenCalled();
  });

  it('rejects materially future-dated manual source reviews', async () => {
    await expect(
      recordManualSourceReview({
        sourceId: 'sa-office-for-ai',
        status: 'checked',
        actor: 'reviewer',
        notes: 'Inspected the complete source listing in a browser.',
        reviewedAt: '2999-07-16T00:00:00.000Z',
      }),
    ).rejects.toThrow('cannot be future-dated');
    expect(upsertManualSourceReview).not.toHaveBeenCalled();
  });
});
