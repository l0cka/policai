import {
  DATE_PRECISIONS,
  MANUAL_EXTRACTION_METHODS,
  VERIFICATION_STATUSES,
  type RecordVerification,
  type SourceEvidence,
} from '@/types';
import {
  canonicalizeSourceUrl,
  isAllowedSourceHost,
  isSafePublicHttpsUrl,
  sourceUrlIdentity,
  sourceUrlsEqual,
} from '@/lib/source-url';
import { VERIFICATION_CLOCK_SKEW_TOLERANCE_MS } from '@/lib/verification';
import {
  SHA256,
  isCalendarDateString,
  isNonEmptyString,
  isOneOf,
  isRecord,
  isTimestampString,
  occursAfter,
  type ValidationReport,
} from './primitives';

export function validateCanonicalSourceUrl(
  label: string,
  value: string,
  errors: string[],
): void {
  try {
    if (canonicalizeSourceUrl(value) !== value) {
      errors.push(`${label}: URL must use the canonical source representation`);
    }
  } catch {}
}

export function validateManualExtractionEvidence(
  label: string,
  source: SourceEvidence | undefined,
  errors: string[],
): void {
  const extraction = source?.manualExtraction;
  if (!extraction) return;
  if (!isOneOf(MANUAL_EXTRACTION_METHODS, extraction.method)) {
    errors.push(`${label}: invalid manual extraction method`);
  }
  if (!isTimestampString(extraction.extractedAt)) {
    errors.push(`${label}: invalid manual extraction timestamp`);
  }
  if (!isNonEmptyString(extraction.extractedBy)) {
    errors.push(`${label}: manual extraction requires an editor`);
  }
  if (!isNonEmptyString(extraction.notes)) {
    errors.push(`${label}: manual extraction requires notes`);
  }
  if (!SHA256.test(extraction.textHash)) {
    errors.push(`${label}: manual extraction textHash must be SHA-256`);
  }
  if (
    !Number.isInteger(extraction.characterCount) ||
    extraction.characterCount < 20
  ) {
    errors.push(
      `${label}: manual extraction characterCount must be at least 20`,
    );
  }
  if (!source?.contentHash) {
    errors.push(`${label}: manual extraction requires a source contentHash`);
  }
}

export function validateBrowserCaptureEvidence(
  label: string,
  source: SourceEvidence | undefined,
  errors: string[],
): void {
  const capture = source?.browserCapture;
  if (!capture) return;
  if (capture.method !== 'browser') {
    errors.push(`${label}: invalid browser capture method`);
  }
  if (!isTimestampString(capture.capturedAt)) {
    errors.push(`${label}: invalid browser capture timestamp`);
  }
  if (!isNonEmptyString(capture.capturedBy)) {
    errors.push(`${label}: browser capture requires a reviewer`);
  }
  if (
    !isNonEmptyString(capture.notes) ||
    capture.notes.trim().length < 20
  ) {
    errors.push(`${label}: browser capture requires substantive notes`);
  }
  if (!SHA256.test(capture.pageContentHash)) {
    errors.push(`${label}: browser capture pageContentHash must be SHA-256`);
  }
  if (
    !Number.isInteger(capture.characterCount) ||
    capture.characterCount < 20 ||
    capture.characterCount > 500_000
  ) {
    errors.push(
      `${label}: browser capture characterCount must be between 20 and 500000`,
    );
  }
  if (!source?.contentHash) {
    errors.push(`${label}: browser capture requires a source contentHash`);
  }
  if (
    source?.retrievedAt &&
    capture.capturedAt !== source.retrievedAt
  ) {
    errors.push(
      `${label}: browser capture timestamp must match source retrieval`,
    );
  }
}

export function validateReviewedDateEvidence(
  label: string,
  source: SourceEvidence | undefined,
  errors: string[],
): void {
  const reviewedDate = source?.reviewedDate;
  if (!reviewedDate) return;
  if (!isCalendarDateString(reviewedDate.date)) {
    errors.push(`${label}: reviewed date must be an exact calendar date`);
  }
  if (!isOneOf(DATE_PRECISIONS, reviewedDate.precision)) {
    errors.push(`${label}: invalid reviewed date precision`);
  }
  if (!isTimestampString(reviewedDate.reviewedAt)) {
    errors.push(`${label}: invalid reviewed date timestamp`);
  }
  if (!isNonEmptyString(reviewedDate.reviewedBy)) {
    errors.push(`${label}: reviewed date requires an editor`);
  }
  if (
    !isNonEmptyString(reviewedDate.notes) ||
    reviewedDate.notes.trim().length < 20
  ) {
    errors.push(`${label}: reviewed date requires substantive notes`);
  }
  if (!source?.contentHash) {
    errors.push(`${label}: reviewed date requires a source contentHash`);
  }
  if (occursAfter(source?.retrievedAt, reviewedDate.reviewedAt)) {
    errors.push(`${label}: reviewed date cannot predate source retrieval`);
  }
}

export function validateVerification(
  label: string,
  canonicalUrl: string,
  verification: RecordVerification | undefined,
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isRecord(verification)) {
    return {
      errors: [`${label}: missing verification metadata`],
      warnings,
    };
  }
  const source = isRecord(verification.source)
    ? (verification.source as unknown as SourceEvidence)
    : undefined;
  if (!isOneOf(VERIFICATION_STATUSES, verification.status)) {
    errors.push(`${label}: invalid verification status`);
  }
  if (!source || !isNonEmptyString(source.url)) {
    errors.push(`${label}: verification source URL is required`);
  } else {
    validateCanonicalSourceUrl(`${label}: verification source`, source.url, errors);
    if (!sourceUrlsEqual(source.url, canonicalUrl)) {
      errors.push(`${label}: verification source URL must match canonical URL`);
    }
    if (!isAllowedSourceHost(source.url)) {
      errors.push(`${label}: verification source is not an allowed host`);
    }
  }
  if (
    source?.finalUrl &&
    !isAllowedSourceHost(source.finalUrl)
  ) {
    errors.push(`${label}: verification final URL is not an allowed host`);
  } else if (source?.finalUrl) {
    validateCanonicalSourceUrl(
      `${label}: verification final source`,
      source.finalUrl,
      errors,
    );
  }
  if (
    source?.contentHash &&
    !SHA256.test(source.contentHash)
  ) {
    errors.push(`${label}: verification contentHash must be SHA-256`);
  }
  validateManualExtractionEvidence(
    `${label}: verification source`,
    source,
    errors,
  );
  validateBrowserCaptureEvidence(
    `${label}: verification source`,
    source,
    errors,
  );
  validateReviewedDateEvidence(
    `${label}: verification source`,
    source,
    errors,
  );
  if (source?.linkedDocuments !== undefined) {
    if (!Array.isArray(source.linkedDocuments)) {
      errors.push(`${label}: linkedDocuments must be an array`);
    } else {
      if (!source.contentHash) {
        errors.push(
          `${label}: linkedDocuments require a composite verification contentHash`,
        );
      }
      const linkedUrls = new Set<string>();
      source.linkedDocuments.forEach((document, index) => {
        const documentLabel = `${label}: linkedDocuments[${index}]`;
        if (!isRecord(document)) {
          errors.push(`${documentLabel}: document evidence must be an object`);
          return;
        }
        if (!isSafePublicHttpsUrl(String(document.url ?? ''))) {
          errors.push(`${documentLabel}: URL must be public HTTPS`);
        } else if (linkedUrls.has(sourceUrlIdentity(String(document.url)))) {
          errors.push(`${documentLabel}: duplicate URL`);
        } else {
          linkedUrls.add(sourceUrlIdentity(String(document.url)));
          validateCanonicalSourceUrl(
            documentLabel,
            String(document.url),
            errors,
          );
        }
        if (
          document.finalUrl &&
          !isSafePublicHttpsUrl(String(document.finalUrl))
        ) {
          errors.push(`${documentLabel}: final URL must be public HTTPS`);
        } else if (document.finalUrl) {
          validateCanonicalSourceUrl(
            `${documentLabel}: final URL`,
            String(document.finalUrl),
            errors,
          );
        }
        if (!SHA256.test(String(document.contentHash ?? ''))) {
          errors.push(`${documentLabel}: contentHash must be SHA-256`);
        }
        if (
          document.retrievedAt &&
          !isTimestampString(document.retrievedAt)
        ) {
          errors.push(`${documentLabel}: invalid retrievedAt`);
        }
      });
    }
  }
  for (const [field, value] of [
    ['retrievedAt', source?.retrievedAt],
    ['checkedAt', verification.checkedAt],
    ['lastSourceAuditAt', verification.lastSourceAuditAt],
  ] as const) {
    if (value && !isTimestampString(value)) {
      errors.push(`${label}: invalid verification ${field} "${value}"`);
    }
  }
  if (source?.publishedAt && !isCalendarDateString(source.publishedAt)) {
    errors.push(
      `${label}: invalid verification publishedAt "${source.publishedAt}"`,
    );
  }
  if (
    source?.publishedAtPrecision &&
    !isOneOf(
      DATE_PRECISIONS,
      source.publishedAtPrecision,
    )
  ) {
    errors.push(`${label}: invalid source publishedAtPrecision`);
  }
  if (
    source?.publishedAtPrecision &&
    !source.publishedAt
  ) {
    errors.push(
      `${label}: source publishedAtPrecision requires publishedAt`,
    );
  }

  if (verification.status === 'verified') {
    if (!SHA256.test(source?.contentHash ?? '')) {
      errors.push(
        `${label}: verified records require a SHA-256 source fingerprint`,
      );
    }
    if (!isTimestampString(verification.checkedAt)) {
      errors.push(`${label}: verified records require checkedAt`);
    }
    if (!isNonEmptyString(verification.checkedBy)) {
      errors.push(`${label}: verified records require checkedBy`);
    }
    if (verification.method !== 'manual') {
      errors.push(
        `${label}: verified records require manual editorial verification`,
      );
    }
    if (
      isTimestampString(verification.checkedAt) &&
      new Date(verification.checkedAt).getTime() >
        Date.now() + VERIFICATION_CLOCK_SKEW_TOLERANCE_MS
    ) {
      errors.push(`${label}: verification checkedAt cannot be in the future`);
    }
    if (
      isTimestampString(source?.retrievedAt) &&
      isTimestampString(verification.checkedAt) &&
      new Date(source.retrievedAt).getTime() >
        new Date(verification.checkedAt).getTime() +
          VERIFICATION_CLOCK_SKEW_TOLERANCE_MS
    ) {
      if (
        !isTimestampString(verification.lastSourceAuditAt) ||
        new Date(verification.lastSourceAuditAt).getTime() <
          new Date(source.retrievedAt).getTime()
      ) {
        errors.push(
          `${label}: verification source retrieval cannot follow editorial verification without lastSourceAuditAt`,
        );
      }
    }
  }

  return { errors, warnings };
}
