import type {
  CollectionHealthStatus,
  CollectionMeta,
  Development,
  Policy,
  PolicyDraft,
  SourceEvidence,
  SourceReview,
  SkippedLinked,
  SourceRunResult,
  TimelineEvent,
  TimelineEventDraft,
} from '@/types';
import { normalizeJurisdiction, normalizePolicyType } from '@/types';
import {
  classifyByBodyMentions,
  classifyBySearchMatch,
  classificationFromScore,
  heuristicClassification,
  type Classification,
} from './classify';
import type { RelevanceScorer } from './clef-classify';
import { trackedFrlPages } from '@/lib/legislation/frl-search';
import { slugify } from '@/lib/slug';
import { extractRetrievedDocument } from './content';
import { classifyFailure, publicFailureUrl } from './failure';
import { robotsUnverifiedHosts, type Host, type HostGate, type HostRecord } from './host-gate';
import type { Candidate } from './extract';
import {
  DecidedBlockError,
  isGateError,
  matchesRetrievedContent,
  SourceFetchError,
  type RetrievedSource,
} from './fetch';
import { retrievalLadder } from './retrieval-ladder';
import { advanceSourceHealth, type SourceHealthRecord } from './source-health';
import { identityExceptionState } from './identity';
import {
  getAutomaticSources,
  isRegisterSearch,
  WATCH_SOURCES,
  type WatchSource,
} from './sources';
import {
  collectionRunHealth,
  MIN_HEALTHY_SOURCE_RATE,
} from '@/lib/collection-coverage';
import {
  canonicalizeSourceEvidence,
  canonicalizeSourceUrl,
  isAllowedSourceHost,
  parseSourceUrl,
  sourceIdentityUrls,
  sourceUrlIdentity,
  sourceUrlsEqual,
} from '@/lib/source-url';
import {
  policyRevisionHash,
  timelineRevisionHash,
} from '@/lib/policy-revision';

export type CandidateProcessingStatus =
  | 'pending'
  | 'awaiting_review'
  | 'approved'
  | 'processed'
  | 'dismissed'
  | 'failed';

export interface SeenCandidate {
  firstSeenAt: string;
  sourceId: string;
  status?: CandidateProcessingStatus;
  attempts?: number;
  lastAttemptAt?: string;
  processedAt?: string;
  lastError?: string;
  candidate?: Candidate;
}

export interface SourceSnapshot {
  contentHash: string;
  firstCheckedAt: string;
  lastCheckedAt: string;
  lastChangedAt?: string;
  changeCount?: number;
}

/**
 * Collector state is committed to Git so candidate retries and direct-document
 * snapshots survive between scheduled runs.
 */
export interface WatchState {
  seen: Record<string, SeenCandidate>;
  lastCheckedBySource: Record<string, string>;
  sourceSnapshots: Record<string, SourceSnapshot>;
  hosts: Record<Host, HostRecord>;
  sourceHealth: Record<string, SourceHealthRecord>;
}

export interface CollectOptions {
  sources?: WatchSource[];
  /** Full catalogue used for public automatic/manual coverage counts. */
  catalogSources?: WatchSource[];
  state: WatchState;
  existingDevelopments: Development[];
  /** Canonical or staged URLs that must not be rediscovered as new leads. */
  trackedUrls?: readonly string[];
  /** Canonical policies used to turn changed documents into update reviews. */
  trackedPolicies?: readonly Policy[];
  /** Canonical timeline events used to turn changed documents into update reviews. */
  trackedTimelineEvents?: readonly TimelineEvent[];
  /** Persisted reviews used to recover document-version ordering after partial writes. */
  sourceReviews?: readonly SourceReview[];
  replayedReviewIds?: readonly string[];
  previousMeta?: CollectionMeta;
  fetchImpl?: typeof fetch;
  /**
   * Headless-browser retriever with the fetch signature. Used directly for
   * fetchStrategy 'browser' sources and as a fallback when the primary
   * retriever is blocked or an index renders no extractable items.
   */
  browserFetchImpl?: typeof fetch;
  /**
   * Closes the browser before each source, so one source's pages, memory and
   * a crashed renderer never carry into the next. The next use relaunches it.
   */
  recycleBrowser?: () => Promise<void>;
  hostGate: HostGate;
  now?: () => Date;
  maxItemsPerSource?: number;
  /** Bypass schedule checks, used by explicit targeted diagnostics. */
  force?: boolean;
  /** Detections at or above this score enter the developments feed. */
  minScoreForDevelopment?: number;
  /** AI detections at or above this score are staged for curated review. */
  minScoreForReview?: number;
  /** A run below this successful-source ratio is failed, not fresh. */
  minHealthySourceRate?: number;
  logger?: (message: string) => void;
  /** Model relevance scores; unset keeps the keyword rules. */
  scoreRelevance?: RelevanceScorer;
}

export interface CollectResult {
  developments: Development[];
  reviewCandidates: SourceReview[];
  state: WatchState;
  meta: CollectionMeta;
  errors: string[];
  retractedReviewIds: string[];
}

export function collectionRunFailed(
  health: CollectionHealthStatus,
  errors: readonly string[],
  targeted: boolean,
): boolean {
  return health === 'failed' || (targeted && errors.length > 0);
}

const DEFAULT_MAX_ITEMS_PER_SOURCE = 5;
const DEFAULT_MIN_SCORE_FOR_DEVELOPMENT = 0.5;
const DEFAULT_MIN_SCORE_FOR_REVIEW = 0.7;
const DEFAULT_MIN_HEALTHY_SOURCE_RATE = MIN_HEALTHY_SOURCE_RATE;
const MAX_CANDIDATE_ATTEMPTS = 5;
const WEEKLY_INTERVAL_MS = 6 * 24 * 60 * 60 * 1000;

function isDeferredByGate(error: unknown): boolean {
  return isGateError(error) && error.retryable;
}

export function emptyWatchState(): WatchState {
  return {
    seen: {},
    lastCheckedBySource: {},
    sourceSnapshots: {},
    hosts: {},
    sourceHealth: {},
  };
}

/** Small stable hash so development IDs stay unique per URL. */
function hashUrl(url: string): string {
  let hash = 5381;
  for (let i = 0; i < url.length; i++) {
    hash = (hash * 33) ^ url.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

function candidateStateKey(candidate: Candidate): string {
  const canonicalUrl = canonicalizeSourceUrl(candidate.url);
  if (!candidate.changeFingerprint) return canonicalUrl;
  const key = parseSourceUrl(canonicalUrl);
  key.hash = `policai-change=${candidate.changeFingerprint}`;
  return key.toString();
}

function canonicalCandidate(candidate: Candidate): Candidate {
  const url = canonicalizeSourceUrl(candidate.url);
  return url === candidate.url ? candidate : { ...candidate, url };
}

function parseChangeFingerprint(
  value: string | undefined,
): { contentHash: string; changeCount: number } | null {
  if (!value) return null;
  const separator = value.lastIndexOf(':');
  if (separator <= 0) return null;
  const contentHash = value.slice(0, separator);
  const changeCount = Number(value.slice(separator + 1));
  if (
    !/^[a-f0-9]{64}$/.test(contentHash) ||
    !Number.isInteger(changeCount) ||
    changeCount < 1
  ) {
    return null;
  }
  return { contentHash, changeCount };
}

function maximumChangeCountForSource(
  state: WatchState,
  sourceId: string,
): number {
  let maximum = state.sourceSnapshots[sourceId]?.changeCount ?? 0;
  for (const entry of Object.values(state.seen)) {
    if (entry.sourceId !== sourceId) continue;
    const parsed = parseChangeFingerprint(
      entry.candidate?.changeFingerprint,
    );
    if (parsed) maximum = Math.max(maximum, parsed.changeCount);
  }
  return maximum;
}

function latestDocumentTransition(
  state: WatchState,
  sourceId: string,
): {
  contentHash: string;
  changeCount: number;
  status: CandidateProcessingStatus | undefined;
} | null {
  let latest: {
    contentHash: string;
    changeCount: number;
    status: CandidateProcessingStatus | undefined;
  } | null = null;
  for (const entry of Object.values(state.seen)) {
    if (entry.sourceId !== sourceId) continue;
    const parsed = parseChangeFingerprint(
      entry.candidate?.changeFingerprint,
    );
    if (parsed && (!latest || parsed.changeCount > latest.changeCount)) {
      latest = { ...parsed, status: entry.status };
    }
  }
  return latest;
}

function transitionForDocumentHash(
  state: WatchState,
  sourceId: string,
  contentHash: string,
): { changeCount: number; isNew: boolean } {
  const latest = latestDocumentTransition(state, sourceId);
  const latestIsUnresolved =
    latest?.status === 'pending' ||
    latest?.status === 'awaiting_review' ||
    latest?.status === 'approved' ||
    latest?.status === 'failed';
  if (
    latest?.contentHash === contentHash &&
    (state.sourceSnapshots[sourceId]?.contentHash === contentHash ||
      latestIsUnresolved)
  ) {
    return { changeCount: latest.changeCount, isNew: false };
  }
  return {
    changeCount: maximumChangeCountForSource(state, sourceId) + 1,
    isNew: true,
  };
}

function hasUnresolvedDocumentTransition(
  state: WatchState,
  sourceId: string,
): boolean {
  return Object.values(state.seen).some(
    (entry) =>
      entry.sourceId === sourceId &&
      (entry.status === 'pending' ||
        entry.status === 'awaiting_review' ||
        entry.status === 'approved' ||
        entry.status === 'failed') &&
      Boolean(
        parseChangeFingerprint(entry.candidate?.changeFingerprint),
      ),
  );
}

/**
 * Editorial publication re-captures the source, and that capture can
 * fingerprint the same version differently from the collector. When the
 * collector's current reading is the reading it staged as version N, and an
 * editor has since published version N under the canonical fingerprint, the
 * collector's reading is that published version, not an unreviewed change.
 * Returns the adopted transition, or null when the reading needs review.
 */
function adoptablePublishedReading(
  state: WatchState,
  sourceId: string,
  contentHash: string,
  canonicalContentHash: string,
): { key: string; changeCount: number } | null {
  const latestChangeCount = maximumChangeCountForSource(state, sourceId);
  let reading: { key: string; changeCount: number } | null = null;
  let published = false;
  for (const [key, entry] of Object.entries(state.seen)) {
    if (entry.sourceId !== sourceId) continue;
    const parsed = parseChangeFingerprint(entry.candidate?.changeFingerprint);
    if (!parsed || parsed.changeCount !== latestChangeCount) continue;
    if (parsed.contentHash === contentHash && entry.status !== 'dismissed') {
      reading = { key, changeCount: parsed.changeCount };
    }
    if (
      parsed.contentHash === canonicalContentHash &&
      entry.status === 'processed'
    ) {
      published = true;
    }
  }
  return published ? reading : null;
}

function recoverPersistedDocumentTransitions(
  state: WatchState,
  reviews: readonly SourceReview[],
  sources: readonly WatchSource[],
): void {
  const sourceIdByUrl = new Map(
    sources.map((source) => [sourceUrlIdentity(source.url), source.id]),
  );
  for (const review of reviews) {
    const changeCount = review.sourceVersionSequence;
    const contentHash = review.sourceEvidence.contentHash;
    if (
      typeof changeCount !== 'number' ||
      !Number.isInteger(changeCount) ||
      changeCount < 1 ||
      !contentHash ||
      !/^[a-f0-9]{64}$/.test(contentHash)
    ) {
      continue;
    }
    const sourceId =
      review.linkedDevelopment?.sourceId ??
      sourceIdByUrl.get(sourceUrlIdentity(review.sourceUrl));
    if (!sourceId) continue;
    const staged =
      review.status === 'pending_review'
        ? Object.values(state.seen).find(
            (entry) =>
              entry.sourceId === sourceId &&
              entry.candidate?.changeFingerprint !== undefined &&
              review.id === `source-review-${developmentId(entry.candidate)}`,
          )?.candidate
        : undefined;
    const candidate: Candidate = staged ?? {
      title: review.title,
      url: review.linkedDevelopment?.url ?? review.sourceUrl,
      text: review.analysis.summary,
      changeFingerprint: `${contentHash}:${changeCount}`,
    };
    const key = candidateStateKey(candidate);
    const existing = state.seen[key];
    if (review.status === 'pending_review' && existing) {
      if (existing.status === 'processed') {
        state.seen[key] = {
          ...existing,
          status: 'awaiting_review',
          processedAt: undefined,
          candidate,
        };
      }
      continue;
    }

    const processedAt =
      review.publishedAt ?? review.reviewedAt ?? review.updatedAt;
    state.seen[key] = {
      ...existing,
      firstSeenAt: existing?.firstSeenAt ?? review.discoveredAt,
      sourceId,
      status:
        review.status === 'pending_review'
          ? 'pending'
          : review.status === 'approved'
            ? 'approved'
          : review.status === 'rejected'
            ? 'dismissed'
            : 'processed',
      processedAt:
        review.status === 'pending_review' || review.status === 'approved'
          ? undefined
          : processedAt,
      candidate,
    };
    if (review.status !== 'pending_review') {
      delete state.seen[key].lastError;
    }

    if (review.status !== 'approved' && review.status !== 'published') {
      continue;
    }
    const previous = state.sourceSnapshots[sourceId];
    const previousChangeCount = previous?.changeCount ?? 0;
    const canAdvanceSnapshot =
      changeCount > previousChangeCount ||
      (changeCount === previousChangeCount &&
        previous?.contentHash === contentHash);
    if (!canAdvanceSnapshot) continue;

    const checkedAt = review.sourceEvidence.retrievedAt ?? processedAt;
    // Recovery re-derives knowledge from a persisted review; it is not an
    // observation of the source. A review's retrievedAt can be older than the
    // last time the collector actually observed the source (e.g. a review
    // staged weeks ago is approved today), so a re-derived snapshot must
    // never regress the observed timestamps of the incoming state. Keep the
    // fresher value; the review-derived timestamp still wins when it is
    // newer (regression-only guard, never forward-blocking).
    const recoveredCheckedAt =
      checkedAt &&
      previous?.lastCheckedAt &&
      new Date(previous.lastCheckedAt).getTime() > new Date(checkedAt).getTime()
        ? previous.lastCheckedAt
        : checkedAt;
    state.sourceSnapshots[sourceId] = {
      contentHash,
      firstCheckedAt: previous?.firstCheckedAt ?? checkedAt,
      lastCheckedAt: recoveredCheckedAt,
      lastChangedAt: review.reviewedAt ?? processedAt,
      changeCount,
    };
    const previousSourceCheck = state.lastCheckedBySource[sourceId];
    if (
      !previousSourceCheck ||
      new Date(recoveredCheckedAt).getTime() >=
        new Date(previousSourceCheck).getTime()
    ) {
      state.lastCheckedBySource[sourceId] = recoveredCheckedAt;
    }
  }
}

function recordsByIdentityUrl<
  T extends { sourceUrl: string; verification: { source: SourceEvidence } },
>(records: readonly T[]): Map<string, T> {
  return new Map(
    records.flatMap((record) =>
      sourceIdentityUrls(record.sourceUrl, record.verification.source).map(
        (url) => [url, record] as const,
      ),
    ),
  );
}

function supersedeOlderDocumentCandidates(
  state: WatchState,
  sourceId: string,
  changeCount: number,
  nowIso: string,
): void {
  for (const [key, entry] of Object.entries(state.seen)) {
    if (entry.sourceId !== sourceId) continue;
    const parsed = parseChangeFingerprint(
      entry.candidate?.changeFingerprint,
    );
    if (
      parsed &&
      parsed.changeCount < changeCount &&
      (entry.status === 'pending' ||
        entry.status === 'awaiting_review' ||
        entry.status === 'approved' ||
        entry.status === 'failed')
    ) {
      state.seen[key] = {
        ...entry,
        status: 'dismissed',
        processedAt: nowIso,
        lastError: `Superseded by source transition ${changeCount}`,
      };
    }
  }
}

function upsertDevelopmentResult(
  developments: Development[],
  development: Development,
): void {
  const index = developments.findIndex(
    (candidate) => candidate.id === development.id,
  );
  if (index === -1) developments.push(development);
  else developments[index] = development;
}

function upsertReviewResult(
  reviews: SourceReview[],
  review: SourceReview,
): void {
  const index = reviews.findIndex(
    (candidate) => candidate.id === review.id,
  );
  if (index === -1) reviews.push(review);
  else reviews[index] = review;
}

function retainFirstDiscovery(
  development: Development,
  existing: Development | undefined,
): Development {
  if (!existing || !sourceUrlsEqual(existing.url, development.url)) {
    return development;
  }
  return {
    ...development,
    detectedAt: existing.detectedAt,
  };
}

function isTrackedCandidate(
  candidate: Candidate,
  trackedUrls: Set<string>,
): boolean {
  return (
    !candidate.changeFingerprint &&
    trackedUrls.has(sourceUrlIdentity(candidate.url))
  );
}

function headlineIdentity(title: string): string {
  return title
    .split(/\s+\|\s+/, 1)[0]
    .toLowerCase()
    .replace(/^government\s+(?:sets|announces|launches|releases)\s+/, '')
    .replace(/^whole[-\s]+of[-\s]+government\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function headlineMonthKey(
  title: string,
  publishedAt: string | undefined,
  fallbackDate: string,
): string | null {
  const identity = headlineIdentity(title);
  if (identity.length < 12) return null;
  const month = (publishedAt ?? fallbackDate).slice(0, 7);
  return `${identity}:${month}`;
}

function candidateHeadlineKey(
  candidate: Candidate,
  fallbackDate: string,
): string | null {
  if (candidate.changeFingerprint) return null;
  return headlineMonthKey(candidate.title, candidate.dateHint, fallbackDate);
}

function isSourceDue(
  source: WatchSource,
  state: WatchState,
  now: Date,
): boolean {
  if (source.schedule === 'daily') return true;
  return (
    isWeeklyDue(state.lastCheckedBySource[source.id], now) ||
    Object.values(state.seen).some(
      (entry) =>
        entry.sourceId === source.id &&
        entry.status === 'awaiting_review' &&
        parseChangeFingerprint(entry.candidate?.changeFingerprint) !== null,
    )
  );
}

/** A weekly check is due once its last success is six days old, or there is none. */
export function isWeeklyDue(lastChecked: string | undefined, now: Date): boolean {
  if (!lastChecked) return true;
  return now.getTime() - new Date(lastChecked).getTime() >= WEEKLY_INTERVAL_MS;
}

function isPending(entry: SeenCandidate): boolean {
  return entry.status === 'pending';
}

function pendingCandidatesForSource(
  state: WatchState,
  sourceId: string,
): Candidate[] {
  return Object.values(state.seen)
    .filter(
      (entry) =>
        entry.sourceId === sourceId && isPending(entry) && entry.candidate,
    )
    .sort((a, b) => {
      const attemptDifference = (a.attempts ?? 0) - (b.attempts ?? 0);
      if (attemptDifference !== 0) return attemptDifference;
      return (a.lastAttemptAt ?? a.firstSeenAt).localeCompare(
        b.lastAttemptAt ?? b.firstSeenAt,
      );
    })
    .map((entry) => canonicalCandidate(entry.candidate as Candidate));
}

function sourceEvidence(
  evidence: SourceEvidence,
  candidate: Candidate,
): SourceEvidence {
  const canonicalEvidence = canonicalizeSourceEvidence(evidence);
  return {
    ...canonicalEvidence,
    title: candidate.title,
    publishedAt: candidate.dateHint,
    publishedAtPrecision: candidate.dateHintPrecision,
  };
}

function developmentId(candidate: Candidate): string {
  const { title, url, changeFingerprint } = canonicalCandidate(candidate);
  const identity = changeFingerprint ? `${url}:${changeFingerprint}` : url;
  return `dev-${slugify(title, 48) || 'item'}-${hashUrl(identity)}`;
}

function buildDevelopment(
  candidate: Candidate,
  source: WatchSource,
  classification: Classification,
  evidence: SourceEvidence,
  nowIso: string,
): Development {
  candidate = canonicalCandidate(candidate);
  const verificationSource = sourceEvidence(evidence, candidate);
  return {
    id: developmentId(candidate),
    title: candidate.title,
    url: candidate.url,
    sourceId: source.id,
    sourceName: source.name,
    jurisdiction: classification.suggestedJurisdiction ?? source.jurisdiction,
    publishedAt: candidate.dateHint,
    publishedAtPrecision: candidate.dateHintPrecision,
    detectedAt: nowIso,
    summary: classification.summary,
    relevanceScore: Number(classification.relevanceScore.toFixed(2)),
    classification: classification.classification,
    assessment: {
      ...classification.assessment,
      assessedAt: nowIso,
    },
    verification: {
      status: 'needs_review',
      source: verificationSource,
    },
    status: 'detected',
  };
}

function buildReviewCandidate(
  development: Development,
  candidate: Candidate,
  source: WatchSource,
  classification: Classification,
  evidence: SourceEvidence,
  nowIso: string,
  existingPolicy?: Policy,
): SourceReview {
  candidate = canonicalCandidate(candidate);
  let proposedRecord: PolicyDraft;
  if (existingPolicy) {
    const currentRecord: Partial<Policy> = { ...existingPolicy };
    delete currentRecord.verification;
    delete currentRecord.lastReviewedAt;
    proposedRecord = {
      ...(currentRecord as PolicyDraft),
      updatedAt: nowIso,
    };
  } else {
    proposedRecord = {
      id: slugify(candidate.title) || development.id,
      title: candidate.title,
      description: classification.summary || candidate.text,
      jurisdiction: development.jurisdiction,
      type: normalizePolicyType(classification.suggestedType),
      status: 'active',
      effectiveDate: candidate.dateHint,
      dates: candidate.dateHint
        ? [
            {
              type: 'published',
              date: candidate.dateHint,
              precision: candidate.dateHintPrecision ?? 'day',
              primary: true,
              source: sourceEvidence(evidence, candidate),
            },
          ]
        : undefined,
      agencies: classification.agencies,
      sourceUrl: candidate.url,
      content: candidate.text,
      aiSummary: classification.summary || '',
      tags: classification.tags,
      themes: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  return {
    id: `source-review-${development.id}`,
    sourceUrl: existingPolicy?.sourceUrl ?? candidate.url,
    title: candidate.title,
    entryKind: 'policy',
    targetPolicyId: existingPolicy?.id,
    ...(existingPolicy
      ? {
          targetPolicyBaseRevisionHash:
            policyRevisionHash(existingPolicy),
        }
      : {}),
    status: 'pending_review',
    discoveredAt: nowIso,
    createdBy: 'collector',
    notes: existingPolicy
      ? `${classification.summary} Re-verify the existing register record before restoring it to public reads. Detected by ${source.name} (${development.classification} assessment).`
      : `Detected by the collector from ${source.name} (score ${development.relevanceScore}, ${development.classification}).`,
    analysis: {
      isRelevant: classification.isRelevant,
      relevanceScore: classification.relevanceScore,
      suggestedType: classification.suggestedType ?? null,
      suggestedJurisdiction: normalizeJurisdiction(
        classification.suggestedJurisdiction,
        source.jurisdiction,
      ),
      summary: classification.summary || candidate.text,
      tags: classification.tags,
      agencies: classification.agencies,
    },
    sourceEvidence: sourceEvidence(evidence, candidate),
    proposedRecord,
    linkedDevelopment: development,
    ...(existingPolicy && candidate.changeFingerprint
      ? {
          sourceVersionSequence:
            parseChangeFingerprint(candidate.changeFingerprint)?.changeCount,
        }
      : {}),
    updatedAt: nowIso,
  };
}

type ChangeDetectionReason = 'changed' | 'baseline_missing' | 'baseline_reversion';

type TrackedChangeTarget =
  | { kind: 'policy'; record: Policy }
  | { kind: 'timeline_event'; record: TimelineEvent };

function changeDetectionReason(
  record: Policy | TimelineEvent,
  retrieved: Pick<RetrievedSource, 'evidence' | 'earlierContentHashes'>,
): ChangeDetectionReason {
  const verifiedHash = record.verification.source.contentHash;
  if (!verifiedHash) return 'baseline_missing';
  return matchesRetrievedContent(retrieved, verifiedHash)
    ? 'baseline_reversion'
    : 'changed';
}

const SOURCE_HASH_CHANGE_PROMPT_VERSION = 'source-hash-change-v1';

export function qualifiesForReview(
  classification: Classification,
  minScoreForReview: number,
): boolean {
  if (classification.assessment.promptVersion === SOURCE_HASH_CHANGE_PROMPT_VERSION) {
    return true;
  }
  if (classification.classification === 'heuristic') return true;
  return (
    (classification.rawConfidence ?? classification.relevanceScore) >=
    minScoreForReview
  );
}

function changeDetectionClassification(
  target: TrackedChangeTarget,
  reason: ChangeDetectionReason,
): Classification {
  const shared = {
    isRelevant: true,
    relevanceScore: 1,
    classification: 'heuristic',
    assessment: {
      method: 'heuristic',
      promptVersion: SOURCE_HASH_CHANGE_PROMPT_VERSION,
    },
  } as const;
  if (target.kind === 'policy') {
    const policy = target.record;
    return {
      ...shared,
      summary: changedDocumentReviewSummary(policy, reason),
      suggestedType: policy.type,
      suggestedJurisdiction: policy.jurisdiction,
      tags: policy.tags,
      agencies: policy.agencies,
    };
  }
  const event = target.record;
  return {
    ...shared,
    summary: changedTimelineDocumentReviewSummary(event, reason),
    suggestedType: undefined,
    suggestedJurisdiction: event.jurisdiction,
    tags: [],
    agencies: [],
  };
}

function changedDocumentReviewSummary(
  policy: Policy,
  reason: ChangeDetectionReason,
): string {
  if (reason === 'baseline_missing') {
    return `The verified register record for "${policy.title}" has no stored source fingerprint. The currently served document requires editorial comparison before it can establish a trusted baseline.`;
  }
  if (reason === 'baseline_reversion') {
    return `The official source for "${policy.title}" returned to the last verified fingerprint after an unresolved changed version. Editorial confirmation is required before the obsolete update can be retired and public access restored.`;
  }
  return `The official source content for "${policy.title}" changed. Editorial re-verification is required before the register record can be treated as current.`;
}

function buildChangedDocumentReview(
  policy: Policy,
  source: WatchSource,
  evidence: SourceEvidence,
  contentHash: string,
  changeCount: number,
  nowIso: string,
  reason: ChangeDetectionReason = 'changed',
): {
  candidate: Candidate;
  development: Development;
  review: SourceReview;
} {
  const candidate: Candidate = {
    title: policy.title,
    url: canonicalizeSourceUrl(source.url),
    text: policy.description,
    changeFingerprint: `${contentHash}:${changeCount}`,
  };
  const classification = changeDetectionClassification(
    { kind: 'policy', record: policy },
    reason,
  );
  const development = buildDevelopment(
    candidate,
    source,
    classification,
    evidence,
    nowIso,
  );
  return {
    candidate,
    development,
    review: buildReviewCandidate(
      development,
      candidate,
      source,
      classification,
      evidence,
      nowIso,
      policy,
    ),
  };
}

function changedTimelineDocumentReviewSummary(
  event: TimelineEvent,
  reason: ChangeDetectionReason,
): string {
  if (reason === 'baseline_missing') {
    return `The verified timeline event for "${event.title}" has no stored source fingerprint. The currently served document requires editorial comparison before it can establish a trusted baseline.`;
  }
  if (reason === 'baseline_reversion') {
    return `The official source for "${event.title}" returned to the last verified fingerprint after an unresolved changed version. Editorial confirmation is required before the obsolete update can be retired.`;
  }
  return `The official source content for "${event.title}" changed. Editorial re-verification is required before the timeline event can be treated as current.`;
}

function buildChangedTimelineDocumentReview(
  event: TimelineEvent,
  source: WatchSource,
  evidence: SourceEvidence,
  contentHash: string,
  changeCount: number,
  nowIso: string,
  reason: ChangeDetectionReason = 'changed',
): {
  candidate: Candidate;
  development: Development;
  review: SourceReview;
} {
  const candidate: Candidate = {
    title: event.title,
    url: canonicalizeSourceUrl(source.url),
    text: event.description,
    changeFingerprint: `${contentHash}:${changeCount}`,
  };
  const summary = changedTimelineDocumentReviewSummary(event, reason);
  const classification = changeDetectionClassification(
    { kind: 'timeline_event', record: event },
    reason,
  );
  const development = buildDevelopment(
    candidate,
    source,
    classification,
    evidence,
    nowIso,
  );
  const currentRecord: Partial<TimelineEvent> = { ...event };
  delete currentRecord.verification;

  return {
    candidate,
    development,
    review: {
      id: `source-review-${development.id}`,
      sourceUrl: event.sourceUrl,
      title: candidate.title,
      entryKind: 'timeline_event',
      targetTimelineEventId: event.id,
      targetTimelineRevisionHash: timelineRevisionHash(event),
      sourceVersionSequence: changeCount,
      status: 'pending_review',
      discoveredAt: nowIso,
      createdBy: 'collector',
      notes: `${summary} Re-verify the existing timeline event before treating it as current. Detected by ${source.name} (${development.classification} assessment).`,
      analysis: {
        isRelevant: true,
        relevanceScore: 1,
        suggestedType: null,
        suggestedJurisdiction: event.jurisdiction,
        summary,
        tags: [],
        agencies: [],
      },
      sourceEvidence: sourceEvidence(evidence, candidate),
      proposedRecord: {
        ...(currentRecord as TimelineEventDraft),
      },
      linkedDevelopment: development,
      updatedAt: nowIso,
    },
  };
}

function selectCandidatesForRun(
  pending: Candidate[],
  fresh: Candidate[],
  maxItems: number,
): Candidate[] {
  if (maxItems <= 0) return [];
  if (pending.length === 0) return fresh.slice(0, maxItems);
  if (fresh.length === 0) return pending.slice(0, maxItems);

  const retrySlots = 1;
  const selectedFresh = fresh.slice(0, maxItems - retrySlots);
  const selectedPending = pending.slice(
    0,
    maxItems - selectedFresh.length,
  );
  const remainingCapacity =
    maxItems - selectedFresh.length - selectedPending.length;

  return [
    ...selectedFresh,
    ...selectedPending,
    ...fresh.slice(
      selectedFresh.length,
      selectedFresh.length + remainingCapacity,
    ),
  ];
}

function markPending(
  state: WatchState,
  candidate: Candidate,
  source: WatchSource,
  nowIso: string,
): void {
  const normalizedCandidate = canonicalCandidate(candidate);
  const key = candidateStateKey(normalizedCandidate);
  const existing = state.seen[key];
  state.seen[key] = {
    firstSeenAt: existing?.firstSeenAt ?? nowIso,
    sourceId: source.id,
    status: 'pending',
    attempts: existing?.attempts ?? 0,
    lastAttemptAt: existing?.lastAttemptAt,
    processedAt: existing?.processedAt,
    lastError: existing?.lastError,
    candidate: normalizedCandidate,
  };
}

function markCandidateAttempt(
  state: WatchState,
  candidate: Candidate,
  nowIso: string,
): SeenCandidate {
  const normalizedCandidate = canonicalCandidate(candidate);
  const key = candidateStateKey(normalizedCandidate);
  const entry = state.seen[key];
  const next: SeenCandidate = {
    ...entry,
    firstSeenAt: entry?.firstSeenAt ?? nowIso,
    sourceId: entry?.sourceId ?? '',
    status: 'pending',
    attempts: (entry?.attempts ?? 0) + 1,
    lastAttemptAt: nowIso,
    candidate: normalizedCandidate,
  };
  state.seen[key] = next;
  return next;
}

function markCandidateComplete(
  state: WatchState,
  candidate: Candidate,
  status: 'processed' | 'dismissed',
  nowIso: string,
): void {
  const normalizedCandidate = canonicalCandidate(candidate);
  const key = candidateStateKey(normalizedCandidate);
  state.seen[key] = {
    ...state.seen[key],
    status,
    processedAt: nowIso,
    lastError: undefined,
    candidate: normalizedCandidate,
  };
}

function markCandidateFailed(
  state: WatchState,
  candidate: Candidate,
  nowIso: string,
  error: string,
): void {
  const normalizedCandidate = canonicalCandidate(candidate);
  const key = candidateStateKey(normalizedCandidate);
  state.seen[key] = {
    ...state.seen[key],
    status: 'failed',
    processedAt: nowIso,
    lastError: error,
    candidate: normalizedCandidate,
  };
}

function sourceResult(
  sourceId: string,
  status: SourceRunResult['status'],
  checkedAt: string,
  startedAt: number,
  itemCount: number | null,
  candidateCount: number,
  newCandidateCount: number,
  error?: string,
  coverageEligible = true,
): SourceRunResult {
  return {
    sourceId,
    status,
    coverageEligible,
    checkedAt,
    durationMs: Math.max(0, Date.now() - startedAt),
    itemCount,
    candidateCount,
    newCandidateCount,
    error,
  };
}

function rowFailure(
  error: unknown,
  fallbackUrl: string,
): Required<Pick<SourceRunResult, 'failureClass' | 'failedUrl'>> {
  const { cls, url } = classifyFailure(error);
  return {
    failureClass: cls,
    failedUrl: url ?? publicFailureUrl(fallbackUrl) ?? fallbackUrl,
  };
}

/** What one reading of a document source means: a new version, an update review, or nothing. */
interface DocumentReading {
  discovered: Candidate[];
  directDocument: Awaited<ReturnType<typeof extractRetrievedDocument>> | null;
  /** An update review for a tracked record, staged once per new version. */
  staged: { development: Development; review: SourceReview } | null;
  deferSourceSuccess: boolean;
  retractedReviewIds: string[];
}

function readingHeldSince(
  state: WatchState,
  sourceId: string,
  snapshot: SourceSnapshot | undefined,
  isCurrentReading: (hash: string | undefined) => boolean,
): string | undefined {
  const firstSeenByVersion = new Map<number, string>();
  for (const entry of Object.values(state.seen)) {
    if (entry.sourceId !== sourceId) continue;
    const parsed = parseChangeFingerprint(entry.candidate?.changeFingerprint);
    if (!parsed || !isCurrentReading(parsed.contentHash)) continue;
    const earliest = firstSeenByVersion.get(parsed.changeCount);
    if (!earliest || Date.parse(entry.firstSeenAt) < Date.parse(earliest)) {
      firstSeenByVersion.set(parsed.changeCount, entry.firstSeenAt);
    }
  }
  let since = snapshot?.lastChangedAt ?? snapshot?.firstCheckedAt;
  for (
    let version = maximumChangeCountForSource(state, sourceId);
    firstSeenByVersion.has(version);
    version--
  ) {
    const firstSeenAt = firstSeenByVersion.get(version) as string;
    if (!since || Date.parse(firstSeenAt) < Date.parse(since)) {
      since = firstSeenAt;
    }
  }
  return since;
}

function changeReviewsOfReadingSince(
  reviews: readonly SourceReview[],
  source: WatchSource,
  verifiedAt: string,
  isCurrentReading: (hash: string | undefined) => boolean,
): SourceReview[] {
  return reviews.filter(
    (review) =>
      review.status === 'pending_review' &&
      review.createdBy === 'collector' &&
      review.sourceVersionSequence !== undefined &&
      review.linkedDevelopment?.sourceId === source.id &&
      isCurrentReading(review.sourceEvidence.contentHash) &&
      Date.parse(review.discoveredAt) > Date.parse(verifiedAt),
  );
}

function retractTransitionsOfVerifiedReading(
  state: WatchState,
  source: WatchSource,
  verifiedAt: string,
  isCurrentReading: (hash: string | undefined) => boolean,
): void {
  const stagedAfterVerification = (at: string) =>
    Date.parse(at) > Date.parse(verifiedAt);
  let verifiedVersion = state.sourceSnapshots[source.id]?.changeCount ?? 0;
  for (const [key, entry] of Object.entries(state.seen)) {
    if (entry.sourceId !== source.id) continue;
    const parsed = parseChangeFingerprint(entry.candidate?.changeFingerprint);
    if (
      parsed &&
      isCurrentReading(parsed.contentHash) &&
      stagedAfterVerification(entry.firstSeenAt)
    ) {
      delete state.seen[key];
      verifiedVersion = Math.min(verifiedVersion, parsed.changeCount - 1);
    }
  }
  const snapshot = state.sourceSnapshots[source.id];
  if (snapshot) {
    state.sourceSnapshots[source.id] = {
      ...snapshot,
      changeCount: verifiedVersion,
    };
  }
}

/**
 * The highest version above the source's published baseline that the
 * collector already staged for a reading, while a collector review of the
 * source is still pending. `transitionForDocumentHash` compares a reading
 * with the latest version only, so a page that alternates between two
 * readings (#749: the APH inquiry page flips between two fingerprints) would
 * otherwise open a new version, and a new review, on every flip. Returns null
 * when no review is pending, so a reading that returns after an editor
 * published a later version still stages.
 */
function stagedVersionOfReading(
  state: WatchState,
  sourceId: string,
  reviews: readonly SourceReview[],
  isReading: (hash: string) => boolean,
  belowVersion = Number.POSITIVE_INFINITY,
): { contentHash: string; changeCount: number } | null {
  const versioned = reviews.filter(
    (review) =>
      review.linkedDevelopment?.sourceId === sourceId &&
      typeof review.sourceVersionSequence === 'number',
  );
  const baseline = Math.max(
    0,
    ...versioned
      .filter(
        (review) => review.status === 'approved' || review.status === 'published',
      )
      .map((review) => review.sourceVersionSequence as number),
  );
  const reviewPending = versioned.some(
    (review) =>
      review.status === 'pending_review' &&
      review.createdBy === 'collector' &&
      (review.sourceVersionSequence as number) > baseline,
  );
  if (!reviewPending) return null;
  let staged: { contentHash: string; changeCount: number } | null = null;
  for (const entry of Object.values(state.seen)) {
    if (entry.sourceId !== sourceId) continue;
    const parsed = parseChangeFingerprint(entry.candidate?.changeFingerprint);
    if (
      parsed &&
      parsed.changeCount > baseline &&
      parsed.changeCount < belowVersion &&
      isReading(parsed.contentHash) &&
      (!staged || parsed.changeCount > staged.changeCount)
    ) {
      staged = parsed;
    }
  }
  return staged;
}

/**
 * Pending collector reviews replayed from the outbox that re-stage a reading
 * an earlier version of the same source already staged, while another review
 * of the source is pending. Their versions leave `seen`, and the CLI drops
 * them and their developments from the outbox replay.
 */
function retractRestagedReadings(
  state: WatchState,
  sourceId: string,
  reviews: readonly SourceReview[],
  replayedReviewIds: ReadonlySet<string>,
): string[] {
  const retracted: string[] = [];
  for (const review of reviews) {
    const version = review.sourceVersionSequence;
    if (
      !replayedReviewIds.has(review.id) ||
      review.status !== 'pending_review' ||
      review.createdBy !== 'collector' ||
      review.linkedDevelopment?.sourceId !== sourceId ||
      typeof version !== 'number'
    ) {
      continue;
    }
    const ownKeys = Object.entries(state.seen)
      .filter(
        ([, entry]) =>
          entry.sourceId === sourceId &&
          parseChangeFingerprint(entry.candidate?.changeFingerprint)
            ?.changeCount === version,
      )
      .map(([key]) => key);
    const readingHashes = new Set([
      review.sourceEvidence.contentHash,
      ...ownKeys.map(
        (key) =>
          parseChangeFingerprint(state.seen[key].candidate?.changeFingerprint)
            ?.contentHash,
      ),
    ]);
    const others = reviews.filter(
      (other) => other.id !== review.id && !retracted.includes(other.id),
    );
    if (
      stagedVersionOfReading(
        state,
        sourceId,
        others,
        (hash) => readingHashes.has(hash),
        version,
      )
    ) {
      for (const key of ownKeys) delete state.seen[key];
      retracted.push(review.id);
    }
  }
  return retracted;
}

/**
 * Compares a document source's current reading with its snapshot and the
 * tracked record's verified fingerprint, and advances the snapshot and
 * version transitions in `state`.
 */
async function readDocumentSource(
  source: WatchSource,
  sourceRetrieval: RetrievedSource,
  state: WatchState,
  nowIso: string,
  trackedPoliciesByUrl: ReadonlyMap<string, Policy>,
  trackedTimelineEventsByUrl: ReadonlyMap<string, TimelineEvent>,
  reviews: readonly SourceReview[],
  replayedReviewIds: ReadonlySet<string>,
  knownPublishedUrls: ReadonlySet<string>,
  log: (message: string) => void,
): Promise<DocumentReading> {
  let discovered: Candidate[] = [];
  let directDocument: DocumentReading['directDocument'] = null;
  const contentHash = sourceRetrieval.evidence.contentHash;
  if (!contentHash) {
    throw new Error('Document retrieval did not produce a content hash');
  }
  const previous = state.sourceSnapshots[source.id];
  const reading = sourceRetrieval;
  const isCurrentReading = (hash: string | undefined) =>
    matchesRetrievedContent(reading, hash);
  const trackedPolicy = trackedPoliciesByUrl.get(
    sourceUrlIdentity(source.url),
  );
  const trackedTimelineEvent = trackedTimelineEventsByUrl.get(
    sourceUrlIdentity(source.url),
  );
  const trackedRecord = trackedPolicy ?? trackedTimelineEvent;
  const restagedReviewIds = trackedRecord
    ? retractRestagedReadings(state, source.id, reviews, replayedReviewIds)
    : [];
  const liveReviews = restagedReviewIds.length
    ? reviews.filter((review) => !restagedReviewIds.includes(review.id))
    : reviews;
  const isThisReading = (
    hash: string | undefined,
    snapshot: SourceSnapshot | undefined,
  ) =>
    hash === contentHash ||
    (isCurrentReading(hash) &&
      (!snapshot ||
        snapshot.contentHash === hash ||
        snapshot.contentHash === contentHash));
  const latestTransition = latestDocumentTransition(state, source.id);
  const readingHash =
    latestTransition &&
    isThisReading(
      latestTransition.contentHash,
      previous &&
        (previous.changeCount ?? 0) >= latestTransition.changeCount
        ? previous
        : undefined,
    )
      ? latestTransition.contentHash
      : contentHash;
  const canonicalContentHash = trackedPolicy
    ? trackedPolicy.verification.source.contentHash
    : trackedTimelineEvent?.verification.source.contentHash;
  const verifiedAt = trackedRecord?.verification.source.retrievedAt;
  const heldSince = readingHeldSince(
    state,
    source.id,
    previous,
    isCurrentReading,
  );
  const stagedSinceVerified =
    verifiedAt !== undefined &&
    heldSince !== undefined &&
    isCurrentReading(previous?.contentHash) &&
    Date.parse(verifiedAt) >= Date.parse(heldSince)
      ? changeReviewsOfReadingSince(
          liveReviews,
          source,
          verifiedAt,
          isCurrentReading,
        )
      : null;
  const verifiedReading =
    verifiedAt !== undefined &&
    stagedSinceVerified !== null &&
    stagedSinceVerified.every((review) => replayedReviewIds.has(review.id));
  const retractedReviewIds = [
    ...restagedReviewIds,
    ...(verifiedReading
      ? stagedSinceVerified.map((review) => review.id)
      : []),
  ];
  if (verifiedReading) {
    retractTransitionsOfVerifiedReading(
      state,
      source,
      verifiedAt,
      isCurrentReading,
    );
  }
  const canonicalIsCurrent =
    isThisReading(canonicalContentHash, previous) || verifiedReading;
  const adoptedReading =
    trackedRecord &&
    canonicalContentHash &&
    !canonicalIsCurrent
      ? adoptablePublishedReading(
          state,
          source.id,
          readingHash,
          canonicalContentHash,
        )
      : null;
  const reviewReason = trackedRecord
    ? !canonicalContentHash
      ? 'baseline_missing'
      : !canonicalIsCurrent && !adoptedReading
        ? 'changed'
        : hasUnresolvedDocumentTransition(state, source.id) &&
            !adoptedReading
          ? 'baseline_reversion'
          : null
    : null;

  if (adoptedReading) {
    const entry = state.seen[adoptedReading.key];
    state.seen[adoptedReading.key] = {
      ...entry,
      status: 'processed',
      processedAt: entry.processedAt ?? nowIso,
    };
    delete state.seen[adoptedReading.key].lastError;
  }

  if (trackedRecord && reviewReason) {
    let transition = transitionForDocumentHash(
      state,
      source.id,
      readingHash,
    );
    let stagedHash = readingHash;
    const earlier = transition.isNew
      ? stagedVersionOfReading(
          state,
          source.id,
          liveReviews,
          (hash) => hash === readingHash || isCurrentReading(hash),
        )
      : null;
    if (earlier) {
      transition = { changeCount: earlier.changeCount, isNew: false };
      stagedHash = earlier.contentHash;
    }
    if (transition.isNew) {
      supersedeOlderDocumentCandidates(
        state,
        source.id,
        transition.changeCount,
        nowIso,
      );
    }
    const staged = trackedPolicy
      ? buildChangedDocumentReview(
          trackedPolicy,
          source,
          sourceRetrieval.evidence,
          stagedHash,
          transition.changeCount,
          nowIso,
          reviewReason,
        )
      : buildChangedTimelineDocumentReview(
          trackedTimelineEvent as TimelineEvent,
          source,
          sourceRetrieval.evidence,
          stagedHash,
          transition.changeCount,
          nowIso,
          reviewReason,
        );
    const alreadyAwaitingReview =
      !transition.isNew &&
      state.seen[candidateStateKey(staged.candidate)]?.status ===
        'awaiting_review';
    return {
      discovered: [staged.candidate],
      directDocument: null,
      staged: transition.isNew ? staged : null,
      deferSourceSuccess: !alreadyAwaitingReview,
      retractedReviewIds,
    };
  } else if (trackedRecord) {
    const changeCount = maximumChangeCountForSource(
      state,
      source.id,
    );
    state.sourceSnapshots[source.id] = {
      contentHash,
      firstCheckedAt: previous?.firstCheckedAt ?? nowIso,
      lastCheckedAt: nowIso,
      ...(previous?.lastChangedAt
        ? {
            lastChangedAt: verifiedReading
              ? heldSince
              : previous.lastChangedAt,
          }
        : {}),
      ...(previous && !isCurrentReading(previous.contentHash)
        ? { lastChangedAt: nowIso }
        : {}),
      changeCount,
    };
  } else if (!previous) {
    directDocument = await extractRetrievedDocument(
      sourceRetrieval,
      source.url,
      source.name,
    );
    state.sourceSnapshots[source.id] = {
      contentHash,
      firstCheckedAt: nowIso,
      lastCheckedAt: nowIso,
      changeCount: 0,
    };
  } else if (isCurrentReading(previous.contentHash)) {
    state.sourceSnapshots[source.id] = {
      ...previous,
      contentHash,
      lastCheckedAt: nowIso,
    };
  } else {
    const transition = transitionForDocumentHash(
      state,
      source.id,
      contentHash,
    );
    const changeCount = transition.changeCount;
    if (transition.isNew) {
      supersedeOlderDocumentCandidates(
        state,
        source.id,
        changeCount,
        nowIso,
      );
    }
    directDocument = await extractRetrievedDocument(
      sourceRetrieval,
      source.url,
      source.name,
    );
    state.sourceSnapshots[source.id] = {
      ...previous,
      contentHash,
      lastCheckedAt: nowIso,
      lastChangedAt: nowIso,
      changeCount,
    };
    const changed: Candidate = {
      title: directDocument.title,
      url: canonicalizeSourceUrl(source.url),
      text: directDocument.text.slice(0, 600),
      dateHint: directDocument.publishedAt,
      dateHintPrecision: directDocument.publishedAtPrecision,
      changeFingerprint: `${contentHash}:${changeCount}`,
    };
    // An index page keeps listing documents already on the register, so its
    // text scores as AI-relevant whenever any unrelated row changes. The
    // change is news only if it links a document the register lacks,
    // whether or not the fetch could read that document.
    const linkedUrls = [
      ...(sourceRetrieval.evidence.linkedDocuments ?? []).map(
        (doc) => doc.finalUrl ?? doc.url,
      ),
      ...(sourceRetrieval.skippedLinked ?? []).map((doc) => doc.url),
    ];
    if (
      linkedUrls.length > 0 &&
      linkedUrls.every((url) => knownPublishedUrls.has(sourceUrlIdentity(url)))
    ) {
      markPending(state, changed, source, nowIso);
      markCandidateComplete(state, changed, 'dismissed', nowIso);
      log(
        `[collect] ${source.id}: page changed but links only recorded documents; dismissed`,
      );
    } else {
      discovered = [changed];
    }
  }
  return {
    discovered,
    directDocument,
    staged: null,
    deferSourceSuccess: false,
    retractedReviewIds,
  };
}

interface CandidateRun {
  source: WatchSource;
  state: WatchState;
  nowIso: string;
  log: (message: string) => void;
  ladder: ReturnType<typeof retrievalLadder>;
  noteSkipped: (skipped: readonly SkippedLinked[] | undefined) => void;
  trackedChangeTarget: (candidate: Candidate) => TrackedChangeTarget | undefined;
  sourceRetrieval: RetrievedSource | null;
  directDocument: Awaited<ReturnType<typeof extractRetrievedDocument>> | null;
  modelScoresById: Map<string, number> | null;
  developments: Development[];
  reviewCandidates: SourceReview[];
  knownHeadlineKeys: Set<string>;
  knownPublishedUrls: Set<string>;
  existingReviewsById: Map<string, SourceReview>;
  existingDevelopmentsById: Map<string, Development>;
  minScoreForDevelopment: number;
  minScoreForReview: number;
  candidateCount: number;
  newCandidateCount: number;
  candidateFailureCount: number;
  failure: ReturnType<typeof rowFailure> | null;
}

async function processCandidate(
  candidate: Candidate,
  run: CandidateRun,
): Promise<void> {
  const {
    source,
    state,
    nowIso,
    log,
    ladder,
    noteSkipped,
    trackedChangeTarget,
    sourceRetrieval,
    directDocument,
    modelScoresById,
    developments,
    reviewCandidates,
    knownHeadlineKeys,
    knownPublishedUrls,
    existingReviewsById,
    existingDevelopmentsById,
    minScoreForDevelopment,
    minScoreForReview,
  } = run;
  const headlineKey = candidateHeadlineKey(candidate, nowIso);
  if (headlineKey && knownHeadlineKeys.has(headlineKey)) {
    markCandidateComplete(state, candidate, 'dismissed', nowIso);
    return;
  }
  const attempted = markCandidateAttempt(state, candidate, nowIso);

  let pageRetrieval: RetrievedSource;
  let document: Awaited<ReturnType<typeof extractRetrievedDocument>>;
  const changeTarget = trackedChangeTarget(candidate);
  const existingPolicy =
    changeTarget?.kind === 'policy' ? changeTarget.record : undefined;
  const existingTimelineEvent =
    changeTarget?.kind === 'timeline_event'
      ? changeTarget.record
      : undefined;
  try {
    pageRetrieval =
      source.kind === 'document' &&
      sourceUrlsEqual(candidate.url, source.url)
        ? sourceRetrieval ?? (await ladder.index()).retrieval
        : await ladder.page(candidate.url);
    noteSkipped(pageRetrieval.skippedLinked);
    const expectedVersion = parseChangeFingerprint(
      candidate.changeFingerprint,
    );
    if (source.kind === 'document' && expectedVersion) {
      const actualHash = pageRetrieval.evidence.contentHash;
      if (
        !matchesRetrievedContent(pageRetrieval, expectedVersion.contentHash)
      ) {
        const transition = actualHash
          ? transitionForDocumentHash(
              state,
              source.id,
              actualHash,
            )
          : null;
        if (
          existingPolicy &&
          actualHash &&
          transition?.isNew
        ) {
          supersedeOlderDocumentCandidates(
            state,
            source.id,
            transition.changeCount,
            nowIso,
          );
          const staged = buildChangedDocumentReview(
            existingPolicy,
            source,
            pageRetrieval.evidence,
            actualHash,
            transition.changeCount,
            nowIso,
            changeDetectionReason(existingPolicy, pageRetrieval),
          );
          markPending(state, staged.candidate, source, nowIso);
          upsertDevelopmentResult(
            developments,
            staged.development,
          );
          upsertReviewResult(reviewCandidates, staged.review);
          run.candidateCount++;
          run.newCandidateCount++;
        }
        throw new SourceFetchError(
          'Document content changed before the pending version could be processed',
          { retryable: true },
        );
      }
    }
    document =
      source.kind === 'document' &&
      sourceUrlsEqual(candidate.url, source.url) &&
      directDocument
        ? directDocument
        : await extractRetrievedDocument(
            pageRetrieval,
            candidate.url,
            candidate.title,
          );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);
    const key = candidateStateKey(candidate);
    if (state.seen[key]?.status === 'dismissed') {
      log(
        `[collect] ${source.id}: superseded ${candidate.url} (${message})`,
      );
      return;
    }
    if (error instanceof DecidedBlockError) {
      noteSkipped([{ url: candidate.url, because: 'decided_block', decidedBy: error.decidedBy }]);
      markCandidateFailed(state, candidate, nowIso, message);
      log(`[collect] ${source.id}: skipped ${candidate.url} (${message})`);
      return;
    }
    if (isDeferredByGate(error)) {
      state.seen[key] = {
        ...attempted,
        attempts: (attempted.attempts ?? 1) - 1,
        lastError: message,
      };
      log(`[collect] ${source.id}: deferred ${candidate.url} (${message})`);
      return;
    }
    run.candidateFailureCount++;
    run.failure ??= rowFailure(error, candidate.url);
    const terminal =
      (error instanceof SourceFetchError && !error.retryable) ||
      (attempted.attempts ?? 0) >= MAX_CANDIDATE_ATTEMPTS;
    if (terminal) {
      markCandidateFailed(state, candidate, nowIso, message);
      log(`[collect] ${source.id}: failed ${candidate.url} (${message})`);
    } else {
      state.seen[key] = {
        ...state.seen[key],
        status: 'pending',
        lastError: message,
        candidate,
      };
      log(`[collect] ${source.id}: pending ${candidate.url} (${message})`);
    }
    return;
  }

  // A register search row names and dates the instrument or bill; its
  // page's first heading is the site banner.
  const fromRegister = isRegisterSearch(source.kind);
  const enrichedCandidate: Candidate = {
    ...candidate,
    title:
      existingPolicy?.title ||
      existingTimelineEvent?.title ||
      (fromRegister ? candidate.title : document.title) ||
      candidate.title,
    text: document.text.slice(0, 600) || candidate.text,
    dateHint: fromRegister
      ? candidate.dateHint
      : (document.publishedAt ?? candidate.dateHint),
    dateHintPrecision: fromRegister
      ? candidate.dateHintPrecision
      : (document.publishedAtPrecision ?? candidate.dateHintPrecision),
  };
  state.seen[candidateStateKey(candidate)].candidate = enrichedCandidate;
  if (source.kind === 'document' && changeTarget) {
    const contentHash = pageRetrieval.evidence.contentHash;
    const parsedFingerprint = parseChangeFingerprint(
      candidate.changeFingerprint,
    );
    if (!contentHash || !parsedFingerprint) {
      throw new Error(
        'Changed document did not retain a valid fingerprint',
      );
    }
    const previous = state.sourceSnapshots[source.id];
    state.sourceSnapshots[source.id] = {
      contentHash,
      firstCheckedAt: previous?.firstCheckedAt ?? nowIso,
      lastCheckedAt: nowIso,
      lastChangedAt: nowIso,
      changeCount: parsedFingerprint.changeCount,
    };
    state.lastCheckedBySource[source.id] = nowIso;
  }

  const classification: Classification = changeTarget
    ? changeDetectionClassification(
        changeTarget,
        changeDetectionReason(changeTarget.record, pageRetrieval),
      )
    : isRegisterSearch(source.kind)
      ? modelScoresById?.has(candidateStateKey(candidate))
        ? classificationFromScore(
            modelScoresById.get(candidateStateKey(candidate)),
            enrichedCandidate,
          )
        : classifyBySearchMatch(candidate)
      : source.bodyRelevance
        ? classifyByBodyMentions(
            enrichedCandidate,
            document.text,
            source.bodyRelevance.minAiMentions,
          )
        : modelScoresById
          ? classificationFromScore(
              modelScoresById.get(candidateStateKey(candidate)),
              enrichedCandidate,
            )
          : heuristicClassification(enrichedCandidate);
  if (
    !classification.isRelevant ||
    classification.relevanceScore < minScoreForDevelopment
  ) {
    markCandidateComplete(state, enrichedCandidate, 'dismissed', nowIso);
    return;
  }

  let development = buildDevelopment(
    enrichedCandidate,
    source,
    classification,
    pageRetrieval.evidence,
    nowIso,
  );
  const priorReview = existingReviewsById.get(
    `source-review-${development.id}`,
  );
  development = retainFirstDiscovery(
    development,
    existingDevelopmentsById.get(development.id) ??
      priorReview?.linkedDevelopment,
  );
  upsertDevelopmentResult(developments, development);
  knownPublishedUrls.add(sourceUrlIdentity(development.url));
  if (headlineKey) knownHeadlineKeys.add(headlineKey);
  markCandidateComplete(state, enrichedCandidate, 'processed', nowIso);

  if (qualifiesForReview(classification, minScoreForReview)) {
    const parsedFingerprint = parseChangeFingerprint(
      enrichedCandidate.changeFingerprint,
    );
    let review = existingTimelineEvent && parsedFingerprint
      ? {
          ...buildChangedTimelineDocumentReview(
            existingTimelineEvent,
            source,
            pageRetrieval.evidence,
            parsedFingerprint.contentHash,
            parsedFingerprint.changeCount,
            nowIso,
            changeDetectionReason(existingTimelineEvent, pageRetrieval),
          ).review,
          sourceEvidence: sourceEvidence(
            pageRetrieval.evidence,
            enrichedCandidate,
          ),
          linkedDevelopment: development,
        }
      : buildReviewCandidate(
          development,
          enrichedCandidate,
          source,
          classification,
          pageRetrieval.evidence,
          nowIso,
          existingPolicy,
        );
    const existingReview = existingReviewsById.get(review.id);
    if (
      existingReview &&
      existingReview.sourceVersionSequence ===
        review.sourceVersionSequence &&
      matchesRetrievedContent(
        pageRetrieval,
        existingReview.sourceEvidence.contentHash,
      )
    ) {
      review = {
        ...review,
        discoveredAt: existingReview.discoveredAt,
        linkedDevelopment: review.linkedDevelopment
          ? retainFirstDiscovery(
              review.linkedDevelopment,
              existingReview.linkedDevelopment,
            )
          : review.linkedDevelopment,
      };
    }
    upsertReviewResult(reviewCandidates, review);
  }
}

interface SourceRun {
  state: WatchState;
  now: Date;
  nowIso: string;
  log: (message: string) => void;
  gate: HostGate;
  fetchImpl: CollectOptions['fetchImpl'];
  browserFetchImpl: CollectOptions['browserFetchImpl'];
  scoreRelevance: CollectOptions['scoreRelevance'];
  force: CollectOptions['force'];
  maxItemsPerSource: number;
  minScoreForDevelopment: number;
  minScoreForReview: number;
  sourceReviews: readonly SourceReview[];
  replayedReviewIds: ReadonlySet<string>;
  trackedPoliciesByUrl: ReadonlyMap<string, Policy>;
  trackedTimelineEventsByUrl: ReadonlyMap<string, TimelineEvent>;
  trackedChangeTarget: CandidateRun['trackedChangeTarget'];
  knownPublishedUrls: Set<string>;
  knownHeadlineKeys: Set<string>;
  existingDevelopmentsById: Map<string, Development>;
  existingReviewsById: Map<string, SourceReview>;
  developments: Development[];
  reviewCandidates: SourceReview[];
  retractedReviewIds: string[];
  errors: string[];
}

async function collectSource(
  source: WatchSource,
  sourceRun: SourceRun,
): Promise<SourceRunResult> {
  const {
    state,
    now,
    nowIso,
    log,
    gate,
    fetchImpl,
    browserFetchImpl,
    scoreRelevance,
    force,
    maxItemsPerSource,
    minScoreForDevelopment,
    minScoreForReview,
    sourceReviews,
    replayedReviewIds,
    trackedPoliciesByUrl,
    trackedTimelineEventsByUrl,
    trackedChangeTarget,
    knownPublishedUrls,
    knownHeadlineKeys,
    existingDevelopmentsById,
    existingReviewsById,
    developments,
    reviewCandidates,
    retractedReviewIds,
    errors,
  } = sourceRun;
  const startedAt = Date.now();
  const identityState = identityExceptionState(source, now);
  const ladder = retrievalLadder({
    source,
    now,
    gate,
    fetchImpl,
    browserFetchImpl,
    log,
  });
  let pending = pendingCandidatesForSource(state, source.id);
  for (const candidate of pending) {
    if (!isAllowedSourceHost(candidate.url)) {
      delete state.seen[candidateStateKey(candidate)];
      log(
        `[collect] ${source.id}: discarded unsafe pending URL ${candidate.url}`,
      );
    }
  }
  pending = pending.filter((candidate) =>
    isAllowedSourceHost(candidate.url),
  );
  const due = force || isSourceDue(source, state, now);

  if (!due && pending.length === 0) {
    log(`[collect] ${source.id}: not due yet, skipping`);
    return sourceResult(
      source.id,
      'skipped',
      nowIso,
      startedAt,
      null,
      0,
      0,
      undefined,
      false,
    );
  }

  let sourceRetrieval: RetrievedSource | null = null;
  let directDocument:
    | Awaited<ReturnType<typeof extractRetrievedDocument>>
    | null = null;
  let discovered: Candidate[] = [];
  let itemCount: number | null = null;
  let candidateCount = 0;
  let newCandidateCount = 0;
  let deferSourceSuccess = false;
  const sourceErrors: string[] = [];
  let failure: ReturnType<typeof rowFailure> | null = null;
  const skippedLinked = new Map<string, SkippedLinked>();
  const noteSkipped = (skipped: readonly SkippedLinked[] | undefined) => {
    for (const entry of skipped ?? []) {
      const url = publicFailureUrl(entry.url);
      if (url) skippedLinked.set(url, { ...entry, url });
    }
  };

  const exceptionUntil = source.identityException?.until;
  if (identityState === 'active') {
    log(
      `[collect] ${source.id}: identity exception until ${exceptionUntil}; presenting a plain browser user agent (E24)`,
    );
  } else if (identityState === 'expired') {
    log(
      `[collect] ${source.id}: identity exception expired on ${exceptionUntil}; presenting the declared Policai identity`,
    );
  }


  if (due) {
    try {
      const indexAttempt = await ladder.index();
      sourceRetrieval = indexAttempt.retrieval;
      noteSkipped(sourceRetrieval.skippedLinked);
      const indexExtraction = indexAttempt.extracted;
      if (source.kind === 'document') {
        itemCount = 1;
        const reading = await readDocumentSource(
          source,
          sourceRetrieval,
          state,
          nowIso,
          trackedPoliciesByUrl,
          trackedTimelineEventsByUrl,
          sourceReviews,
          replayedReviewIds,
          knownPublishedUrls,
          log,
        );
        retractedReviewIds.push(...reading.retractedReviewIds);
        discovered = reading.discovered;
        directDocument = reading.directDocument;
        deferSourceSuccess = reading.deferSourceSuccess;
        if (reading.staged) {
          developments.push(reading.staged.development);
          reviewCandidates.push(reading.staged.review);
        }
      } else {
        if (!indexExtraction) {
          throw new Error('Index source retrieval produced no extraction');
        }
        itemCount = indexExtraction.itemCount;
        const minimumItemCount =
          source.minimumItemCount ?? (indexExtraction.feedValid ? 0 : 1);
        if (itemCount < minimumItemCount) {
          throw new Error(
            minimumItemCount === 1
              ? 'Source returned no usable index or feed items'
              : `Source returned ${itemCount} usable items; at least ${minimumItemCount} are required`,
          );
        }
        discovered = indexExtraction.candidates;
      }

      const unsafeCandidateCount = discovered.filter(
        (candidate) => !isAllowedSourceHost(candidate.url),
      ).length;
      if (unsafeCandidateCount > 0) {
        log(
          `[collect] ${source.id}: ignored ${unsafeCandidateCount} candidate URL${unsafeCandidateCount === 1 ? '' : 's'} outside the official-source allow-list`,
        );
      }
      discovered = discovered.filter((candidate) =>
        isAllowedSourceHost(candidate.url),
      );
      candidateCount = discovered.length;
      if (source.kind === 'document') {
        const terminalDocumentFailures = discovered.filter(
          (candidate) =>
            state.seen[candidateStateKey(candidate)]?.status === 'failed',
        );
        if (terminalDocumentFailures.length > 0) {
          const message = `${source.id}: ${terminalDocumentFailures.length} document version${terminalDocumentFailures.length === 1 ? '' : 's'} remain unreadable after retry exhaustion; manual review is required`;
          sourceErrors.push(message);
          errors.push(message);
          deferSourceSuccess = true;
          const [firstFailure] = terminalDocumentFailures;
          failure ??= rowFailure(
            state.seen[candidateStateKey(firstFailure)]?.lastError,
            firstFailure.url,
          );
          log(`[collect] FAILED ${message}`);
        }
      }
      const fresh = discovered
        .filter((candidate) => {
          const key = candidateStateKey(candidate);
          return (
            !isTrackedCandidate(candidate, knownPublishedUrls) &&
            !knownHeadlineKeys.has(candidateHeadlineKey(candidate, nowIso) ?? '') &&
            !state.seen[key]
          );
        });

      const seeding =
        source.admittedAt !== undefined &&
        source.kind !== 'document' &&
        !state.lastCheckedBySource[source.id];
      for (const candidate of fresh) {
        markPending(state, candidate, source, nowIso);
        if (seeding) {
          markCandidateComplete(state, candidate, 'processed', nowIso);
        } else {
          newCandidateCount++;
        }
      }
      if (seeding && fresh.length > 0) {
        log(
          `[collect] ${source.id}: first check; seeded ${fresh.length} current item${fresh.length === 1 ? '' : 's'} as seen without developments: ${fresh.map((candidate) => candidate.url).join(', ')}`,
        );
      }
      discovered = seeding ? [] : fresh;
      if (!deferSourceSuccess && sourceErrors.length === 0) {
        state.lastCheckedBySource[source.id] = nowIso;
      }
    } catch (error) {
      const message = `${source.id}: ${
        error instanceof Error ? error.message : String(error)
      }`;
      sourceErrors.push(message);
      errors.push(message);
      failure ??= rowFailure(error, source.url);
      log(`[collect] FAILED ${message}`);
    }
  }

  for (const candidate of pending) {
    if (
      isTrackedCandidate(candidate, knownPublishedUrls) ||
      knownHeadlineKeys.has(candidateHeadlineKey(candidate, nowIso) ?? '')
    ) {
      markCandidateComplete(state, candidate, 'dismissed', nowIso);
    }
  }
  const candidates = selectCandidatesForRun(
    pending.filter(
      (candidate) =>
        state.seen[candidateStateKey(candidate)]?.status === 'pending' &&
        !isTrackedCandidate(candidate, knownPublishedUrls) &&
        !knownHeadlineKeys.has(candidateHeadlineKey(candidate, nowIso) ?? ''),
    ),
    discovered,
    maxItemsPerSource,
  );
  log(
    `[collect] ${source.id}: ${candidateCount} candidates, ${newCandidateCount} new, ${pending.length} pending`,
  );

  const scoredCandidates = candidates.filter(
    (candidate) => !trackedChangeTarget(candidate),
  );
  const modelScoresById: Map<string, number> | null =
    scoreRelevance && !source.bodyRelevance
      ? await scoreRelevance(
          scoredCandidates.map((candidate) => ({
            id: candidateStateKey(candidate),
            title: candidate.title,
            text: candidate.text,
            sourceName: source.name,
          })),
        )
      : null;
  for (const candidate of modelScoresById ? scoredCandidates : []) {
    const score = modelScoresById?.get(candidateStateKey(candidate));
    if (score !== undefined) {
      log(`[collect] ${source.id}: model score ${score.toFixed(2)} for "${candidate.title}"`);
    }
  }

  const run: CandidateRun = {
    source,
    state,
    nowIso,
    log,
    ladder,
    noteSkipped,
    trackedChangeTarget,
    sourceRetrieval,
    directDocument,
    modelScoresById,
    developments,
    reviewCandidates,
    knownHeadlineKeys,
    knownPublishedUrls,
    existingReviewsById,
    existingDevelopmentsById,
    minScoreForDevelopment,
    minScoreForReview,
    candidateCount,
    newCandidateCount,
    candidateFailureCount: 0,
    failure,
  };
  for (const candidate of candidates) {
    await processCandidate(candidate, run);
  }

  if (run.candidateFailureCount > 0) {
    const message = `${source.id}: ${run.candidateFailureCount} candidate retrieval failure${
      run.candidateFailureCount === 1 ? '' : 's'
    }`;
    sourceErrors.push(message);
    errors.push(message);
  }
  return {
    ...sourceResult(
      source.id,
      sourceErrors.length > 0 ? 'error' : 'success',
      nowIso,
      startedAt,
      itemCount,
      run.candidateCount,
      run.newCandidateCount,
      sourceErrors.length > 0 ? sourceErrors.join('; ') : undefined,
      due,
    ),
    ...(identityState === 'none' ? {} : { identityException: identityState }),
    ...(run.failure ?? {}),
    ...(skippedLinked.size > 0 ? { skippedLinked: [...skippedLinked.values()] } : {}),
  };
}

/**
 * Run one collection pass over the watch sources.
 *
 * Pure with respect to disk I/O: callers provide state and persist the result.
 * Retryable candidate failures are bounded. Permanent or exhausted failures
 * remain in watch state for auditability but do not consume future run slots.
 */
export async function collect(options: CollectOptions): Promise<CollectResult> {
  const sources = options.sources ?? getAutomaticSources();
  const catalogSources = options.catalogSources ?? WATCH_SOURCES;
  const fetchImpl = options.fetchImpl;
  const now = options.now ? options.now() : new Date();
  const nowIso = now.toISOString();
  const log = options.logger ?? (() => {});
  const maxItemsPerSource =
    options.maxItemsPerSource ?? DEFAULT_MAX_ITEMS_PER_SOURCE;
  const minScoreForDevelopment =
    options.minScoreForDevelopment ?? DEFAULT_MIN_SCORE_FOR_DEVELOPMENT;
  const minScoreForReview =
    options.minScoreForReview ?? DEFAULT_MIN_SCORE_FOR_REVIEW;
  const minHealthySourceRate =
    options.minHealthySourceRate ?? DEFAULT_MIN_HEALTHY_SOURCE_RATE;
  const scoreRelevance = options.scoreRelevance;

  const state: WatchState = {
    seen: { ...options.state.seen },
    lastCheckedBySource: { ...options.state.lastCheckedBySource },
    sourceSnapshots: { ...(options.state.sourceSnapshots ?? {}) },
    hosts: { ...(options.state.hosts ?? {}) },
    sourceHealth: { ...(options.state.sourceHealth ?? {}) },
  };
  const gate = options.hostGate;
  recoverPersistedDocumentTransitions(
    state,
    options.sourceReviews ?? [],
    catalogSources,
  );
  const trackedPoliciesByUrl = recordsByIdentityUrl(
    options.trackedPolicies ?? [],
  );
  const trackedTimelineEventsByUrl = recordsByIdentityUrl(
    options.trackedTimelineEvents ?? [],
  );
  const trackedChangeTarget = (
    candidate: Candidate,
  ): TrackedChangeTarget | undefined => {
    if (!candidate.changeFingerprint) return undefined;
    const identity = sourceUrlIdentity(candidate.url);
    const policy = trackedPoliciesByUrl.get(identity);
    if (policy) return { kind: 'policy', record: policy };
    const event = trackedTimelineEventsByUrl.get(identity);
    return event ? { kind: 'timeline_event', record: event } : undefined;
  };
  const knownPublishedUrls = new Set([
    ...options.existingDevelopments.map((development) =>
      sourceUrlIdentity(development.url),
    ),
    ...(options.trackedUrls ?? []).map(sourceUrlIdentity),
    ...trackedPoliciesByUrl.keys(),
    ...trackedTimelineEventsByUrl.keys(),
    ...trackedFrlPages(options.trackedPolicies ?? []).map(sourceUrlIdentity),
  ]);
  const knownHeadlineKeys = new Set(
    options.existingDevelopments
      .map((development) =>
        headlineMonthKey(
          development.title,
          development.publishedAt,
          development.detectedAt,
        ),
      )
      .filter((value): value is string => Boolean(value)),
  );
  const existingDevelopmentsById = new Map(
    options.existingDevelopments.map((development) => [
      development.id,
      development,
    ]),
  );
  const existingReviewsById = new Map(
    (options.sourceReviews ?? []).map((review) => [review.id, review]),
  );

  const developments: Development[] = [];
  const reviewCandidates: SourceReview[] = [];
  const retractedReviewIds: string[] = [];
  const replayedReviewIds = new Set(options.replayedReviewIds ?? []);
  const errors: string[] = [];
  const sourceResults: SourceRunResult[] = [];

  const sourceRun: SourceRun = {
    state,
    now,
    nowIso,
    log,
    gate,
    fetchImpl,
    browserFetchImpl: options.browserFetchImpl,
    scoreRelevance,
    force: options.force,
    maxItemsPerSource,
    minScoreForDevelopment,
    minScoreForReview,
    sourceReviews: options.sourceReviews ?? [],
    replayedReviewIds,
    trackedPoliciesByUrl,
    trackedTimelineEventsByUrl,
    trackedChangeTarget,
    knownPublishedUrls,
    knownHeadlineKeys,
    existingDevelopmentsById,
    existingReviewsById,
    developments,
    reviewCandidates,
    retractedReviewIds,
    errors,
  };
  for (const source of sources) {
    await options.recycleBrowser?.();
    sourceResults.push(await collectSource(source, sourceRun));
  }

  state.hosts = gate.hosts();
  state.sourceHealth = advanceSourceHealth(state.sourceHealth, sourceResults);
  const waits = Object.entries(gate.waited());
  const waitedMs = waits.reduce((sum, [, ms]) => sum + ms, 0);
  const slowest = waits.sort(([, a], [, b]) => b - a)[0];
  log(
    `[collect] host gate: waited ${waitedMs} ms across ${waits.length} host${waits.length === 1 ? '' : 's'}` +
      (slowest ? ` (most on ${slowest[0]}: ${slowest[1]} ms)` : ''),
  );
  const robotsUnreachable = Object.entries(state.hosts)
    .filter(([, record]) => record.robotsUnreachableRuns > 0)
    .map(([host]) => host);
  if (robotsUnreachable.length > 0) {
    log(
      `[collect] host gate: robots.txt unreachable on last attempt for ${robotsUnreachable.length} host${robotsUnreachable.length === 1 ? '' : 's'} (${robotsUnreachable.join(', ')}); cached rules kept, otherwise allowed`,
    );
  }
  const robotsUnverified = robotsUnverifiedHosts(state.hosts);
  if (robotsUnverified.length > 0) {
    log(`[collect] robots unverified: ${robotsUnverified.join(', ')}`);
  }

  const runHealth = collectionRunHealth(
    sourceResults,
    sources,
    minHealthySourceRate,
  );
  const checkedSources = sourceResults
    .filter((result) => result.status !== 'skipped')
    .map((result) => result.sourceId);
  const previousMeta = options.previousMeta;
  const meta: CollectionMeta = {
    lastCollectedAt: nowIso,
    lastHealthyAt:
      runHealth.status === 'healthy'
        ? nowIso
        : previousMeta?.lastHealthyAt ?? null,
    lastUsableAt:
      runHealth.status !== 'failed'
        ? nowIso
        : previousMeta?.lastUsableAt ?? null,
    lastReviewedAt: previousMeta?.lastReviewedAt ?? null,
    collector: {
      runCount: (previousMeta?.collector.runCount ?? 0) + 1,
      lastRunSources: checkedSources,
      lastRunErrors: errors,
      health: runHealth.status,
      dueSourceCount: runHealth.dueSourceCount,
      successfulSourceCount: runHealth.successfulSourceCount,
      failedSourceCount: runHealth.failedSourceCount,
      skippedSourceCount: runHealth.skippedSourceCount,
      successRate: Number(runHealth.successRate.toFixed(3)),
      automaticSourceCount: catalogSources.filter(
        (source) => source.enabled && source.automation === 'automatic',
      ).length,
      manualSourceCount: catalogSources.filter(
        (source) => source.enabled && source.automation !== 'automatic',
      ).length,
      sourceResults,
      ...(robotsUnverified.length > 0 ? { robotsUnverified } : {}),
    },
  };

  return {
    developments,
    reviewCandidates,
    state,
    meta,
    errors,
    retractedReviewIds,
  };
}
