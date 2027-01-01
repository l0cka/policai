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
  isNonEmptyString,
  isRecord,
  isTimestampString,
  occursAfter,
  type ValidationReport,
} from './primitives';
import {
  calendarDate,
  field,
  notes,
  oneOf,
  quoting,
  record,
  schemaErrors,
  sha256,
  text,
  timestamp,
} from './schema';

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

const characterCount = (max: number, message: string) =>
  field<number>(
    (value) => Number.isInteger(value) && Number(value) >= 20 && Number(value) <= max,
    message,
  );

const manualExtraction = record(
  {
    method: oneOf(MANUAL_EXTRACTION_METHODS, 'invalid manual extraction method'),
    extractedAt: timestamp('invalid manual extraction timestamp'),
    extractedBy: text('manual extraction requires an editor'),
    notes: text('manual extraction requires notes'),
    textHash: sha256('manual extraction textHash must be SHA-256'),
    characterCount: characterCount(
      Infinity,
      'manual extraction characterCount must be at least 20',
    ),
  },
  'manual extraction must be an object',
);

const browserCapture = record(
  {
    method: oneOf(['browser'], 'invalid browser capture method'),
    capturedAt: timestamp('invalid browser capture timestamp'),
    capturedBy: text('browser capture requires a reviewer'),
    notes: notes('browser capture requires substantive notes'),
    pageContentHash: sha256('browser capture pageContentHash must be SHA-256'),
    characterCount: characterCount(
      500_000,
      'browser capture characterCount must be between 20 and 500000',
    ),
  },
  'browser capture must be an object',
);

const reviewedDate = record(
  {
    date: calendarDate('reviewed date must be an exact calendar date'),
    precision: oneOf(DATE_PRECISIONS, 'invalid reviewed date precision'),
    reviewedAt: timestamp('invalid reviewed date timestamp'),
    reviewedBy: text('reviewed date requires an editor'),
    notes: notes('reviewed date requires substantive notes'),
  },
  'reviewed date must be an object',
);

/** How the source text and its date were read, where a person read them. */
export function readingEvidenceErrors(label: string, source: SourceEvidence | undefined): string[] {
  const errors: string[] = [];
  if (source?.manualExtraction) {
    errors.push(...schemaErrors(manualExtraction, source.manualExtraction, label));
    if (!source.contentHash)
      errors.push(`${label}: manual extraction requires a source contentHash`);
  }
  if (source?.browserCapture) {
    errors.push(...schemaErrors(browserCapture, source.browserCapture, label));
    if (!source.contentHash)
      errors.push(`${label}: browser capture requires a source contentHash`);
    if (source.retrievedAt && source.browserCapture.capturedAt !== source.retrievedAt)
      errors.push(`${label}: browser capture timestamp must match source retrieval`);
  }
  if (source?.reviewedDate) {
    errors.push(...schemaErrors(reviewedDate, source.reviewedDate, label));
    if (!source.contentHash)
      errors.push(`${label}: reviewed date requires a source contentHash`);
    if (occursAfter(source.retrievedAt, source.reviewedDate.reviewedAt))
      errors.push(`${label}: reviewed date cannot predate source retrieval`);
  }
  return errors;
}

const publicHttpsUrl = (message: string) =>
  field<string>((value) => typeof value === 'string' && isSafePublicHttpsUrl(value), message);

const linkedDocument = record(
  {
    url: publicHttpsUrl('URL must be public HTTPS'),
    finalUrl: publicHttpsUrl('final URL must be public HTTPS').optional(),
    contentHash: sha256('contentHash must be SHA-256'),
    retrievedAt: timestamp('invalid retrievedAt').optional(),
  },
  'document evidence must be an object',
);

function linkedDocumentErrors(label: string, source: SourceEvidence): string[] {
  if (!Array.isArray(source.linkedDocuments)) return [`${label}: linkedDocuments must be an array`];
  const errors: string[] = [];
  if (!source.contentHash)
    errors.push(`${label}: linkedDocuments require a composite verification contentHash`);
  const linkedUrls = new Set<string>();
  source.linkedDocuments.forEach((document, index) => {
    const documentLabel = `${label}: linkedDocuments[${index}]`;
    errors.push(...schemaErrors(linkedDocument, document, documentLabel));
    if (!isRecord(document)) return;
    const { url, finalUrl } = document;
    if (isNonEmptyString(url) && isSafePublicHttpsUrl(url)) {
      const identity = sourceUrlIdentity(url);
      if (linkedUrls.has(identity)) errors.push(`${documentLabel}: duplicate URL`);
      else validateCanonicalSourceUrl(documentLabel, url, errors);
      linkedUrls.add(identity);
    }
    if (isNonEmptyString(finalUrl) && isSafePublicHttpsUrl(finalUrl))
      validateCanonicalSourceUrl(`${documentLabel}: final URL`, finalUrl, errors);
  });
  return errors;
}

const recordVerification = record(
  {
    status: oneOf(VERIFICATION_STATUSES, 'invalid verification status'),
    source: record(
      {
        url: text('verification source URL is required'),
        finalUrl: field(
          (value) => typeof value === 'string' && isAllowedSourceHost(value),
          'verification final URL is not an allowed host',
        ).optional(),
        contentHash: sha256('verification contentHash must be SHA-256').optional(),
        retrievedAt: timestamp(quoting('invalid verification retrievedAt')).optional(),
        publishedAt: calendarDate(quoting('invalid verification publishedAt')).optional(),
        publishedAtPrecision: oneOf(DATE_PRECISIONS, 'invalid source publishedAtPrecision').optional(),
      },
      'verification source URL is required',
    ),
    checkedAt: timestamp(quoting('invalid verification checkedAt')).optional(),
    lastSourceAuditAt: timestamp(quoting('invalid verification lastSourceAuditAt')).optional(),
  },
  'missing verification metadata',
);

export function validateVerification(
  label: string,
  canonicalUrl: string,
  verification: RecordVerification | undefined,
): ValidationReport {
  const errors = schemaErrors(recordVerification, verification, label);
  if (!isRecord(verification)) return { errors, warnings: [] };

  const source = isRecord(verification.source)
    ? (verification.source as unknown as SourceEvidence)
    : undefined;
  if (isNonEmptyString(source?.url)) {
    validateCanonicalSourceUrl(`${label}: verification source`, source.url, errors);
    if (!sourceUrlsEqual(source.url, canonicalUrl))
      errors.push(`${label}: verification source URL must match canonical URL`);
    if (!isAllowedSourceHost(source.url))
      errors.push(`${label}: verification source is not an allowed host`);
  }
  if (isNonEmptyString(source?.finalUrl) && isAllowedSourceHost(source.finalUrl))
    validateCanonicalSourceUrl(`${label}: verification final source`, source.finalUrl, errors);
  errors.push(...readingEvidenceErrors(`${label}: verification source`, source));
  if (source && source.linkedDocuments !== undefined)
    errors.push(...linkedDocumentErrors(label, source));
  if (source?.publishedAtPrecision && !source.publishedAt)
    errors.push(`${label}: source publishedAtPrecision requires publishedAt`);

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

  return { errors, warnings: [] };
}
