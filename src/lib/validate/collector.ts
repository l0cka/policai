import {
  DATE_PRECISIONS,
  MANUAL_SOURCE_REVIEW_STATUSES,
  type SourceMonitoringState,
} from '@/types';
import type { WatchState } from '@/lib/pipeline/collect';
import {
  isHostKey,
  isRobotsRuleList,
  isStoredSitemapList,
} from '@/lib/pipeline/host-gate';
import { hostOf } from '@/lib/pipeline/host';
import { refusedHosts, type WatchSource } from '@/lib/pipeline/sources';
import { isFailureClass } from '@/lib/pipeline/failure';
import { identityExceptionState } from '@/lib/pipeline/identity';
import { VERIFICATION_CLOCK_SKEW_TOLERANCE_MS } from '@/lib/verification';
import {
  canonicalizeSourceUrl,
  isAllowedSourceHost,
  parseSourceUrl,
  sourceUrlIdentity,
  sourceUrlsEqual,
} from '@/lib/source-url';
import {
  SHA256,
  isCalendarDateString,
  isNonEmptyString,
  isOneOf,
  isRecord,
  isTimestampString,
  type ValidationReport,
} from './primitives';
import { validateCanonicalSourceUrl } from './verification';

export function validateWatchState(state: WatchState): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const [url, entry] of Object.entries(state.seen)) {
    const label = `watchState:${url}`;
    if (!isAllowedSourceHost(url))
      errors.push(`${label}: URL is not an allowed official source`);
    if (!isTimestampString(entry.firstSeenAt))
      errors.push(`${label}: invalid firstSeenAt`);
    if (
      entry.status &&
      !isOneOf(
        [
          'pending',
          'awaiting_review',
          'approved',
          'processed',
          'dismissed',
          'failed',
        ],
        entry.status,
      )
    )
      errors.push(`${label}: invalid status`);
    if (
      (entry.status === 'pending' ||
        entry.status === 'awaiting_review' ||
        entry.status === 'approved') &&
      !entry.candidate
    )
      errors.push(`${label}: unresolved entry requires candidate details`);
    if (entry.status === 'failed' && !isNonEmptyString(entry.lastError))
      errors.push(`${label}: failed entry requires lastError`);
    if (entry.attempts !== undefined && (!Number.isInteger(entry.attempts) || entry.attempts < 0))
      errors.push(`${label}: invalid attempts`);
    if (entry.candidate) {
      validateCanonicalSourceUrl(
        `${label}: candidate URL`,
        entry.candidate.url,
        errors,
      );
      const expectedKey = parseSourceUrl(
        canonicalizeSourceUrl(entry.candidate.url),
      );
      if (entry.candidate.changeFingerprint) {
        expectedKey.hash = `policai-change=${entry.candidate.changeFingerprint}`;
      }
      if (expectedKey.toString() !== url) {
        errors.push(`${label}: state key must match the canonical candidate URL`);
      }
    }
  }

  for (const [sourceId, checkedAt] of Object.entries(
    state.lastCheckedBySource,
  )) {
    if (!isNonEmptyString(sourceId) || !isTimestampString(checkedAt))
      errors.push(`watchState:lastCheckedBySource:${sourceId}: invalid value`);
  }

  for (const [host, record] of Object.entries(state.hosts ?? {})) {
    const label = `watchState:hosts:${host}`;
    if (!isHostKey(host)) errors.push(`${label}: invalid host`);
    if (!isTimestampString(record.seenAt)) errors.push(`${label}: invalid seenAt`);
    const robots = record.robots;
    if (robots !== null) {
      if (!isTimestampString(robots.fetchedAt)) errors.push(`${label}: invalid robots.fetchedAt`);
      if (!isOneOf(['parsed', 'absent', 'unreachable'], robots.status))
        errors.push(`${label}: invalid robots.status`);
      for (const field of ['allow', 'disallow'] as const) {
        if (!isRobotsRuleList(robots[field])) errors.push(`${label}: invalid robots.${field}`);
      }
      if (
        robots.crawlDelaySec !== null &&
        !(typeof robots.crawlDelaySec === 'number' && Number.isFinite(robots.crawlDelaySec) && robots.crawlDelaySec >= 0)
      )
        errors.push(`${label}: invalid robots.crawlDelaySec`);
      if (!isStoredSitemapList(robots.sitemaps)) errors.push(`${label}: invalid robots.sitemaps`);
    }
    if (record.backoffUntil !== null && !isTimestampString(record.backoffUntil))
      errors.push(`${label}: invalid backoffUntil`);
    if (record.backoffStatus !== null && record.backoffStatus !== 429 && record.backoffStatus !== 503)
      errors.push(`${label}: invalid backoffStatus`);
    if (!Number.isInteger(record.backoffCount) || record.backoffCount < 0)
      errors.push(`${label}: invalid backoffCount`);
    if (!Number.isInteger(record.robotsUnreachableRuns) || record.robotsUnreachableRuns < 0)
      errors.push(`${label}: invalid robotsUnreachableRuns`);
  }

  for (const [sourceId, record] of Object.entries(state.sourceHealth ?? {})) {
    const label = `watchState:sourceHealth:${sourceId}`;
    if (!isNonEmptyString(sourceId)) errors.push(`${label}: empty source id`);
    if (record.lastSuccessAt !== null && !isTimestampString(record.lastSuccessAt))
      errors.push(`${label}: invalid lastSuccessAt`);
    if (!Number.isInteger(record.consecutiveFailures) || record.consecutiveFailures < 0)
      errors.push(`${label}: invalid consecutiveFailures`);
    const failing = record.consecutiveFailures > 0;
    if (failing ? !isTimestampString(record.firstFailureAt) : record.firstFailureAt !== null)
      errors.push(`${label}: firstFailureAt must be set exactly while failing`);
    if (failing ? !isFailureClass(record.lastFailureClass) : record.lastFailureClass !== null)
      errors.push(`${label}: lastFailureClass must be set exactly while failing`);
    if (
      failing &&
      isTimestampString(record.lastSuccessAt) &&
      isTimestampString(record.firstFailureAt) &&
      Date.parse(record.lastSuccessAt) >= Date.parse(record.firstFailureAt)
    )
      errors.push(`${label}: lastSuccessAt must precede firstFailureAt`);
  }

  for (const [sourceId, snapshot] of Object.entries(state.sourceSnapshots)) {
    if (!SHA256.test(snapshot.contentHash))
      errors.push(`watchState:sourceSnapshots:${sourceId}: invalid contentHash`);
    if (!isTimestampString(snapshot.firstCheckedAt))
      errors.push(`watchState:sourceSnapshots:${sourceId}: invalid firstCheckedAt`);
    if (!isTimestampString(snapshot.lastCheckedAt))
      errors.push(`watchState:sourceSnapshots:${sourceId}: invalid lastCheckedAt`);
    if (
      snapshot.changeCount !== undefined &&
      (!Number.isInteger(snapshot.changeCount) || snapshot.changeCount < 0)
    ) {
      errors.push(`watchState:sourceSnapshots:${sourceId}: invalid changeCount`);
    }
  }

  return { errors, warnings };
}

export function validateWatchSources(
  sources: WatchSource[],
  now: Date = new Date(),
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  const sourceUrls = new Map<string, string>();

  sources.forEach((source) => {
    const label = `watchSources:${source.id}`;
    if (!isNonEmptyString(source.id)) errors.push(`${label}: missing id`);
    else if (ids.has(source.id)) errors.push(`${label}: duplicate id`);
    else ids.add(source.id);
    if (!isAllowedSourceHost(source.url))
      errors.push(`${label}: URL is not an allowed official source`);
    else {
      validateCanonicalSourceUrl(label, source.url, errors);
      const sourceIdentity = sourceUrlIdentity(source.url);
      const existing = sourceUrls.get(sourceIdentity);
      if (existing) {
        errors.push(`${label}: duplicate source URL (also on ${existing})`);
      } else {
        sourceUrls.set(sourceIdentity, label);
      }
    }
    if (!isOneOf(['html-index', 'rss', 'document', 'frl-search', 'sa-salt-search', 'vic-bill-search', 'bill-list'], source.kind))
      errors.push(`${label}: invalid kind`);
    if ((source.kind === 'bill-list') !== isOneOf(['nt', 'qld', 'wa', 'nsw'], source.billList))
      errors.push(`${label}: billList names the reader of a bill-list source, and only of one`);
    if (!isOneOf(['daily', 'weekly'], source.schedule))
      errors.push(`${label}: invalid schedule`);
    validateAutomation(label, source.automation, now, errors);
    if (source.admittedAt !== undefined && !isCalendarDateString(source.admittedAt))
      errors.push(`${label}: admittedAt must be YYYY-MM-DD`);
    if (
      source.minimumItemCount !== undefined &&
      (!Number.isInteger(source.minimumItemCount) ||
        source.minimumItemCount < 0)
    ) {
      errors.push(`${label}: minimumItemCount must be a non-negative integer`);
    }
    if (
      source.minimumItemCount !== undefined &&
      source.kind === 'document'
    ) {
      errors.push(`${label}: document sources cannot set minimumItemCount`);
    }
    if (identityExceptionState(source, now) === 'expired') {
      warnings.push(
        `${label}: identity exception expired on ${source.identityException?.until}; the collector now presents its declared identity, so remove the exception or move the source to manual tracking`,
      );
    }
  });

  const refused = refusedHosts(sources);
  for (const source of sources) {
    if (source.automation !== 'automatic' || !URL.canParse(source.url)) continue;
    const decidedBy = refused.get(hostOf(new URL(source.url)));
    if (decidedBy) {
      errors.push(
        `watchSources:${source.id}: automatic source on ${hostOf(new URL(source.url))}, which ${decidedBy} records as refusing the declared identity; move it to manual tracking or reverse that decision`,
      );
    }
  }

  return { errors, warnings };
}

const MANUAL_BECAUSE = [
  'identity_refused',
  'bot_blocked',
  'robots_disallowed',
  'not_found',
  'host_unavailable',
] as const;

function validateAutomation(
  label: string,
  automation: unknown,
  now: Date,
  errors: string[],
): void {
  if (automation === 'automatic') return;
  if (!isRecord(automation) || automation.mode !== 'manual') {
    errors.push(`${label}: automation must be 'automatic' or a manual decision`);
    return;
  }
  if (!isOneOf(MANUAL_BECAUSE, automation.because))
    errors.push(`${label}: invalid manual because`);
  if (!isOneOf(['manual', 'await_allowlist'], automation.decision))
    errors.push(`${label}: invalid manual decision`);
  if (
    automation.blockedHost !== undefined &&
    (typeof automation.blockedHost !== 'string' || !isHostKey(automation.blockedHost))
  )
    errors.push(`${label}: blockedHost must be a lower-case host name`);
  if (!isCalendarDateString(automation.since))
    errors.push(`${label}: manual decision since must be YYYY-MM-DD`);
  else if (
    new Date(`${automation.since}T00:00:00Z`).getTime() >
    now.getTime() + VERIFICATION_CLOCK_SKEW_TOLERANCE_MS
  )
    errors.push(`${label}: manual decision since cannot be in the future`);
  if (!isNonEmptyString(automation.decidedBy))
    errors.push(`${label}: manual decision needs decidedBy`);
  if (!isNonEmptyString(automation.evidence) || automation.evidence.trim().length < 20)
    errors.push(`${label}: manual decision needs evidence of at least 20 characters`);
}

export function validateSourceMonitoring(
  monitoring: SourceMonitoringState,
  sources: WatchSource[],
  now: Date = new Date(),
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const seen = new Set<string>();

  if (!Array.isArray(monitoring.manualReviews)) {
    return {
      errors: ['sourceMonitoring: manualReviews must be an array'],
      warnings,
    };
  }

  for (const review of monitoring.manualReviews) {
    const label = `sourceMonitoring:${review.sourceId}`;
    if (seen.has(review.sourceId)) {
      errors.push(`${label}: duplicate manual source review`);
      continue;
    }
    seen.add(review.sourceId);
    const source = sourceById.get(review.sourceId);
    if (!source) {
      errors.push(`${label}: unknown source id`);
    } else if (source.automation === 'automatic') {
      errors.push(`${label}: source is not configured for manual review`);
    }
    if (!isOneOf(MANUAL_SOURCE_REVIEW_STATUSES, review.status))
      errors.push(`${label}: invalid status`);
    if (!isTimestampString(review.reviewedAt))
      errors.push(`${label}: invalid reviewedAt`);
    else if (
      new Date(review.reviewedAt).getTime() >
      now.getTime() + VERIFICATION_CLOCK_SKEW_TOLERANCE_MS
    ) {
      errors.push(`${label}: reviewedAt cannot be in the future`);
    }
    if (!isNonEmptyString(review.reviewedBy))
      errors.push(`${label}: reviewedBy is required`);
    if (!isNonEmptyString(review.notes) || review.notes.trim().length < 20) {
      errors.push(
        `${label}: substantive inspection notes of at least 20 characters are required`,
      );
    }
    if (!review.evidence || !isNonEmptyString(review.evidence.url)) {
      errors.push(`${label}: source evidence URL is required`);
    }
    if (
      review.evidence?.url &&
      source &&
      !sourceUrlsEqual(review.evidence.url, source.url)
    ) {
      errors.push(`${label}: evidence URL must match the source catalogue`);
    }
    if (review.evidence?.url) {
      validateCanonicalSourceUrl(
        `${label}: evidence URL`,
        review.evidence.url,
        errors,
      );
    }
    if (review.evidence?.finalUrl) {
      if (!isAllowedSourceHost(review.evidence.finalUrl)) {
        errors.push(`${label}: evidence final URL must be an allowed source`);
      } else {
        validateCanonicalSourceUrl(
          `${label}: evidence final URL`,
          review.evidence.finalUrl,
          errors,
        );
      }
    }
    if (
      review.evidence?.retrievedAt &&
      !isTimestampString(review.evidence.retrievedAt)
    ) {
      errors.push(`${label}: invalid evidence retrievedAt`);
    }
    if (
      review.evidence?.contentHash &&
      !SHA256.test(review.evidence.contentHash)
    ) {
      errors.push(`${label}: evidence contentHash must be SHA-256`);
    }
    if (
      review.evidence?.publishedAt &&
      !isCalendarDateString(review.evidence.publishedAt)
    ) {
      errors.push(`${label}: invalid evidence publishedAt`);
    }
    if (
      review.evidence?.publishedAtPrecision &&
      !isOneOf(DATE_PRECISIONS, review.evidence.publishedAtPrecision)
    ) {
      errors.push(`${label}: invalid evidence date precision`);
    }
    if (
      review.evidence?.publishedAtPrecision &&
      !review.evidence.publishedAt
    ) {
      errors.push(`${label}: evidence date precision requires publishedAt`);
    }
    for (const field of ['title', 'publisher', 'contentType'] as const) {
      if (
        review.evidence?.[field] !== undefined &&
        !isNonEmptyString(review.evidence[field])
      ) {
        errors.push(`${label}: evidence ${field} cannot be blank`);
      }
    }
  }

  for (const source of sources.filter(
    (candidate) => candidate.enabled && candidate.automation !== 'automatic',
  )) {
    if (!seen.has(source.id)) {
      warnings.push(
        `sourceMonitoring:${source.id}: no manual source review has been recorded`,
      );
    }
  }

  return { errors, warnings };
}
