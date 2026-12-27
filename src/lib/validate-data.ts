import {
  AGENCY_LEVELS,
  COLLECTION_HEALTH_STATUSES,
  DATE_PRECISIONS,
  DEADLINE_DATE_TYPES,
  DEVELOPMENT_STATUSES,
  JURISDICTIONS,
  POLICY_STATUSES,
  POLICY_DATE_TYPES,
  POLICY_TYPES,
  SOURCE_REVIEW_ENTRY_KINDS,
  SOURCE_REVIEW_STATUSES,
  SOURCE_RUN_STATUSES,
  TIMELINE_EVENT_TYPES,
  type Agency,
  type CollectionMeta,
  type Development,
  type Policy,
  type PolicyDate,
  type SourceEvidence,
  type SourceReview,
  type TimelineEvent,
} from '@/types';
import { summaryRepeatsDescription } from '@/lib/policy-summary';
import { isHostKey } from '@/lib/pipeline/host-gate';
import { isFailureClass, publicFailureUrl } from '@/lib/pipeline/failure';
import { followTargets } from '@/lib/legislation/follow';
import { legislativeErrors } from '@/lib/legislation/model';
import {
  MAX_THEMES_PER_RECORD,
  MIN_RECORDS_PER_THEME,
  MIN_THEMES_PER_RECORD,
  THEMES,
  formatThemeMessageLabel,
  formatThemeMessageValue,
  isThemeId,
} from '@/lib/themes';
import {
  isAllowedSourceHost,
  sourceIdentityUrls,
  sourceUrlIdentity,
  sourceUrlsEqual,
} from '@/lib/source-url';
import {
  SHA256,
  dateOnly,
  isCalendarDateString,
  isNonEmptyString,
  isOneOf,
  isRecord,
  isTimestampString,
  occursAfter,
  type ValidationReport,
} from '@/lib/validate/primitives';
import {
  validateBrowserCaptureEvidence,
  validateCanonicalSourceUrl,
  validateManualExtractionEvidence,
  validateReviewedDateEvidence,
  validateVerification,
} from '@/lib/validate/verification';

export type { ValidationReport } from '@/lib/validate/primitives';
export { validateCourtAnswers } from '@/lib/validate/court-answers';
export { validateCourtRequirements } from '@/lib/validate/court-requirements';
export {
  articleCitationReport,
  validateArticles,
  type CitedRecordState,
} from '@/lib/validate/articles';
export {
  validateSourceMonitoring,
  validateWatchSources,
  validateWatchState,
} from '@/lib/validate/collector';
export { validatePolicyFrameworkArtifact } from '@/lib/validate/dta-framework';
export { validateBodies, validateRuleScopes, validateSiteReuse } from './validate/coverage';
export { validateObligations } from './validate/obligations';
export {
  validateChunkDiffs,
  validateChunkReuseOverrides,
  validateChunksManifest,
} from './validate/chunks';

export interface SourceReviewTargets {
  policies: readonly Policy[];
  timelineEvents: readonly TimelineEvent[];
}

function isReviewDate(value: unknown): value is string {
  return isCalendarDateString(value) || isTimestampString(value);
}

export function dateEvidenceMatches(
  evidence: { date?: string; precision?: string } | undefined,
  date: Date | string,
  precision: string,
): boolean {
  return evidence?.date === dateOnly(date) && evidence.precision === precision;
}

function sourceBacksRecordDate(
  source: SourceEvidence | undefined,
  date: Date | string,
  precision: string,
  allowPublishedMetadata: boolean,
): boolean {
  return Boolean(
    source &&
      SHA256.test(source.contentHash ?? '') &&
      ((allowPublishedMetadata &&
        dateEvidenceMatches(
          { date: source.publishedAt, precision: source.publishedAtPrecision },
          date,
          precision,
        )) ||
        dateEvidenceMatches(source.reviewedDate, date, precision)),
  );
}

/**
 * A primary date the target record already carries is not a new claim, so an
 * update review may propose it unchanged; publishing it as verified still
 * needs the evidence validatePolicies requires.
 */
function proposedDateEvidenceErrors(policy: Policy, target?: Policy): string[] {
  if (!Array.isArray(policy.dates)) return [];
  const carried = (candidate: PolicyDate) =>
    target?.dates?.some(
      (date) =>
        date.primary === true &&
        date.type === candidate.type &&
        date.date === candidate.date &&
        date.precision === candidate.precision,
    ) ?? false;
  const errors: string[] = [];
  policy.dates.forEach((candidateDate, index) => {
    if (
      !isRecord(candidateDate) ||
      !isCalendarDateString(candidateDate.date) ||
      !isOneOf(DATE_PRECISIONS, candidateDate.precision)
    ) {
      return;
    }
    const source = isRecord(candidateDate.source)
      ? (candidateDate.source as unknown as SourceEvidence)
      : undefined;
    if (
      candidateDate.primary === true &&
      !carried(candidateDate as PolicyDate) &&
      !sourceBacksRecordDate(
        source,
        candidateDate.date,
        candidateDate.precision,
        candidateDate.type === 'published',
      )
    ) {
      errors.push(
        'primary date requires matching source publication metadata or reviewed date evidence',
      );
    }
    if (
      source?.reviewedDate &&
      !dateEvidenceMatches(
        source.reviewedDate,
        candidateDate.date,
        candidateDate.precision,
      )
    ) {
      errors.push(
        `dates[${index}] reviewedDate must match the date and precision`,
      );
    }
  });
  return errors;
}

/**
 * Count verified records whose secondary (non-primary) structured dates lack
 * the same per-entry evidence the primary gate requires. Secondary dates are
 * not blocked by this count — the budget ratchet is the gate, so historical
 * records stay valid while any growth in unevidenced dates fails validation.
 *
 * A date counts as evidenced when its source carries a SHA-256 fingerprint and
 * either matching publication metadata (`publishedAt` equal to the date; the
 * optional `publishedAtPrecision` must match the structured precision when it
 * is present) or a matching `reviewedDate` record. Malformed dates are
 * reported by the structural gates and are not counted here.
 */
export function countUnsubstantiatedSecondaryDates(
  policies: Policy[],
): Array<{ policyId: string; dateIndex: number }> {
  const unevidenced: Array<{ policyId: string; dateIndex: number }> = [];
  policies.forEach((policy) => {
    if (!isRecord(policy)) return;
    // SAFETY: isRecord establishes the object boundary; fields are read below.
    if (policy.verification?.status !== 'verified') return;
    const policyId = isNonEmptyString(policy.id)
      ? policy.id
      : `policies[${unevidenced.length}]`;
    (policy.dates ?? []).forEach((candidateDate, dateIndex) => {
      if (!isRecord(candidateDate)) return;
      // SAFETY: isRecord establishes the object boundary; fields are read below.
      if (candidateDate.primary === true) return;
      if (
        !isCalendarDateString(candidateDate.date) ||
        !isOneOf(DATE_PRECISIONS, candidateDate.precision)
      ) {
        return; // Malformed dates are reported by the structural gate.
      }
      // SAFETY: isRecord establishes the object boundary; fields are read below.
      const source = isRecord(candidateDate.source)
        ? (candidateDate.source as unknown as SourceEvidence)
        : undefined;
      const normalizedDate = dateOnly(candidateDate.date);
      const publicationBacked = Boolean(
        source &&
          source.publishedAt === normalizedDate &&
          (!source.publishedAtPrecision ||
            source.publishedAtPrecision === candidateDate.precision),
      );
      const reviewedBacked = Boolean(
        source?.reviewedDate?.date === normalizedDate &&
          source.reviewedDate.precision === candidateDate.precision,
      );
      if (
        !(
          SHA256.test(source?.contentHash ?? '') &&
          (publicationBacked || reviewedBacked)
        )
      ) {
        unevidenced.push({ policyId, dateIndex });
      }
    });
  });
  return unevidenced;
}

function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function validatePolicies(
  policies: Policy[],
  registerIds: ReadonlySet<string> = new Set(),
  { requireLegislative = true }: { requireLegislative?: boolean } = {},
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  const sourceUrls = new Map<string, string>();
  let unverifiedCount = 0;
  const repeatedSummaryIds: string[] = [];

  policies.forEach((candidate, index) => {
    if (!isRecord(candidate)) {
      errors.push(`policies[${index}]: policy must be an object`);
      return;
    }
    // SAFETY: isRecord establishes the object boundary; fields are validated below.
    const policy = candidate as unknown as Policy;
    const label = isNonEmptyString(policy.id)
      ? policy.id
      : `policies[${index}]`;

    if (!isNonEmptyString(policy.id)) errors.push(`${label}: missing id`);
    else if (ids.has(policy.id)) errors.push(`${label}: duplicate id`);
    else ids.add(policy.id);

    if (!isNonEmptyString(policy.title)) errors.push(`${label}: missing title`);
    if (!isNonEmptyString(policy.description))
      errors.push(`${label}: missing description`);
    if (!isOneOf(JURISDICTIONS, policy.jurisdiction))
      errors.push(`${label}: invalid jurisdiction "${policy.jurisdiction}"`);
    if (!isOneOf(POLICY_TYPES, policy.type))
      errors.push(`${label}: invalid type "${policy.type}"`);
    if (!isOneOf(POLICY_STATUSES, policy.status))
      errors.push(`${label}: invalid status "${policy.status}"`);
    if (!isCalendarDateString(policy.effectiveDate))
      errors.push(`${label}: invalid effectiveDate "${policy.effectiveDate}"`);
    if (!Array.isArray(policy.dates) || policy.dates.length === 0) {
      errors.push(`${label}: at least one structured policy date is required`);
    } else {
      const primaryDates = policy.dates.filter(
        (date) => isRecord(date) && date.primary === true,
      );
      if (primaryDates.length !== 1) {
        errors.push(`${label}: exactly one structured date must be primary`);
      }
      const seenDateTypes = new Set<string>();
      policy.dates.forEach((candidateDate, dateIndex) => {
        const dateLabel = `${label}:dates[${dateIndex}]`;
        if (!isRecord(candidateDate)) {
          errors.push(`${dateLabel}: structured date must be an object`);
          return;
        }
        const date = candidateDate;
        if (!isOneOf(POLICY_DATE_TYPES, date.type))
          errors.push(`${dateLabel}: invalid date type`);
        else if (seenDateTypes.has(String(date.type)))
          errors.push(`${dateLabel}: duplicate date type`);
        else seenDateTypes.add(String(date.type));
        if (!isCalendarDateString(date.date))
          errors.push(`${dateLabel}: invalid date`);
        if (!isOneOf(DATE_PRECISIONS, date.precision))
          errors.push(`${dateLabel}: invalid precision`);
        if (
          date.precision === 'year' &&
          isCalendarDateString(date.date) &&
          !dateOnly(date.date).endsWith('-01-01')
        ) {
          errors.push(`${dateLabel}: year precision must use 1 January`);
        }
        if (
          date.precision === 'month' &&
          isCalendarDateString(date.date) &&
          !dateOnly(date.date).endsWith('-01')
        ) {
          errors.push(`${dateLabel}: month precision must use the first day`);
        }
        if (date.primary !== undefined && typeof date.primary !== 'boolean') {
          errors.push(`${dateLabel}: primary must be boolean`);
        }
        // The primary date backs effectiveDate and the register key date; a
        // deadline belongs to the instrument but is not its own date.
        if (date.primary === true && isOneOf(DEADLINE_DATE_TYPES, date.type)) {
          errors.push(`${dateLabel}: a deadline date cannot be the primary date`);
        }
        if (date.source !== undefined) {
          if (!isRecord(date.source)) {
            errors.push(`${dateLabel}: source evidence must be an object`);
          } else if (
            !isNonEmptyString(date.source.url) ||
            !isAllowedSourceHost(date.source.url)
          ) {
            errors.push(`${dateLabel}: source is not an allowed official host`);
          } else {
            // SAFETY: isRecord establishes the object boundary; fields are validated below.
            const dateSource = date.source as unknown as SourceEvidence;
            validateManualExtractionEvidence(dateLabel, dateSource, errors);
            validateBrowserCaptureEvidence(dateLabel, dateSource, errors);
            validateReviewedDateEvidence(dateLabel, dateSource, errors);
            if (
              dateSource.reviewedDate &&
              isCalendarDateString(date.date) &&
              (dateSource.reviewedDate.date !== dateOnly(date.date) ||
                dateSource.reviewedDate.precision !== date.precision)
            ) {
              errors.push(
                `${dateLabel}: reviewed date evidence must match the structured date`,
              );
            }
          }
        }
      });
      if (
        primaryDates[0] &&
        isCalendarDateString(primaryDates[0].date) &&
        isCalendarDateString(policy.effectiveDate) &&
        dateOnly(primaryDates[0].date) !== dateOnly(policy.effectiveDate)
      ) {
        errors.push(
          `${label}: effectiveDate compatibility field must match the primary structured date`,
        );
      }
      const primaryDate = primaryDates[0];
      if (
        policy.verification?.status === 'verified' &&
        primaryDate &&
        isCalendarDateString(primaryDate.date) &&
        isOneOf(DATE_PRECISIONS, primaryDate.precision)
      ) {
        // SAFETY: isRecord establishes the object boundary; source fields were validated above.
        const primarySource = isRecord(primaryDate.source)
          ? (primaryDate.source as unknown as SourceEvidence)
          : undefined;
        if (
          !sourceBacksRecordDate(
            primarySource,
            primaryDate.date,
            String(primaryDate.precision),
            primaryDate.type === 'published',
          )
        ) {
          errors.push(
            `${label}: verified primary date requires matching source publication metadata or reviewed date evidence`,
          );
        }
      }
    }
    if (!Array.isArray(policy.tags)) {
      errors.push(`${label}: tags must be an array`);
    } else if (policy.tags.some((tag) => !isNonEmptyString(tag))) {
      errors.push(`${label}: tags must contain non-empty strings`);
    }
    if (!Array.isArray(policy.agencies)) {
      errors.push(`${label}: agencies must be an array`);
    } else if (
      policy.agencies.some((agency) => !isNonEmptyString(agency))
    ) {
      errors.push(`${label}: agencies must contain non-empty strings`);
    }
    if (!isNonEmptyString(policy.content))
      errors.push(`${label}: missing verified content`);
    if (!isNonEmptyString(policy.aiSummary))
      errors.push(`${label}: missing AI summary`);
    if (policy.status !== 'trashed' && summaryRepeatsDescription(policy))
      repeatedSummaryIds.push(label);
    if (!isTimestampString(policy.createdAt))
      errors.push(`${label}: invalid createdAt "${policy.createdAt}"`);
    if (!isTimestampString(policy.updatedAt))
      errors.push(`${label}: invalid updatedAt "${policy.updatedAt}"`);
    if (policy.lastReviewedAt && !isReviewDate(policy.lastReviewedAt))
      errors.push(
        `${label}: invalid lastReviewedAt "${policy.lastReviewedAt}"`,
      );
    if (occursAfter(policy.createdAt, policy.updatedAt)) {
      errors.push(`${label}: createdAt cannot be later than updatedAt`);
    }

    if (!isNonEmptyString(policy.sourceUrl)) {
      errors.push(`${label}: missing sourceUrl`);
    } else {
      if (!isAllowedSourceHost(policy.sourceUrl)) {
        errors.push(
          `${label}: sourceUrl not an allowed https government host (${policy.sourceUrl})`,
        );
      }
      validateCanonicalSourceUrl(`${label}: sourceUrl`, policy.sourceUrl, errors);
      const sourceIdentity = sourceUrlIdentity(policy.sourceUrl);
      const existing = sourceUrls.get(sourceIdentity);
      if (existing) {
        errors.push(`${label}: duplicate sourceUrl (also on ${existing})`);
      } else {
        sourceUrls.set(sourceIdentity, label);
      }
    }

    const verificationReport = validateVerification(
      label,
      isNonEmptyString(policy.sourceUrl) ? policy.sourceUrl : '',
      policy.verification,
    );
    errors.push(...verificationReport.errors);
    warnings.push(...verificationReport.warnings);
    if (policy.verification?.status !== 'verified') {
      unverifiedCount++;
    }

    if (policy.supersededBy && !isNonEmptyString(policy.supersededBy)) {
      errors.push(`${label}: supersededBy must be a policy id`);
    }
    if (policy.status === 'superseded' && !policy.supersededBy) {
      errors.push(`${label}: superseded status requires supersededBy`);
    }
    if (policy.supersededBy && policy.status !== 'superseded') {
      errors.push(
        `${label}: supersededBy requires superseded status, not "${policy.status}"`,
      );
    }
    if (policy.supersededBy && policy.supersededBy === policy.id) {
      errors.push(`${label}: supersededBy cannot reference the policy itself`);
    }
    errors.push(...legislativeErrors(policy, { requireLegislative }).map((error) => `${label}: ${error}`));
  });

  policies.forEach((policy) => {
    if (!isRecord(policy) || !isNonEmptyString(policy.supersededBy)) return;
    if (!ids.has(policy.supersededBy) && !registerIds.has(policy.supersededBy)) {
      errors.push(
        `${policy.id}: supersededBy "${policy.supersededBy}" does not match a policy id`,
      );
    }
  });

  if (repeatedSummaryIds.length > 0) {
    warnings.push(
      `policies: ${repeatedSummaryIds.length} records repeat the description as the AI summary, so the record page hides "What this means"; write a distinct plain-language line: ${repeatedSummaryIds.join(', ')}`,
    );
  }

  if (unverifiedCount > 0) {
    warnings.push(
      `policies: ${unverifiedCount} register records await fingerprinted editorial review and are withheld from public reads`,
    );
  }

  return { errors, warnings };
}

function recordThemeErrors(label: string, themes: unknown): string[] {
  if (!Array.isArray(themes)) {
    return [`${label}: themes must be an array of theme ids`];
  }
  const errors: string[] = [];
  if (
    themes.length < MIN_THEMES_PER_RECORD ||
    themes.length > MAX_THEMES_PER_RECORD
  ) {
    errors.push(
      `${label}: themes must list ${MIN_THEMES_PER_RECORD} to ${MAX_THEMES_PER_RECORD} themes, not ${themes.length}`,
    );
  }
  const seen = new Set<unknown>();
  for (const theme of themes) {
    if (typeof theme !== 'string') {
      errors.push(
        `${label}: theme entries must be theme id strings, not ${typeof theme} ${formatThemeMessageValue(theme)}`,
      );
    } else if (!isThemeId(theme)) {
      errors.push(`${label}: unknown theme ${formatThemeMessageValue(theme)}`);
    } else if (seen.has(theme)) {
      errors.push(`${label}: duplicate theme ${formatThemeMessageValue(theme)}`);
    }
    seen.add(theme);
  }
  return errors;
}

export function validatePolicyThemes(policies: readonly Policy[]): ValidationReport {
  const errors = policies.flatMap((policy, index) => {
    const rawLabel = isNonEmptyString(policy.id)
      ? policy.id
      : `policies[${index}]`;
    const label = formatThemeMessageLabel(rawLabel);
    const recordErrors = recordThemeErrors(label, policy.themes);
    if (recordErrors.length === 0) return [];
    const last = recordErrors.length - 1;
    recordErrors[last] +=
      `; valid theme ids are ${THEMES.map(({ key }) => key).join(', ')}`;
    return recordErrors;
  });
  return { errors, warnings: [] };
}

function countThemeUse(policies: readonly Policy[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const policy of policies) {
    if (policy.status === 'trashed' || !Array.isArray(policy.themes)) continue;
    for (const theme of new Set(policy.themes)) {
      counts.set(theme, (counts.get(theme) ?? 0) + 1);
    }
  }
  return counts;
}

function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function validateThemeCoverage(
  policies: readonly Policy[],
  publicPolicies: readonly Policy[],
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const registerUse = countThemeUse(policies);
  const publicUse = countThemeUse(publicPolicies);
  for (const { key, label } of THEMES) {
    const registerCount = registerUse.get(key) ?? 0;
    const publicCount = publicUse.get(key) ?? 0;
    if (registerCount < MIN_RECORDS_PER_THEME) {
      errors.push(
        `themes: "${key}" (${label}) is used by ${countOf(registerCount, 'register record')}; a listed theme needs at least ${MIN_RECORDS_PER_THEME}`,
      );
    } else if (publicCount < MIN_RECORDS_PER_THEME) {
      warnings.push(
        `themes: "${key}" (${label}) is on ${countOf(publicCount, 'public record')}; fewer than ${MIN_RECORDS_PER_THEME} until enough of those records are public again`,
      );
    }
  }
  return { errors, warnings };
}

export function validateAgencies(
  agencies: Agency[],
  fileLabel: string,
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  let unverifiedCount = 0;

  agencies.forEach((agency, index) => {
    const label = `${fileLabel}:${agency.id || index}`;
    if (!isNonEmptyString(agency.id)) errors.push(`${label}: missing id`);
    else if (ids.has(agency.id)) errors.push(`${label}: duplicate id`);
    else ids.add(agency.id);

    if (!isNonEmptyString(agency.name)) errors.push(`${label}: missing name`);
    if (!isOneOf(JURISDICTIONS, agency.jurisdiction))
      errors.push(`${label}: invalid jurisdiction "${agency.jurisdiction}"`);
    if (!isOneOf(AGENCY_LEVELS, agency.level))
      errors.push(`${label}: invalid level "${agency.level}"`);
    if (typeof agency.hasPublishedStatement !== 'boolean')
      errors.push(`${label}: hasPublishedStatement must be boolean`);
    if (!isAllowedSourceHost(agency.website))
      errors.push(`${label}: website is not an allowed official source`);

    const evidenceUrl =
      agency.transparencyStatementUrl || agency.website;
    const verificationReport = validateVerification(
      label,
      evidenceUrl,
      agency.verification,
    );
    errors.push(...verificationReport.errors);
    warnings.push(...verificationReport.warnings);
    if (agency.verification?.status !== 'verified') {
      unverifiedCount++;
    }
  });

  if (unverifiedCount > 0) {
    warnings.push(
      `${fileLabel}: ${unverifiedCount} agency records await editorial review; unverified narrative is withheld from public reads`,
    );
  }

  return { errors, warnings };
}

/**
 * A legislative record carries its bill's history as events and shows them on
 * the timeline itself, so no hand-typed timeline event may cite its page.
 */
export function validateLegislativeTimelineOverlap(
  policies: Policy[],
  events: TimelineEvent[],
): ValidationReport {
  const errors = events.flatMap((event) => {
    const record = policies.find(
      (policy) => policy.legislative && sourceUrlsEqual(policy.sourceUrl, event.sourceUrl),
    );
    return record
      ? [`${event.id}: cites the page of legislative record ${record.id}; its history belongs in that record's events`]
      : [];
  });
  return { errors, warnings: [] };
}

export function validateTimeline(
  events: TimelineEvent[],
  policyIds: Set<string>,
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  let unverifiedCount = 0;

  events.forEach((candidate, index) => {
    if (!isRecord(candidate)) {
      errors.push(`timeline[${index}]: event must be an object`);
      return;
    }
    // SAFETY: isRecord establishes the object boundary; fields are validated below.
    const event = candidate as unknown as TimelineEvent;
    const label = isNonEmptyString(event.id)
      ? event.id
      : `timeline[${index}]`;
    if (!isNonEmptyString(event.id)) errors.push(`${label}: missing id`);
    else if (ids.has(event.id)) errors.push(`${label}: duplicate id`);
    else ids.add(event.id);

    if (!isNonEmptyString(event.title)) errors.push(`${label}: missing title`);
    if (!isNonEmptyString(event.description))
      errors.push(`${label}: missing description`);
    if (!isCalendarDateString(event.date))
      errors.push(`${label}: invalid date "${event.date}"`);
    if (
      event.verification?.status === 'verified' &&
      !event.datePrecision
    ) {
      errors.push(
        `${label}: verified timeline records require datePrecision`,
      );
    }
    if (
      event.datePrecision &&
      !isOneOf(DATE_PRECISIONS, event.datePrecision)
    ) {
      errors.push(`${label}: invalid datePrecision`);
    }
    if (
      event.datePrecision === 'year' &&
      isCalendarDateString(event.date) &&
      !dateOnly(event.date).endsWith('-01-01')
    ) {
      errors.push(`${label}: year precision must use 1 January`);
    }
    if (
      event.datePrecision === 'month' &&
      isCalendarDateString(event.date) &&
      !dateOnly(event.date).endsWith('-01')
    ) {
      errors.push(`${label}: month precision must use the first day`);
    }
    if (
      event.verification?.status === 'verified' &&
      isCalendarDateString(event.date) &&
      event.datePrecision &&
      isOneOf(DATE_PRECISIONS, event.datePrecision) &&
      !sourceBacksRecordDate(
        event.verification.source,
        event.date,
        event.datePrecision,
        true,
      )
    ) {
      errors.push(
        `${label}: verified timeline date requires matching source publication metadata or reviewed date evidence`,
      );
    }
    if (!isOneOf(TIMELINE_EVENT_TYPES, event.type))
      errors.push(`${label}: invalid type "${event.type}"`);
    if (!isOneOf(JURISDICTIONS, event.jurisdiction))
      errors.push(`${label}: invalid jurisdiction "${event.jurisdiction}"`);
    if (
      event.relatedPolicyId !== undefined &&
      !isNonEmptyString(event.relatedPolicyId)
    ) {
      errors.push(`${label}: relatedPolicyId must be a policy id`);
    } else if (
      event.relatedPolicyId &&
      !policyIds.has(event.relatedPolicyId)
    ) {
      errors.push(
        `${label}: relatedPolicyId "${event.relatedPolicyId}" does not match a policy`,
      );
    }
    if (!isNonEmptyString(event.sourceUrl)) {
      errors.push(`${label}: missing sourceUrl`);
    } else if (!isAllowedSourceHost(event.sourceUrl)) {
      errors.push(`${label}: sourceUrl is not an allowed official host`);
    } else {
      validateCanonicalSourceUrl(`${label}: sourceUrl`, event.sourceUrl, errors);
    }
    const verificationReport = validateVerification(
      label,
      isNonEmptyString(event.sourceUrl) ? event.sourceUrl : '',
      event.verification,
    );
    errors.push(...verificationReport.errors);
    warnings.push(...verificationReport.warnings);
    if (event.verification?.status !== 'verified') unverifiedCount++;
  });

  if (unverifiedCount > 0) {
    warnings.push(
      `timeline: ${unverifiedCount} events await editorial review and are withheld from public reads`,
    );
  }

  return { errors, warnings };
}

export function validateDevelopments(
  developments: Development[],
  policyIds: Set<string> = new Set(),
  timelineEventIds: Set<string> = new Set(),
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();

  developments.forEach((development, index) => {
    const label = development.id || `developments[${index}]`;
    if (!isNonEmptyString(development.id)) errors.push(`${label}: missing id`);
    else if (ids.has(development.id)) errors.push(`${label}: duplicate id`);
    else ids.add(development.id);

    if (!isNonEmptyString(development.title))
      errors.push(`${label}: missing title`);
    if (!isNonEmptyString(development.url)) errors.push(`${label}: missing url`);
    else if (!isAllowedSourceHost(development.url))
      errors.push(`${label}: URL is not an allowed official source`);
    else validateCanonicalSourceUrl(label, development.url, errors);
    if (!isNonEmptyString(development.sourceId))
      errors.push(`${label}: missing sourceId`);
    if (!isNonEmptyString(development.sourceName))
      errors.push(`${label}: missing sourceName`);
    if (!isOneOf(JURISDICTIONS, development.jurisdiction))
      errors.push(`${label}: invalid jurisdiction "${development.jurisdiction}"`);
    if (!isOneOf(DEVELOPMENT_STATUSES, development.status))
      errors.push(`${label}: invalid status "${development.status}"`);
    if (
      development.status === 'dismissed' &&
      !isNonEmptyString(development.dismissalReason)
    ) {
      errors.push(`${label}: dismissed developments require dismissalReason`);
    }
    if (
      development.relatedPolicyId &&
      policyIds.size > 0 &&
      !policyIds.has(development.relatedPolicyId)
    ) {
      errors.push(
        `${label}: relatedPolicyId "${development.relatedPolicyId}" does not match a policy`,
      );
    }
    if (
      development.relatedTimelineEventId &&
      timelineEventIds.size > 0 &&
      !timelineEventIds.has(development.relatedTimelineEventId)
    ) {
      errors.push(
        `${label}: relatedTimelineEventId "${development.relatedTimelineEventId}" does not match a timeline event`,
      );
    }
    if (!isOneOf(['ai', 'heuristic', 'curated'], development.classification))
      errors.push(
        `${label}: invalid classification "${development.classification}"`,
      );
    if (
      typeof development.relevanceScore !== 'number' ||
      development.relevanceScore < 0 ||
      development.relevanceScore > 1
    ) {
      errors.push(`${label}: relevanceScore must be between 0 and 1`);
    }
    if (!isTimestampString(development.detectedAt))
      errors.push(`${label}: invalid detectedAt "${development.detectedAt}"`);
    if (
      development.publishedAt &&
      !isCalendarDateString(development.publishedAt)
    )
      errors.push(`${label}: invalid publishedAt "${development.publishedAt}"`);
    if (
      development.publishedAtPrecision &&
      !isOneOf(DATE_PRECISIONS, development.publishedAtPrecision)
    ) {
      errors.push(`${label}: invalid publishedAtPrecision`);
    }
    if (
      development.publishedAtPrecision &&
      !development.publishedAt
    ) {
      errors.push(`${label}: publishedAtPrecision requires publishedAt`);
    }

    if (!development.assessment) {
      errors.push(`${label}: missing assessment provenance`);
    } else {
      if (!isOneOf(['ai', 'heuristic', 'editorial'], development.assessment.method))
        errors.push(`${label}: invalid assessment method`);
      if (!isTimestampString(development.assessment.assessedAt))
        errors.push(`${label}: invalid assessment assessedAt`);
      if (!isNonEmptyString(development.assessment.promptVersion))
        errors.push(`${label}: missing assessment promptVersion`);
      if (
        development.classification !== 'curated' &&
        development.assessment.method !== development.classification
      ) {
        errors.push(`${label}: assessment method does not match classification`);
      }
      if (
        development.classification === 'curated' &&
        development.assessment.method !== 'editorial'
      ) {
        errors.push(`${label}: curated developments require editorial assessment`);
      }
    }

    const verificationReport = validateVerification(
      label,
      development.url,
      development.verification,
    );
    errors.push(...verificationReport.errors);
    warnings.push(...verificationReport.warnings);
  });

  return { errors, warnings };
}

export function validateCollectionMeta(meta: CollectionMeta): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const collector = meta.collector;

  if (meta.lastCollectedAt && !isTimestampString(meta.lastCollectedAt))
    errors.push('meta: invalid lastCollectedAt');
  if (meta.lastHealthyAt && !isTimestampString(meta.lastHealthyAt))
    errors.push('meta: invalid lastHealthyAt');
  if (meta.lastUsableAt && !isTimestampString(meta.lastUsableAt))
    errors.push('meta: invalid lastUsableAt');
  if (meta.lastReviewedAt && !isTimestampString(meta.lastReviewedAt))
    errors.push('meta: invalid lastReviewedAt');
  const runOrder = [
    ['lastHealthyAt', meta.lastHealthyAt],
    ['lastUsableAt', meta.lastUsableAt],
    ['lastCollectedAt', meta.lastCollectedAt],
  ] as const;
  runOrder.forEach(([earlierName, earlier], index) => {
    for (const [laterName, later] of runOrder.slice(index + 1)) {
      if (
        isTimestampString(earlier) &&
        isTimestampString(later) &&
        Date.parse(earlier) > Date.parse(later)
      )
        errors.push(`meta: ${earlierName} is after ${laterName}`);
    }
  });
  if (!isOneOf(COLLECTION_HEALTH_STATUSES, collector.health))
    errors.push('meta: invalid collector health');
  if (
    typeof collector.successRate !== 'number' ||
    collector.successRate < 0 ||
    collector.successRate > 1
  ) {
    errors.push('meta: collector successRate must be between 0 and 1');
  }
  for (const field of ['automaticSourceCount', 'manualSourceCount'] as const) {
    if (!Number.isInteger(collector[field]) || collector[field] < 0) {
      errors.push(`meta: collector ${field} must be a non-negative integer`);
    }
  }
  if (
    collector.robotsUnverified !== undefined &&
    !(
      Array.isArray(collector.robotsUnverified) &&
      collector.robotsUnverified.every((host) => typeof host === 'string' && isHostKey(host))
    )
  )
    errors.push('meta: invalid collector robotsUnverified');

  const coverageResults = collector.sourceResults.filter(
    (result) => result.coverageEligible !== false,
  );
  const successCount = coverageResults.filter(
    (result) => result.status === 'success',
  ).length;
  const failureCount = coverageResults.filter(
    (result) => result.status === 'error',
  ).length;
  const skippedCount = collector.sourceResults.filter(
    (result) => result.status === 'skipped',
  ).length;
  if (collector.dueSourceCount !== successCount + failureCount)
    errors.push('meta: dueSourceCount does not match source results');
  if (collector.successfulSourceCount !== successCount)
    errors.push('meta: successfulSourceCount does not match source results');
  if (collector.failedSourceCount !== failureCount)
    errors.push('meta: failedSourceCount does not match source results');
  if (collector.skippedSourceCount !== skippedCount)
    errors.push('meta: skippedSourceCount does not match source results');

  collector.sourceResults.forEach((result, index) => {
    const label = `meta:sourceResults[${index}]`;
    if (!isNonEmptyString(result.sourceId))
      errors.push(`${label}: missing sourceId`);
    if (!isOneOf(SOURCE_RUN_STATUSES, result.status))
      errors.push(`${label}: invalid status`);
    if (
      result.coverageEligible !== undefined &&
      typeof result.coverageEligible !== 'boolean'
    ) {
      errors.push(`${label}: invalid coverageEligible`);
    }
    if (!isTimestampString(result.checkedAt))
      errors.push(`${label}: invalid checkedAt`);
    if (!Number.isFinite(result.durationMs) || result.durationMs < 0)
      errors.push(`${label}: invalid durationMs`);
    if (
      result.itemCount !== null &&
      (!Number.isInteger(result.itemCount) || result.itemCount < 0)
    ) {
      errors.push(`${label}: invalid itemCount`);
    }
    if (!Number.isInteger(result.candidateCount) || result.candidateCount < 0)
      errors.push(`${label}: invalid candidateCount`);
    if (
      !Number.isInteger(result.newCandidateCount) ||
      result.newCandidateCount < 0
    )
      errors.push(`${label}: invalid newCandidateCount`);
    if (result.status === 'error' && !isNonEmptyString(result.error))
      errors.push(`${label}: failed result requires an error`);
    if (result.failureClass !== undefined && !isFailureClass(result.failureClass))
      errors.push(`${label}: invalid failureClass`);
    if (
      result.failedUrl !== undefined &&
      !(isNonEmptyString(result.failedUrl) && publicFailureUrl(result.failedUrl) === result.failedUrl)
    )
      errors.push(`${label}: invalid failedUrl`);
    if (
      result.status !== 'error' &&
      (result.failureClass !== undefined || result.failedUrl !== undefined)
    )
      errors.push(`${label}: failure fields require a failed result`);
    else if ((result.failureClass === undefined) !== (result.failedUrl === undefined))
      errors.push(`${label}: failureClass and failedUrl must appear together`);
    if (result.skippedLinked !== undefined) {
      if (!Array.isArray(result.skippedLinked) || result.skippedLinked.length === 0)
        errors.push(`${label}: skippedLinked must be a non-empty array`);
      else
        result.skippedLinked.forEach((skipped, index) => {
          if (
            !isNonEmptyString(skipped?.url) ||
            !skipped.url.startsWith('https://') ||
            publicFailureUrl(skipped.url) !== skipped.url
          )
            errors.push(`${label}: skippedLinked[${index}] has an invalid url`);
          if (skipped?.because === 'decided_block') {
            if (!isNonEmptyString(skipped.decidedBy))
              errors.push(`${label}: skippedLinked[${index}] requires decidedBy`);
          } else if (
            skipped?.because !== 'robots_disallowed' &&
            skipped?.because !== 'no_document_bytes'
          )
            errors.push(`${label}: skippedLinked[${index}] has an invalid because`);
        });
    }
  });

  if (collector.health !== 'healthy') {
    warnings.push(
      `meta: latest collection health is ${collector.health} (${collector.successfulSourceCount}/${collector.dueSourceCount} due sources successful)`,
    );
  }
  return { errors, warnings };
}

// A timeline event may cite its related policy's page, so its review may share
// that page with the policy's own review. No other pair may.
function citesRelatedPolicyReview(a: SourceReview, b: SourceReview): boolean {
  const relatedPolicyId = (review: SourceReview) =>
    review.entryKind === 'timeline_event'
      ? (review.proposedRecord as Partial<TimelineEvent> | undefined)?.relatedPolicyId
      : undefined;
  const policyId = (review: SourceReview) =>
    review.entryKind === 'policy' ? review.proposedRecord?.id : undefined;
  const pairs = (event: SourceReview, policy: SourceReview) => {
    const related = relatedPolicyId(event);
    return related !== undefined && related === policyId(policy);
  };
  return pairs(a, b) || pairs(b, a);
}

export function validateSourceReviews(
  reviews: SourceReview[],
  targets: SourceReviewTargets = { policies: [], timelineEvents: [] },
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  const sourceUrls = new Map<string, Array<{ label: string; review: SourceReview }>>();
  const policyIds = new Set(targets.policies.map((policy) => policy.id));
  const policiesById = new Map(
    targets.policies.map((policy) => [policy.id, policy]),
  );
  const timelineEventsById = new Map(
    targets.timelineEvents.map((event) => [event.id, event]),
  );
  const timelineEventIds = new Set(timelineEventsById.keys());

  reviews.forEach((review, index) => {
    const label = review.id || `sourceReviews[${index}]`;
    if (!isNonEmptyString(review.id)) errors.push(`${label}: missing id`);
    else if (ids.has(review.id)) errors.push(`${label}: duplicate id`);
    else ids.add(review.id);
    if (!isHttpsUrl(review.sourceUrl)) {
      errors.push(`${label}: sourceUrl must be https`);
    } else if (!isAllowedSourceHost(review.sourceUrl)) {
      if (review.status === 'approved' || review.status === 'published') {
        errors.push(
          `${label}: approved or published reviews require an allowed official source`,
        );
      } else {
        warnings.push(
          `${label}: discovery source is not official and cannot be approved without replacement`,
        );
      }
    }
    if (isHttpsUrl(review.sourceUrl)) {
      validateCanonicalSourceUrl(`${label}: sourceUrl`, review.sourceUrl, errors);
      if (
        review.status !== 'rejected' &&
        !review.targetPolicyId &&
        !review.targetTimelineEventId &&
        !review.targetTimelineRevisionHash
      ) {
        const sourceIdentity = sourceUrlIdentity(review.sourceUrl);
        const sharing = sourceUrls.get(sourceIdentity) ?? [];
        const existing = sharing.find(
          (other) => !citesRelatedPolicyReview(review, other.review),
        );
        if (existing) {
          errors.push(`${label}: duplicate sourceUrl (also on ${existing.label})`);
        } else {
          sourceUrls.set(sourceIdentity, [...sharing, { label, review }]);
        }
      }
    }
    if (!isOneOf(SOURCE_REVIEW_ENTRY_KINDS, review.entryKind))
      errors.push(`${label}: invalid entryKind`);
    // A stage update keeps its record public, so only a follow watch's
    // update of a legislative record may carry one.
    if (
      review.legislativeUpdate !== undefined &&
      (!review.targetPolicyId ||
        !isRecord((review.proposedRecord as Partial<Policy> | undefined)?.legislative))
    ) {
      errors.push(`${label}: legislativeUpdate is only for an update review of a legislative record`);
    }
    if (review.targetPolicyId) {
      if (review.entryKind !== 'policy') {
        errors.push(`${label}: targetPolicyId is only valid for policy reviews`);
      }
      if (review.proposedRecord?.id !== review.targetPolicyId) {
        errors.push(
          `${label}: proposed record id must match targetPolicyId`,
        );
      }
      const targetPolicy = policiesById.get(review.targetPolicyId);
      if (!targetPolicy) {
        errors.push(`${label}: targetPolicyId does not match a policy`);
      } else if (review.targetPolicyPreviousSourceUrl) {
        const proposedSourceMatchesReview = sourceUrlsEqual(
          review.proposedRecord?.sourceUrl,
          review.sourceUrl,
        );
        const targetStillUsesPreviousSource =
          sourceUrlsEqual(
            targetPolicy.sourceUrl,
            review.targetPolicyPreviousSourceUrl,
          ) && !sourceUrlsEqual(targetPolicy.sourceUrl, review.sourceUrl);
        const targetUsesPublishedReplacement =
          (review.status === 'approved' || review.status === 'published') &&
          sourceUrlsEqual(targetPolicy.sourceUrl, review.sourceUrl) &&
          !sourceUrlsEqual(
            targetPolicy.sourceUrl,
            review.targetPolicyPreviousSourceUrl,
          );
        if (
          !proposedSourceMatchesReview ||
          (!targetStillUsesPreviousSource && !targetUsesPublishedReplacement)
        ) {
          errors.push(`${label}: invalid target policy source replacement`);
        }
      } else if (!sourceUrlsEqual(targetPolicy.sourceUrl, review.sourceUrl)) {
        // Published and withdrawn reviews of the old page stay as history once
        // a published replacement moves the record's source.
        const supersededByPublishedSourceReplacement =
          (review.status === 'published' || review.status === 'rejected') &&
          reviews.some(
            (candidate) =>
              candidate.id !== review.id &&
              candidate.status === 'published' &&
              candidate.targetPolicyId === review.targetPolicyId &&
              typeof candidate.targetPolicyPreviousSourceUrl === 'string' &&
              sourceUrlsEqual(
                candidate.targetPolicyPreviousSourceUrl,
                review.sourceUrl,
              ) &&
              sourceUrlsEqual(candidate.sourceUrl, targetPolicy.sourceUrl),
          );
        if (!supersededByPublishedSourceReplacement) {
          errors.push(`${label}: sourceUrl does not match the target policy source`);
        }
      }
      if (!SHA256.test(review.targetPolicyBaseRevisionHash ?? '')) {
        errors.push(
          `${label}: update review requires a target policy base revision hash`,
        );
      }
      if (
        (review.status === 'approved' || review.status === 'published') &&
        !SHA256.test(review.targetPolicyRevisionHash ?? '')
      ) {
        errors.push(
          `${label}: approved update review requires a target policy revision hash`,
        );
      }
    } else {
      if (review.targetPolicyPreviousSourceUrl) {
        errors.push(
          `${label}: targetPolicyPreviousSourceUrl requires targetPolicyId`,
        );
      }
      if (review.targetPolicyBaseRevisionHash) {
        errors.push(
          `${label}: targetPolicyBaseRevisionHash requires targetPolicyId`,
        );
      }
      if (review.targetPolicyRevisionHash) {
        errors.push(
          `${label}: targetPolicyRevisionHash requires targetPolicyId`,
        );
      }
    }
    if (
      review.sourceVersionSequence !== undefined &&
      (!Number.isInteger(review.sourceVersionSequence) ||
        review.sourceVersionSequence < 1)
    ) {
      errors.push(`${label}: invalid sourceVersionSequence`);
    }
    if (
      review.sourceVersionSequence !== undefined &&
      !review.targetPolicyId &&
      !review.targetTimelineEventId
    ) {
      errors.push(
        `${label}: sourceVersionSequence requires targetPolicyId or targetTimelineEventId`,
      );
    }
    if (
      review.targetPolicyBaseRevisionHash &&
      !SHA256.test(review.targetPolicyBaseRevisionHash)
    ) {
      errors.push(`${label}: invalid targetPolicyBaseRevisionHash`);
    }
    if (
      review.targetPolicyRevisionHash &&
      !SHA256.test(review.targetPolicyRevisionHash)
    ) {
      errors.push(`${label}: invalid targetPolicyRevisionHash`);
    }
    if (review.targetTimelineRevisionHash) {
      if (review.entryKind !== 'timeline_event') {
        errors.push(
          `${label}: targetTimelineRevisionHash requires a timeline review`,
        );
      }
      if (!SHA256.test(review.targetTimelineRevisionHash)) {
        errors.push(`${label}: invalid targetTimelineRevisionHash`);
      }
      if (!review.targetTimelineEventId) {
        errors.push(
          `${label}: targetTimelineRevisionHash requires targetTimelineEventId`,
        );
      }
    }
    if (review.targetTimelineEventPreviousSourceUrl && !review.targetTimelineEventId) {
      errors.push(`${label}: targetTimelineEventPreviousSourceUrl requires targetTimelineEventId`);
    }
    if (review.targetTimelineEventId) {
      if (review.entryKind !== 'timeline_event') {
        errors.push(
          `${label}: targetTimelineEventId requires a timeline review`,
        );
      }
      if (review.proposedRecord?.id !== review.targetTimelineEventId) {
        errors.push(
          `${label}: proposed record id must match targetTimelineEventId`,
        );
      }
      const targetTimelineEvent = timelineEventsById.get(
        review.targetTimelineEventId,
      );
      if (!targetTimelineEvent) {
        errors.push(
          `${label}: targetTimelineEventId does not match a timeline event`,
        );
      } else if (review.targetTimelineEventPreviousSourceUrl) {
        const proposedSourceMatchesReview = sourceUrlsEqual(
          review.proposedRecord?.sourceUrl, review.sourceUrl,
        );
        const targetStillUsesPreviousSource = sourceUrlsEqual(
          targetTimelineEvent.sourceUrl, review.targetTimelineEventPreviousSourceUrl,
        ) && !sourceUrlsEqual(targetTimelineEvent.sourceUrl, review.sourceUrl);
        const targetUsesPublishedReplacement =
          (review.status === 'approved' || review.status === 'published') &&
          sourceUrlsEqual(targetTimelineEvent.sourceUrl, review.sourceUrl) &&
          !sourceUrlsEqual(targetTimelineEvent.sourceUrl, review.targetTimelineEventPreviousSourceUrl);
        if (!proposedSourceMatchesReview ||
          (!targetStillUsesPreviousSource && !targetUsesPublishedReplacement)) {
          errors.push(`${label}: invalid target timeline event source replacement`);
        }
      } else if (!sourceUrlsEqual(targetTimelineEvent.sourceUrl, review.sourceUrl)) {
        // Unlike the policy rule, retain rejected old-URL history because timeline publication rejects older unresolved reviews.
        const supersededByPublishedSourceReplacement =
          (review.status === 'published' || review.status === 'rejected') &&
          reviews.some((candidate) =>
            candidate.id !== review.id &&
            candidate.status === 'published' &&
            candidate.entryKind === 'timeline_event' &&
            candidate.targetTimelineEventId === review.targetTimelineEventId &&
            typeof candidate.targetTimelineEventPreviousSourceUrl === 'string' &&
            sourceUrlsEqual(candidate.targetTimelineEventPreviousSourceUrl, review.sourceUrl) &&
            sourceUrlsEqual(candidate.sourceUrl, targetTimelineEvent.sourceUrl),
          );
        if (!supersededByPublishedSourceReplacement) {
          errors.push(`${label}: sourceUrl does not match the target timeline event source`);
        }
      }
      if (!review.targetTimelineRevisionHash) {
        errors.push(
          `${label}: targetTimelineEventId requires a target timeline revision hash`,
        );
      }
    }
    if (!isOneOf(SOURCE_REVIEW_STATUSES, review.status))
      errors.push(`${label}: invalid status`);
    if (!isTimestampString(review.discoveredAt))
      errors.push(`${label}: invalid discoveredAt`);
    if (!isTimestampString(review.updatedAt))
      errors.push(`${label}: invalid updatedAt`);
    const targetRecord = review.targetPolicyId
      ? policiesById.get(review.targetPolicyId)
      : review.targetTimelineEventId
        ? timelineEventsById.get(review.targetTimelineEventId)
        : undefined;
    // A stage update's evidence is the register record its follow watch reads.
    const followedRegisterUrls =
      review.legislativeUpdate && review.targetPolicyId && targetRecord
        ? followTargets([targetRecord as Policy]).map(({ url }) => sourceUrlIdentity(url))
        : [];
    const reviewSourceUrls =
      targetRecord && sourceUrlsEqual(targetRecord.sourceUrl, review.sourceUrl)
        ? [
            ...sourceIdentityUrls(
              targetRecord.sourceUrl,
              targetRecord.verification?.source,
            ),
            ...followedRegisterUrls,
          ]
        : [sourceUrlIdentity(review.sourceUrl)];
    const identifiesReviewSource = (url: string) =>
      reviewSourceUrls.includes(sourceUrlIdentity(url));
    const rawSourceEvidence = review.sourceEvidence as unknown;
    // SAFETY: isRecord establishes the object boundary; fields are validated below.
    const sourceEvidence = isRecord(rawSourceEvidence)
      ? (rawSourceEvidence as unknown as SourceEvidence)
      : undefined;
    if (!sourceEvidence || !isNonEmptyString(sourceEvidence.url)) {
      errors.push(`${label}: sourceEvidence requires a non-empty URL`);
    } else {
      if (!identifiesReviewSource(sourceEvidence.url)) {
        errors.push(`${label}: source evidence URL must match sourceUrl`);
      }
      validateCanonicalSourceUrl(
        `${label}: source evidence URL`,
        sourceEvidence.url,
        errors,
      );
    }
    validateManualExtractionEvidence(
      `${label}: source evidence`,
      sourceEvidence,
      errors,
    );
    validateBrowserCaptureEvidence(
      `${label}: source evidence`,
      sourceEvidence,
      errors,
    );
    validateReviewedDateEvidence(
      `${label}: source evidence`,
      sourceEvidence,
      errors,
    );
    if (
      sourceEvidence?.retrievedAt &&
      !isTimestampString(sourceEvidence.retrievedAt)
    ) {
      errors.push(`${label}: invalid source evidence retrievedAt`);
    }
    if (
      sourceEvidence?.publishedAt &&
      !isCalendarDateString(sourceEvidence.publishedAt)
    ) {
      errors.push(`${label}: invalid source evidence publishedAt`);
    }
    if (
      sourceEvidence?.publishedAtPrecision &&
      !isOneOf(
        DATE_PRECISIONS,
        sourceEvidence.publishedAtPrecision,
      )
    ) {
      errors.push(`${label}: invalid source evidence date precision`);
    }
    if (review.linkedDevelopment) {
      const derivedDevelopmentId = review.id.replace(/^source-review-/, '');
      if (
        !review.linkedDevelopment.id.startsWith('dev-') ||
        (derivedDevelopmentId.startsWith('dev-') &&
          review.linkedDevelopment.id !== derivedDevelopmentId)
      ) {
        errors.push(
          `${label}: linked development id is invalid or does not match the source review id`,
        );
      }
      if (
        !identifiesReviewSource(review.linkedDevelopment.url) ||
        !identifiesReviewSource(
          review.linkedDevelopment.verification.source.url,
        )
      ) {
        errors.push(
          `${label}: linked development source must match sourceUrl`,
        );
      }
      const developmentReport = validateDevelopments(
        [review.linkedDevelopment],
        policyIds,
        timelineEventIds,
      );
      errors.push(
        ...developmentReport.errors.map(
          (error) => `${label}: linkedDevelopment: ${error}`,
        ),
      );
    }
    if (review.status === 'approved' || review.status === 'published') {
      if (!isTimestampString(review.reviewedAt))
        errors.push(`${label}: approved/published review requires reviewedAt`);
      if (!isNonEmptyString(review.reviewedBy))
        errors.push(`${label}: approved/published review requires reviewedBy`);
      if (occursAfter(review.discoveredAt, review.reviewedAt)) {
        errors.push(`${label}: reviewedAt cannot precede discoveredAt`);
      }
      if (
        occursAfter(review.sourceEvidence?.retrievedAt, review.reviewedAt)
      ) {
        errors.push(
          `${label}: reviewedAt cannot precede source retrieval`,
        );
      }
      if (
        review.entryKind === 'policy' &&
        occursAfter(
          (review.proposedRecord as Policy).createdAt,
          review.reviewedAt,
        )
      ) {
        errors.push(`${label}: reviewedAt cannot precede record creation`);
      }
      if (
        review.proposedRecord?.sourceUrl &&
        !sourceUrlsEqual(review.proposedRecord.sourceUrl, review.sourceUrl)
      ) {
        errors.push(
          `${label}: approved/published proposed record sourceUrl must match sourceUrl`,
        );
      }
      const proposedRecordReport =
        review.entryKind === 'policy'
          ? validatePolicies([review.proposedRecord as Policy], policyIds, {
              // Records approved before lifecycle tracking keep their snapshot.
              requireLegislative: false,
            })
          : validateTimeline(
              [review.proposedRecord as TimelineEvent],
              policyIds ??
                new Set(
                  (review.proposedRecord as TimelineEvent).relatedPolicyId
                    ? [
                        (review.proposedRecord as TimelineEvent)
                          .relatedPolicyId as string,
                      ]
                    : [],
                ),
            );
      errors.push(
        ...proposedRecordReport.errors.map(
          (error) => `${label}: proposedRecord: ${error}`,
        ),
      );
    }
    const decidedRecord = review.proposal?.proposedRecord ?? review.proposedRecord;
    if (
      review.status === 'pending_review' &&
      review.entryKind === 'policy' &&
      isRecord(decidedRecord)
    ) {
      errors.push(
        ...proposedDateEvidenceErrors(
          decidedRecord as Policy,
          review.targetPolicyId ? policiesById.get(review.targetPolicyId) : undefined,
        ).map(
          (error) => `${label}: proposedRecord: ${error}`,
        ),
      );
    }
    if (
      review.status === 'published' &&
      !isTimestampString(review.publishedAt)
    ) {
      errors.push(`${label}: published review requires publishedAt`);
    }
    if (
      review.status === 'published' &&
      occursAfter(review.reviewedAt, review.publishedAt)
    ) {
      errors.push(`${label}: publishedAt cannot precede reviewedAt`);
    }
  });

  return { errors, warnings };
}

export function mergeReports(
  ...reports: ValidationReport[]
): ValidationReport {
  return {
    errors: reports.flatMap((report) => report.errors),
    warnings: reports.flatMap((report) => report.warnings),
  };
}
