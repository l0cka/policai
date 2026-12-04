export const REVIEW_SEVERITIES = [
  'attention_required',
  'review_recommended',
  'addressed_in_draft',
] as const;

export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number];

export interface ReviewSeverityMeta {
  key: ReviewSeverity;
  label: string;
  shortLabel: string;
  description: string;
  order: number;
}

export const REVIEW_SEVERITY_META: Readonly<Record<ReviewSeverity, ReviewSeverityMeta>> = {
  attention_required: {
    key: 'attention_required',
    label: 'Attention required',
    shortLabel: 'Attention',
    description:
      'Draft omits or appears to conflict with a scoped regulatory obligation or internal rule; human review needed.',
    order: 0,
  },
  review_recommended: {
    key: 'review_recommended',
    label: 'Review recommended',
    shortLabel: 'Review',
    description:
      'Related regulatory clause or partial control language detected; verify operational detail.',
    order: 1,
  },
  addressed_in_draft: {
    key: 'addressed_in_draft',
    label: 'Addressed in draft',
    shortLabel: 'Addressed',
    description:
      'Draft contains language addressing this obligation or rule; confirm operational evidence.',
    order: 2,
  },
};

export const FINDING_DISPOSITIONS = [
  'open',
  'routed_to_gap',
  'dismissed_with_note',
] as const;

export type FindingDisposition = (typeof FINDING_DISPOSITIONS)[number];

export interface FindingDispositionMeta {
  key: FindingDisposition;
  label: string;
  order: number;
}

export const FINDING_DISPOSITION_META: Readonly<
  Record<FindingDisposition, FindingDispositionMeta>
> = {
  open: {
    key: 'open',
    label: 'Open',
    order: 0,
  },
  routed_to_gap: {
    key: 'routed_to_gap',
    label: 'Routed to gap register',
    order: 1,
  },
  dismissed_with_note: {
    key: 'dismissed_with_note',
    label: 'Dismissed with rationale',
    order: 2,
  },
};

export const FINDING_SOURCE_KINDS = [
  'obligation',
  'custom_rule',
  'semantic_clause',
] as const;

export type FindingSourceKind = (typeof FINDING_SOURCE_KINDS)[number];

export const REVIEW_DOCUMENT_TYPES = [
  'internal_policy',
  'vendor_dpia',
  'procurement_rfp',
  'marketing_copy',
  'court_submission',
  'other',
] as const;

export type ReviewDocumentType = (typeof REVIEW_DOCUMENT_TYPES)[number];

export const REVIEW_DOCUMENT_TYPE_LABELS: Readonly<Record<ReviewDocumentType, string>> = {
  internal_policy: 'Internal AI policy',
  vendor_dpia: 'Vendor DPIA / risk assessment',
  procurement_rfp: 'Procurement / RFP',
  marketing_copy: 'Marketing / public disclosure',
  court_submission: 'Court / tribunal draft',
  other: 'Other document',
};

export const DOCUMENT_SOURCE_FORMATS = ['txt', 'md', 'docx', 'pdf'] as const;

export type DocumentSourceFormat = (typeof DOCUMENT_SOURCE_FORMATS)[number];

export const REVIEW_SEARCH_MODES = ['hybrid', 'lexical'] as const;

export type ReviewSearchMode = (typeof REVIEW_SEARCH_MODES)[number];

export interface DocumentParagraph {
  paragraphNumber: number;
  text: string;
  startOffset: number;
  endOffset: number;
}

export interface ExtractedDocument {
  documentName: string;
  sourceFormat: DocumentSourceFormat;
  documentHash: string;
  text: string;
  paragraphs: DocumentParagraph[];
  wordCount: number;
  byteLength: number;
}

export interface ClauseSearchHit {
  chunkId: string;
  policyId: string;
  policyTitle: string;
  jurisdiction?: string;
  policyType?: string;
  legalForce?: string | null;
  locator: string;
  anchorSlug?: string;
  headingPath?: string[];
  clauseKind?: string;
  excerpt: string;
  text?: string;
  citation?: string;
  sourceUrl: string;
  sourceContentHash: string;
  chunkHash?: string;
  score: number;
}

export interface OrgCustomRule {
  id: string;
  orgId: string;
  title: string;
  category: string;
  requirementText: string;
  keywords: string[];
  severity: ReviewSeverity;
  enabled: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewSummaryCounts {
  total: number;
  attentionRequired: number;
  reviewRecommended: number;
  addressedInDraft: number;
  open: number;
  routedToGap: number;
  dismissedWithNote: number;
}

export interface ReviewFindingDraft {
  severity: ReviewSeverity;
  sourceKind: FindingSourceKind;
  title: string;
  rationale: string;
  matchedExcerpt: string;
  paragraphNumber: number | null;
  policyId: string | null;
  policyTitle: string | null;
  obligationId: string | null;
  customRuleId: string | null;
  sourceQuote: string;
  sourceLocator: string;
  sourceUrl: string;
  sourceContentHash: string;
  suggestedAction: string;
}

export interface DocumentReviewFindingRecord extends ReviewFindingDraft {
  id: string;
  orgId: string;
  reviewId: string;
  assessmentId: string;
  disposition: FindingDisposition;
  dispositionNote: string;
  linkedResponseId: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentReviewRecord {
  id: string;
  orgId: string;
  assessmentId: string;
  documentName: string;
  documentType: ReviewDocumentType;
  sourceFormat: DocumentSourceFormat;
  documentHash: string;
  wordCount: number;
  paragraphCount: number;
  searchMode: ReviewSearchMode;
  summaryCounts: ReviewSummaryCounts;
  createdBy: string | null;
  createdByEmail: string | null;
  createdAt: string;
  findings: DocumentReviewFindingRecord[];
}

export interface DocumentReviewOutput {
  findings: ReviewFindingDraft[];
  summaryCounts: ReviewSummaryCounts;
  searchMode: ReviewSearchMode;
}

export function isReviewSeverity(value: unknown): value is ReviewSeverity {
  return (
    typeof value === 'string' &&
    (REVIEW_SEVERITIES as readonly string[]).includes(value)
  );
}

export function isFindingDisposition(value: unknown): value is FindingDisposition {
  return (
    typeof value === 'string' &&
    (FINDING_DISPOSITIONS as readonly string[]).includes(value)
  );
}

export function isFindingSourceKind(value: unknown): value is FindingSourceKind {
  return (
    typeof value === 'string' &&
    (FINDING_SOURCE_KINDS as readonly string[]).includes(value)
  );
}

export function isReviewDocumentType(value: unknown): value is ReviewDocumentType {
  return (
    typeof value === 'string' &&
    (REVIEW_DOCUMENT_TYPES as readonly string[]).includes(value)
  );
}

export function isDocumentSourceFormat(value: unknown): value is DocumentSourceFormat {
  return (
    typeof value === 'string' &&
    (DOCUMENT_SOURCE_FORMATS as readonly string[]).includes(value)
  );
}

export function isReviewSearchMode(value: unknown): value is ReviewSearchMode {
  return (
    typeof value === 'string' &&
    (REVIEW_SEARCH_MODES as readonly string[]).includes(value)
  );
}

export function getReviewSeverityLabel(severity: string): string {
  if (isReviewSeverity(severity)) {
    return REVIEW_SEVERITY_META[severity].label;
  }
  return severity;
}

export function getReviewSeverityOrder(severity: string): number {
  if (isReviewSeverity(severity)) {
    return REVIEW_SEVERITY_META[severity].order;
  }
  return 99;
}

export function getFindingDispositionLabel(disposition: string): string {
  if (isFindingDisposition(disposition)) {
    return FINDING_DISPOSITION_META[disposition].label;
  }
  return disposition;
}

export function getReviewDocumentTypeLabel(documentType: string): string {
  if (isReviewDocumentType(documentType)) {
    return REVIEW_DOCUMENT_TYPE_LABELS[documentType];
  }
  return documentType;
}

export function computeReviewSummaryCounts(
  findings: ReadonlyArray<{ severity: ReviewSeverity; disposition?: FindingDisposition }>,
): ReviewSummaryCounts {
  let attentionRequired = 0;
  let reviewRecommended = 0;
  let addressedInDraft = 0;
  let open = 0;
  let routedToGap = 0;
  let dismissedWithNote = 0;

  for (const finding of findings) {
    if (finding.severity === 'attention_required') attentionRequired += 1;
    else if (finding.severity === 'review_recommended') reviewRecommended += 1;
    else if (finding.severity === 'addressed_in_draft') addressedInDraft += 1;

    const disposition = finding.disposition ?? 'open';
    if (disposition === 'routed_to_gap') routedToGap += 1;
    else if (disposition === 'dismissed_with_note') dismissedWithNote += 1;
    else open += 1;
  }

  return {
    total: findings.length,
    attentionRequired,
    reviewRecommended,
    addressedInDraft,
    open,
    routedToGap,
    dismissedWithNote,
  };
}
