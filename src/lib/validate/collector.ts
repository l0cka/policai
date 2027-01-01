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
import { VERIFICATION_CLOCK_SKEW_TOLERANCE_MS } from '@/lib/verification';
import {
  canonicalizeSourceUrl,
  isAllowedSourceHost,
  parseSourceUrl,
  sourceUrlIdentity,
  sourceUrlsEqual,
} from '@/lib/source-url';
import {
  isCalendarDateString,
  isNonEmptyString,
  isOneOf,
  isRecord,
  isTimestampString,
  type ValidationReport,
} from './primitives';
import {
  calendarDate,
  count,
  field,
  oneOf,
  record,
  schemaErrors,
  sha256,
  text,
  timestamp,
} from './schema';
import { validateCanonicalSourceUrl } from './verification';

const seenEntry = record(
  {
    firstSeenAt: timestamp('invalid firstSeenAt'),
    status: oneOf(
      ['pending', 'awaiting_review', 'approved', 'processed', 'dismissed', 'failed'],
      'invalid status',
    ).optional(),
    attempts: count('invalid attempts').optional(),
    candidate: record(
      { url: field((value) => typeof value === 'string' && URL.canParse(value), 'invalid candidate URL') },
      'invalid candidate',
    ).optional(),
  },
  'must be an object',
);

const hostRecord = record(
  {
    seenAt: timestamp('invalid seenAt'),
    robots: record(
      {
        fetchedAt: timestamp('invalid robots.fetchedAt'),
        status: oneOf(['parsed', 'absent', 'unreachable'], 'invalid robots.status'),
        allow: field(isRobotsRuleList, 'invalid robots.allow'),
        disallow: field(isRobotsRuleList, 'invalid robots.disallow'),
        crawlDelaySec: field(
          (value) => Number.isFinite(value) && Number(value) >= 0,
          'invalid robots.crawlDelaySec',
        ).nullable(),
        sitemaps: field(isStoredSitemapList, 'invalid robots.sitemaps'),
      },
      'invalid robots',
    ).nullable(),
    backoffUntil: timestamp('invalid backoffUntil').nullable(),
    backoffStatus: field((value) => value === 429 || value === 503, 'invalid backoffStatus').nullable(),
    backoffCount: count('invalid backoffCount'),
    robotsUnreachableRuns: count('invalid robotsUnreachableRuns'),
  },
  'must be an object',
);

const healthRecord = record(
  {
    lastSuccessAt: timestamp('invalid lastSuccessAt').nullable(),
    consecutiveFailures: count('invalid consecutiveFailures'),
  },
  'must be an object',
);

const sourceSnapshot = record(
  {
    contentHash: sha256('invalid contentHash'),
    firstCheckedAt: timestamp('invalid firstCheckedAt'),
    lastCheckedAt: timestamp('invalid lastCheckedAt'),
    changeCount: count('invalid changeCount').optional(),
  },
  'must be an object',
);

export function validateWatchState(state: WatchState): ValidationReport {
  const errors: string[] = [];

  for (const [url, entry] of Object.entries(state.seen)) {
    const label = `watchState:${url}`;
    if (!isAllowedSourceHost(url))
      errors.push(`${label}: URL is not an allowed official source`);
    errors.push(...schemaErrors(seenEntry, entry, label));
    if (!isRecord(entry)) continue;
    if (isOneOf(['pending', 'awaiting_review', 'approved'], entry.status) && !entry.candidate)
      errors.push(`${label}: unresolved entry requires candidate details`);
    if (entry.status === 'failed' && !isNonEmptyString(entry.lastError))
      errors.push(`${label}: failed entry requires lastError`);
    if (URL.canParse(entry.candidate?.url ?? '')) {
      const { url: candidateUrl, changeFingerprint } = entry.candidate!;
      validateCanonicalSourceUrl(`${label}: candidate URL`, candidateUrl, errors);
      const expectedKey = parseSourceUrl(canonicalizeSourceUrl(candidateUrl));
      if (changeFingerprint) expectedKey.hash = `policai-change=${changeFingerprint}`;
      if (expectedKey.toString() !== url)
        errors.push(`${label}: state key must match the canonical candidate URL`);
    }
  }

  for (const [sourceId, checkedAt] of Object.entries(state.lastCheckedBySource)) {
    if (!isNonEmptyString(sourceId) || !isTimestampString(checkedAt))
      errors.push(`watchState:lastCheckedBySource:${sourceId}: invalid value`);
  }

  for (const [host, stored] of Object.entries(state.hosts ?? {})) {
    const label = `watchState:hosts:${host}`;
    if (!isHostKey(host)) errors.push(`${label}: invalid host`);
    errors.push(...schemaErrors(hostRecord, stored, label));
  }

  for (const [sourceId, health] of Object.entries(state.sourceHealth ?? {})) {
    const label = `watchState:sourceHealth:${sourceId}`;
    if (!isNonEmptyString(sourceId)) errors.push(`${label}: empty source id`);
    errors.push(...schemaErrors(healthRecord, health, label));
    if (!isRecord(health)) continue;
    const failing = health.consecutiveFailures > 0;
    if (failing ? !isTimestampString(health.firstFailureAt) : health.firstFailureAt !== null)
      errors.push(`${label}: firstFailureAt must be set exactly while failing`);
    if (failing ? !isFailureClass(health.lastFailureClass) : health.lastFailureClass !== null)
      errors.push(`${label}: lastFailureClass must be set exactly while failing`);
    if (
      failing &&
      isTimestampString(health.lastSuccessAt) &&
      isTimestampString(health.firstFailureAt) &&
      Date.parse(health.lastSuccessAt) >= Date.parse(health.firstFailureAt)
    )
      errors.push(`${label}: lastSuccessAt must precede firstFailureAt`);
  }

  for (const [sourceId, snapshot] of Object.entries(state.sourceSnapshots))
    errors.push(
      ...schemaErrors(sourceSnapshot, snapshot, `watchState:sourceSnapshots:${sourceId}`),
    );

  return { errors, warnings: [] };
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

const manualReview = record(
  {
    status: oneOf(MANUAL_SOURCE_REVIEW_STATUSES, 'invalid status'),
    reviewedAt: timestamp('invalid reviewedAt'),
    reviewedBy: text('reviewedBy is required'),
    notes: field(
      (value) => isNonEmptyString(value) && value.trim().length >= 20,
      'substantive inspection notes of at least 20 characters are required',
    ),
    evidence: record(
      {
        url: text('source evidence URL is required'),
        finalUrl: field(
          (value) => typeof value === 'string' && isAllowedSourceHost(value),
          'evidence final URL must be an allowed source',
        ).optional(),
        retrievedAt: timestamp('invalid evidence retrievedAt').optional(),
        contentHash: sha256('evidence contentHash must be SHA-256').optional(),
        publishedAt: calendarDate('invalid evidence publishedAt').optional(),
        publishedAtPrecision: oneOf(DATE_PRECISIONS, 'invalid evidence date precision').optional(),
        title: text('evidence title cannot be blank').optional(),
        publisher: text('evidence publisher cannot be blank').optional(),
        contentType: text('evidence contentType cannot be blank').optional(),
      },
      'source evidence URL is required',
    ),
  },
  'must be an object',
);

export function validateSourceMonitoring(
  monitoring: SourceMonitoringState,
  sources: WatchSource[],
  now: Date = new Date(),
): ValidationReport {
  const errors: string[] = [];
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const seen = new Set<string>();

  if (!Array.isArray(monitoring.manualReviews))
    return { errors: ['sourceMonitoring: manualReviews must be an array'], warnings: [] };

  monitoring.manualReviews.forEach((review, index) => {
    if (!isRecord(review)) {
      errors.push(`sourceMonitoring: manualReviews[${index}] must be an object`);
      return;
    }
    const label = `sourceMonitoring:${review.sourceId}`;
    if (seen.has(review.sourceId)) {
      errors.push(`${label}: duplicate manual source review`);
      return;
    }
    seen.add(review.sourceId);
    const source = sourceById.get(review.sourceId);
    if (!source) errors.push(`${label}: unknown source id`);
    else if (source.automation === 'automatic')
      errors.push(`${label}: source is not configured for manual review`);

    errors.push(...schemaErrors(manualReview, review, label));
    if (
      isTimestampString(review.reviewedAt) &&
      Date.parse(review.reviewedAt) > now.getTime() + VERIFICATION_CLOCK_SKEW_TOLERANCE_MS
    )
      errors.push(`${label}: reviewedAt cannot be in the future`);

    const { url, finalUrl, publishedAt, publishedAtPrecision } = review.evidence ?? {};
    if (isNonEmptyString(url)) {
      if (source && !sourceUrlsEqual(url, source.url))
        errors.push(`${label}: evidence URL must match the source catalogue`);
      validateCanonicalSourceUrl(`${label}: evidence URL`, url, errors);
    }
    if (isNonEmptyString(finalUrl) && isAllowedSourceHost(finalUrl))
      validateCanonicalSourceUrl(`${label}: evidence final URL`, finalUrl, errors);
    if (publishedAtPrecision && !publishedAt)
      errors.push(`${label}: evidence date precision requires publishedAt`);
  });

  const warnings = sources
    .filter((source) => source.enabled && source.automation !== 'automatic' && !seen.has(source.id))
    .map((source) => `sourceMonitoring:${source.id}: no manual source review has been recorded`);
  return { errors, warnings };
}
