'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  IconAlertOctagon,
  IconAlertTriangle,
  IconArrowRight,
  IconCheckCircle,
  IconExternalLink,
  IconFileText,
  IconLock,
  IconShield,
  IconX,
} from '@/components/icons';
import { formatAuditDate } from '@/components/packs/pack-explorer-helpers';
import { AuditFeatureIcon, DocumentScanAnimation } from '@/components/visuals/AuditVisuals';
import type { AuditCatalog } from '@/lib/catalog';
import { SAMPLE_DRAFT_TEXT, SAMPLE_DRAFT_TITLE } from '@/lib/demo-review-fixture';
import {
  extractDocumentFromText,
  extractUploadedDocument,
} from '@/lib/document-extract';
import { reviewDocument } from '@/lib/review-engine';
import {
  computeReviewSummaryCounts,
  FINDING_DISPOSITION_META,
  getFindingDispositionLabel,
  getReviewDocumentTypeLabel,
  getReviewSeverityLabel,
  REVIEW_DOCUMENT_TYPE_LABELS,
  REVIEW_DOCUMENT_TYPES,
  REVIEW_SEVERITIES,
  REVIEW_SEVERITY_META,
  type DocumentReviewFindingRecord,
  type DocumentReviewRecord,
  type FindingDisposition,
  type FindingSourceKind,
  type OrgCustomRule,
  type ReviewDocumentType,
  type ReviewSeverity,
} from '@/lib/review-types';
import type { ObligationResponseRecord } from '@/lib/workspace';
import './review.css';

export type ReviewSeverityFilter = 'all' | ReviewSeverity;

export interface DocumentReviewTabProps {
  mode: 'workspace' | 'demo';
  assessmentId: string;
  canEdit: boolean;
  archived: boolean;
  catalog: AuditCatalog;
  scopedPolicyIds: readonly string[];
  initialReviews: readonly DocumentReviewRecord[];
  customRules: readonly OrgCustomRule[];
  onReviewsChange?: (reviews: DocumentReviewRecord[]) => void;
  onRouteToGap?: (
    finding: DocumentReviewFindingRecord,
    updatedResponse?: ObligationResponseRecord | null,
  ) => void;
  customRulesOpen?: boolean;
  onToggleCustomRules?: () => void;
  initialSeverityFilter?: ReviewSeverityFilter;
}

export interface RunClientReviewInput {
  assessmentId: string;
  catalog: AuditCatalog;
  scopedPolicyIds: readonly string[];
  customRules: readonly OrgCustomRule[];
  documentType: ReviewDocumentType;
  title: string;
  pastedText: string;
  file?: {
    name: string;
    type?: string;
    bytes: Uint8Array;
  } | null;
}

export interface SubmitReviewActionInput extends RunClientReviewInput {
  mode: 'workspace' | 'demo';
  canMutate: boolean;
  fileObject?: File | null;
  fetchImpl?: typeof fetch;
}

export interface FindingDispositionActionInput {
  mode: 'workspace' | 'demo';
  canMutate: boolean;
  assessmentId: string;
  reviewId: string;
  finding: DocumentReviewFindingRecord;
  disposition: FindingDisposition;
  rationaleNote?: string;
  fetchImpl?: typeof fetch;
}

export interface FindingDispositionActionResult {
  finding: DocumentReviewFindingRecord;
  updatedResponse: ObligationResponseRecord | null;
}

function makeClientId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function getSourceKindLabel(sourceKind: FindingSourceKind): string {
  switch (sourceKind) {
    case 'obligation':
      return 'Scoped obligation';
    case 'custom_rule':
      return 'Internal rule';
    case 'semantic_clause':
      return 'Semantic clause hit';
  }
}

function renderSeverityIcon(severity: ReviewSeverity) {
  switch (severity) {
    case 'attention_required':
      return <IconAlertOctagon size={13} />;
    case 'review_recommended':
      return <IconAlertTriangle size={13} />;
    case 'addressed_in_draft':
      return <IconCheckCircle size={13} />;
  }
}

export function filterFindingsBySeverity(
  findings: readonly DocumentReviewFindingRecord[],
  filter: ReviewSeverityFilter,
): DocumentReviewFindingRecord[] {
  if (filter === 'all') return [...findings];
  return findings.filter((finding) => finding.severity === filter);
}

export function applyFindingDispositionToReviews(
  reviews: readonly DocumentReviewRecord[],
  reviewId: string,
  updatedFinding: DocumentReviewFindingRecord,
): DocumentReviewRecord[] {
  return reviews.map((review) => {
    if (review.id !== reviewId) return review;
    const nextFindings = review.findings.map((item) =>
      item.id === updatedFinding.id ? updatedFinding : item,
    );
    return {
      ...review,
      findings: nextFindings,
      summaryCounts: computeReviewSummaryCounts(nextFindings),
    };
  });
}

export async function runClientDocumentReview(
  input: RunClientReviewInput,
): Promise<DocumentReviewRecord> {
  const extracted = input.file
    ? await extractUploadedDocument({
        fileName: input.file.name,
        bytes: input.file.bytes,
        mimeType: input.file.type ?? null,
      })
    : await extractDocumentFromText({
        documentName: input.title.trim() || 'pasted-draft.txt',
        text: input.pastedText,
        sourceFormat: input.title.trim().toLowerCase().endsWith('.md') ? 'md' : 'txt',
      });

  const scopedSet = new Set(input.scopedPolicyIds);
  const scopedObligations =
    scopedSet.size > 0
      ? input.catalog.obligations.filter((ob) => scopedSet.has(ob.policyId))
      : input.catalog.obligations;
  const policiesById = new Map(input.catalog.policies.map((policy) => [policy.id, policy]));

  const output = reviewDocument({
    paragraphs: extracted.paragraphs,
    obligations: scopedObligations,
    policiesById,
    customRules: input.customRules,
    searchMode: 'lexical',
  });

  const nowIso = new Date().toISOString();
  const reviewId = makeClientId('review');
  const orgId = input.customRules[0]?.orgId ?? 'demo-org';

  const findings: DocumentReviewFindingRecord[] = output.findings.map((draft) => ({
    ...draft,
    id: makeClientId('finding'),
    orgId,
    reviewId,
    assessmentId: input.assessmentId,
    disposition: 'open',
    dispositionNote: '',
    linkedResponseId: null,
    updatedBy: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  return {
    id: reviewId,
    orgId,
    assessmentId: input.assessmentId,
    documentName: input.title.trim() || extracted.documentName,
    documentType: input.documentType,
    sourceFormat: extracted.sourceFormat,
    documentHash: extracted.documentHash,
    wordCount: extracted.wordCount,
    paragraphCount: extracted.paragraphs.length,
    searchMode: output.searchMode,
    summaryCounts: computeReviewSummaryCounts(findings),
    createdBy: null,
    createdByEmail: null,
    createdAt: nowIso,
    findings,
  };
}

export async function submitReviewAction(
  input: SubmitReviewActionInput,
): Promise<DocumentReviewRecord> {
  if (!input.canMutate) {
    throw new Error('This assessment is read-only. Document reviews are disabled.');
  }

  if (input.mode === 'demo') {
    return runClientDocumentReview(input);
  }

  const fetchFn = input.fetchImpl ?? fetch;
  const endpoint = `/api/workspaces/assessments/${encodeURIComponent(input.assessmentId)}/reviews`;

  let response: Response;
  if (input.fileObject) {
    const formData = new FormData();
    formData.set('file', input.fileObject);
    if (input.title.trim()) {
      formData.set('title', input.title.trim());
    }
    formData.set('documentType', input.documentType);
    response = await fetchFn(endpoint, {
      method: 'POST',
      body: formData,
    });
  } else {
    const trimmedTitle = input.title.trim() || 'Pasted draft';
    response = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: trimmedTitle,
        documentType: input.documentType,
        content: input.pastedText,
        filename: trimmedTitle.includes('.') ? trimmedTitle : `${trimmedTitle}.txt`,
      }),
    });
  }

  const payload = (await response.json().catch(() => ({}))) as {
    review?: DocumentReviewRecord;
    error?: string;
  };
  if (!response.ok || !payload.review) {
    throw new Error(payload.error ?? 'Unable to complete document review.');
  }
  return payload.review;
}

export async function updateFindingDispositionAction(
  input: FindingDispositionActionInput,
): Promise<FindingDispositionActionResult> {
  if (!input.canMutate) {
    throw new Error('This assessment is read-only. Finding updates are disabled.');
  }

  const note = (input.rationaleNote ?? '').trim();

  if (input.mode === 'demo') {
    const updatedFinding: DocumentReviewFindingRecord = {
      ...input.finding,
      disposition: input.disposition,
      dispositionNote: note,
      updatedAt: new Date().toISOString(),
    };
    return {
      finding: updatedFinding,
      updatedResponse: null,
    };
  }

  const fetchFn = input.fetchImpl ?? fetch;
  const endpoint = `/api/workspaces/assessments/${encodeURIComponent(input.assessmentId)}/reviews/${encodeURIComponent(input.reviewId)}/findings/${encodeURIComponent(input.finding.id)}`;
  const response = await fetchFn(endpoint, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      disposition: input.disposition,
      rationaleNote: note || undefined,
      dispositionNote: note || undefined,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    finding?: DocumentReviewFindingRecord;
    updatedResponse?: ObligationResponseRecord | null;
    routedResponse?: ObligationResponseRecord | null;
    error?: string;
  };

  if (!response.ok || !payload.finding) {
    throw new Error(payload.error ?? 'Unable to update finding disposition.');
  }

  return {
    finding: payload.finding,
    updatedResponse: payload.updatedResponse ?? payload.routedResponse ?? null,
  };
}

export function DocumentReviewTab({
  mode,
  assessmentId,
  canEdit,
  archived,
  catalog,
  scopedPolicyIds,
  initialReviews,
  customRules,
  onReviewsChange,
  onRouteToGap,
  customRulesOpen = false,
  onToggleCustomRules,
  initialSeverityFilter = 'all',
}: DocumentReviewTabProps) {
  const [reviews, setReviews] = useState<DocumentReviewRecord[]>(() => [...initialReviews]);
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(
    () => initialReviews[0]?.id ?? null,
  );
  const [severityFilter, setSeverityFilter] =
    useState<ReviewSeverityFilter>(initialSeverityFilter);

  const [documentTitle, setDocumentTitle] = useState('');
  const [documentType, setDocumentType] = useState<ReviewDocumentType>('internal_policy');
  const [pastedText, setPastedText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [busyFindingId, setBusyFindingId] = useState<string | null>(null);
  const [dismissingFindingId, setDismissingFindingId] = useState<string | null>(null);
  const [dismissDraftNote, setDismissDraftNote] = useState('');
  const [findingErrors, setFindingErrors] = useState<Record<string, string>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canMutate = canEdit && !archived;

  useEffect(() => {
    setReviews([...initialReviews]);
    setSelectedReviewId((prev) =>
      prev && initialReviews.some((item) => item.id === prev)
        ? prev
        : (initialReviews[0]?.id ?? null),
    );
  }, [initialReviews]);

  const activeReview = useMemo(() => {
    if (reviews.length === 0) return null;
    if (selectedReviewId) {
      const matched = reviews.find((item) => item.id === selectedReviewId);
      if (matched) return matched;
    }
    return reviews[0];
  }, [reviews, selectedReviewId]);

  const visibleFindings = useMemo(
    () => (activeReview ? filterFindingsBySeverity(activeReview.findings, severityFilter) : []),
    [activeReview, severityFilter],
  );

  const enabledCustomRuleCount = useMemo(
    () => customRules.filter((rule) => rule.enabled).length,
    [customRules],
  );

  function handleLoadSampleDraft() {
    if (!canMutate) return;
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setDocumentTitle(SAMPLE_DRAFT_TITLE);
    setDocumentType('internal_policy');
    setPastedText(SAMPLE_DRAFT_TEXT);
    setSubmitError(null);
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setSubmitError(null);
    if (file && !documentTitle.trim()) {
      setDocumentTitle(file.name);
    }
  }

  function clearSelectedFile() {
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  async function handleSubmitReview(event: FormEvent) {
    event.preventDefault();
    if (!canMutate || submitting) return;

    if (!selectedFile && !pastedText.trim()) {
      setSubmitError('Upload a .pdf, .docx, .md, or .txt document or paste draft text to review.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const filePayload = selectedFile
        ? {
            name: selectedFile.name,
            type: selectedFile.type,
            bytes: new Uint8Array(await selectedFile.arrayBuffer()),
          }
        : null;

      const created = await submitReviewAction({
        mode,
        canMutate,
        assessmentId,
        catalog,
        scopedPolicyIds,
        customRules,
        documentType,
        title: documentTitle,
        pastedText,
        file: filePayload,
        fileObject: selectedFile,
      });

      const nextReviews = [created, ...reviews];
      setReviews(nextReviews);
      onReviewsChange?.(nextReviews);
      setSelectedReviewId(created.id);
      setSeverityFilter('all');
      setDocumentTitle('');
      setPastedText('');
      clearSelectedFile();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : 'Unable to complete document review.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFindingDisposition(
    finding: DocumentReviewFindingRecord,
    disposition: FindingDisposition,
    rationaleNote?: string,
  ) {
    if (!canMutate || !activeReview || busyFindingId) return;

    setBusyFindingId(finding.id);
    setFindingErrors((prev) => {
      const next = { ...prev };
      delete next[finding.id];
      return next;
    });

    try {
      const result = await updateFindingDispositionAction({
        mode,
        canMutate,
        assessmentId,
        reviewId: activeReview.id,
        finding,
        disposition,
        rationaleNote,
      });

      const nextReviews = applyFindingDispositionToReviews(reviews, activeReview.id, result.finding);
      setReviews(nextReviews);
      onReviewsChange?.(nextReviews);
      if (disposition === 'routed_to_gap') {
        onRouteToGap?.(result.finding, result.updatedResponse);
      }
      if (dismissingFindingId === finding.id) {
        setDismissingFindingId(null);
        setDismissDraftNote('');
      }
    } catch (error) {
      setFindingErrors((prev) => ({
        ...prev,
        [finding.id]:
          error instanceof Error ? error.message : 'Unable to update finding disposition.',
      }));
    } finally {
      setBusyFindingId(null);
    }
  }

  const filterPills: Array<{ key: ReviewSeverityFilter; label: string; count: number }> =
    activeReview
      ? [
          { key: 'all', label: 'All', count: activeReview.summaryCounts.total },
          {
            key: 'attention_required',
            label: REVIEW_SEVERITY_META.attention_required.label,
            count: activeReview.summaryCounts.attentionRequired,
          },
          {
            key: 'review_recommended',
            label: REVIEW_SEVERITY_META.review_recommended.label,
            count: activeReview.summaryCounts.reviewRecommended,
          },
          {
            key: 'addressed_in_draft',
            label: REVIEW_SEVERITY_META.addressed_in_draft.label,
            count: activeReview.summaryCounts.addressedInDraft,
          },
        ]
      : [];

  return (
    <div className="review-stack">
      {!canMutate ? (
        <div
          className="audit-banner wb-archived-banner"
          role="status"
          aria-label="Read-only document review notice"
        >
          <IconLock size={16} />
          <div className="wb-archived-banner-body">
            <p>
              {archived
                ? 'This assessment is archived and read-only. Document review submissions and finding actions are disabled until an auditor or owner reactivates it.'
                : 'Read-only view. Contributor role or higher is required to submit document reviews or update finding dispositions.'}
            </p>
          </div>
        </div>
      ) : null}

      <section className="review-composer" aria-label="Submit document for review">
        <div className="review-composer-head">
          <div className="review-composer-copy">
            <div className="audit-feature-heading">
              <AuditFeatureIcon kind="doc-review" />
              <div>
                <p className="page-eyebrow">Document &amp; AI system review</p>
                <h2 className="section-title">Scan a policy, DPIA, RFP, or court draft</h2>
              </div>
            </div>
            <p className="review-meta-note">
              Checks draft paragraphs against {scopedPolicyIds.length || catalog.policies.length}{' '}
              scoped Australian instrument
              {(scopedPolicyIds.length || catalog.policies.length) === 1 ? '' : 's'} and{' '}
              {enabledCustomRuleCount} active internal rule
              {enabledCustomRuleCount === 1 ? '' : 's'}.
            </p>
          </div>
          <div className="review-composer-actions">
            {onToggleCustomRules ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-expanded={customRulesOpen}
                onClick={onToggleCustomRules}
              >
                <IconShield size={14} />
                <span>
                  Org custom rules ({enabledCustomRuleCount})
                </span>
              </button>
            ) : mode === 'workspace' ? (
              <Link href="/workspaces#custom-rules" className="btn btn-secondary btn-sm">
                <IconShield size={14} />
                <span>Manage org custom rules ({enabledCustomRuleCount})</span>
              </Link>
            ) : null}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleLoadSampleDraft}
              disabled={!canMutate || submitting}
            >
              <IconFileText size={14} />
              <span>Load sample draft</span>
            </button>
          </div>
        </div>

        <form className="review-stack" onSubmit={handleSubmitReview}>
          <div className="review-composer-grid">
            <label className="field">
              <span className="label">Document title</span>
              <input
                className="input"
                type="text"
                name="documentTitle"
                value={documentTitle}
                onChange={(event) => setDocumentTitle(event.target.value)}
                placeholder="Enterprise Generative AI Policy (Draft v1.0)"
                maxLength={200}
                disabled={!canMutate || submitting}
              />
            </label>

            <label className="field">
              <span className="label">Document type</span>
              <select
                className="select"
                name="documentType"
                value={documentType}
                onChange={(event) => setDocumentType(event.target.value as ReviewDocumentType)}
                disabled={!canMutate || submitting}
              >
                {REVIEW_DOCUMENT_TYPES.map((typeKey) => (
                  <option key={typeKey} value={typeKey}>
                    {REVIEW_DOCUMENT_TYPE_LABELS[typeKey]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="review-upload-row">
            <label className="field" style={{ flex: '1 1 16rem', minWidth: 0 }}>
              <span className="label">Upload .pdf, .docx, .md, or .txt file (PDF up to 2 MiB; others 512 KiB)</span>
              <input
                ref={fileInputRef}
                className="review-file-input"
                type="file"
                name="documentFile"
                accept=".pdf,.txt,.md,.markdown,.docx,application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={handleFileChange}
                disabled={!canMutate || submitting}
              />
            </label>
            {selectedFile ? (
              <span className="review-file-pill">
                <IconFileText size={13} />
                <span className="review-file-pill-name">{selectedFile.name}</span>
                <span className="tabular">({Math.max(1, Math.round(selectedFile.size / 1024))} KiB)</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="Remove selected file"
                  onClick={clearSelectedFile}
                  disabled={!canMutate || submitting}
                >
                  <IconX size={13} />
                </button>
              </span>
            ) : null}
          </div>

          <label className="field">
            <span className="label">Or paste draft text</span>
            <textarea
              className="textarea review-textarea"
              name="documentContent"
              value={pastedText}
              onChange={(event) => setPastedText(event.target.value)}
              placeholder="Paste paragraphs from an internal AI policy, vendor DPIA, procurement RFP, marketing disclosure, or court-use draft..."
              disabled={!canMutate || submitting || selectedFile !== null}
            />
          </label>

          {submitError ? (
            <p className="review-error" role="alert">
              {submitError}
            </p>
          ) : null}

          <div className="review-composer-foot">
            <span className="review-meta-note">
              {mode === 'demo'
                ? 'Interactive demo mode runs extraction and clause matching locally in your browser.'
                : 'Reviews persist SHA-256 document fingerprints and verbatim source provenance to this assessment.'}
            </span>
            <div className="review-composer-actions">
              <button
                type="submit"
                className="btn"
                disabled={!canMutate || submitting || (!selectedFile && !pastedText.trim())}
              >
                <span>{submitting ? 'Reviewing document…' : 'Run document review'}</span>
                <IconArrowRight size={14} />
              </button>
            </div>
          </div>
        </form>
      </section>

      {reviews.length > 1 ? (
        <section className="review-history" aria-label="Past document reviews">
          <div className="review-composer-head">
            <h3 className="section-title">Past document reviews ({reviews.length})</h3>
          </div>
          <div className="review-history-list">
            {reviews.map((item) => (
              <button
                key={item.id}
                type="button"
                className="review-history-btn"
                aria-pressed={activeReview?.id === item.id}
                onClick={() => {
                  setSelectedReviewId(item.id);
                  setSeverityFilter('all');
                }}
              >
                <span className="review-history-name">{item.documentName}</span>
                <span className="review-history-meta">
                  <span>{getReviewDocumentTypeLabel(item.documentType)}</span>
                  <span className="tabular">{formatAuditDate(item.createdAt)}</span>
                </span>
                <span className="review-history-meta tabular">
                  <span>{item.summaryCounts.attentionRequired} attention</span>
                  <span>{item.summaryCounts.reviewRecommended} review</span>
                  <span>{item.summaryCounts.addressedInDraft} addressed</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {submitting ? (
        <div className="audit-scan-card" role="status" aria-live="polite">
          <DocumentScanAnimation active />
          <p className="audit-scan-status">
            Matching draft paragraphs against verified Australian obligations and internal rules…
          </p>
        </div>
      ) : null}

      {!activeReview ? (
        submitting ? null : (
          <div className="review-empty-state" role="region" aria-label="Empty document reviews">
            <DocumentScanAnimation />
            <h3 className="section-title">No document reviews recorded yet</h3>
            <p>
              Upload a .pdf, .docx, .md, or .txt draft or paste policy text above to surface source-grounded
              findings across scoped Australian obligations and internal rules.
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleLoadSampleDraft}
              disabled={!canMutate}
            >
              <IconFileText size={14} />
              <span>Load sample draft</span>
            </button>
          </div>
        )
      ) : (
        <>
          <div className="review-active-header">
            <div>
              <p className="page-eyebrow">Active review</p>
              <h3 className="record-title">{activeReview.documentName}</h3>
              <div className="review-active-meta">
                <span>{getReviewDocumentTypeLabel(activeReview.documentType)}</span>
                <span>{activeReview.sourceFormat.toUpperCase()}</span>
                <span className="tabular">{activeReview.wordCount} words</span>
                <span className="tabular">
                  {activeReview.paragraphCount} paragraph
                  {activeReview.paragraphCount === 1 ? '' : 's'}
                </span>
                <span>
                  {activeReview.searchMode === 'hybrid'
                    ? 'Private semantic + lexical check'
                    : 'Lexical scoped check'}
                </span>
                <code className="review-hash" title={activeReview.documentHash}>
                  SHA-256 {activeReview.documentHash.slice(0, 12)}…
                </code>
                <span className="tabular">{formatAuditDate(activeReview.createdAt)}</span>
              </div>
            </div>
          </div>

          <div
            className="review-kpi-strip"
            role="region"
            aria-label="Document review severity summary"
          >
            <div className="review-kpi-cell">
              <span className="label">Total findings</span>
              <span className="review-kpi-value">{activeReview.summaryCounts.total}</span>
              <span className="review-kpi-sub">For human verification</span>
            </div>
            <div className="review-kpi-cell">
              <span className="label">{REVIEW_SEVERITY_META.attention_required.label}</span>
              <span className="review-kpi-value review-kpi-value--attention">
                {activeReview.summaryCounts.attentionRequired}
              </span>
              <span className="review-kpi-sub">Omission or drafting conflict</span>
            </div>
            <div className="review-kpi-cell">
              <span className="label">{REVIEW_SEVERITY_META.review_recommended.label}</span>
              <span className="review-kpi-value review-kpi-value--recommended">
                {activeReview.summaryCounts.reviewRecommended}
              </span>
              <span className="review-kpi-sub">Partial or related match</span>
            </div>
            <div className="review-kpi-cell">
              <span className="label">{REVIEW_SEVERITY_META.addressed_in_draft.label}</span>
              <span className="review-kpi-value review-kpi-value--addressed">
                {activeReview.summaryCounts.addressedInDraft}
              </span>
              <span className="review-kpi-sub">Verify operational evidence</span>
            </div>
            <div className="review-kpi-cell">
              <span className="label">{FINDING_DISPOSITION_META.routed_to_gap.label}</span>
              <span className="review-kpi-value">{activeReview.summaryCounts.routedToGap}</span>
              <span className="review-kpi-sub">
                {activeReview.summaryCounts.dismissedWithNote} dismissed
              </span>
            </div>
          </div>

          <div className="review-filter-bar">
            <div
              className="review-filter-pills"
              role="group"
              aria-label="Filter findings by severity"
            >
              {filterPills.map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  className="review-filter-pill"
                  aria-pressed={severityFilter === pill.key}
                  onClick={() => setSeverityFilter(pill.key)}
                >
                  <span>{pill.label}</span>
                  <span className="review-filter-count">{pill.count}</span>
                </button>
              ))}
            </div>
            <span className="review-meta-note tabular">
              Showing {visibleFindings.length} of {activeReview.findings.length} finding
              {activeReview.findings.length === 1 ? '' : 's'}
            </span>
          </div>

          {visibleFindings.length === 0 ? (
            <div className="ws-empty-state">
              No findings match the active severity filter ({getReviewSeverityLabel(severityFilter)}
              ).
            </div>
          ) : (
            <div className="review-findings-list" aria-label="Document review findings">
              {visibleFindings.map((finding) => {
                const isBusy = busyFindingId === finding.id;
                const isDismissing = dismissingFindingId === finding.id;
                const errorMessage = findingErrors[finding.id];
                const isRouted = finding.disposition === 'routed_to_gap';
                const isDismissed = finding.disposition === 'dismissed_with_note';

                return (
                  <article
                    key={finding.id}
                    className={`review-finding-card review-finding-card--${finding.severity}`}
                  >
                    <header className="review-finding-head">
                      <div className="review-finding-badges">
                        <span
                          className={`review-severity-pill review-severity-pill--${finding.severity}`}
                        >
                          {renderSeverityIcon(finding.severity)}
                          <span>{getReviewSeverityLabel(finding.severity)}</span>
                        </span>
                        <span className="review-source-badge">
                          {getSourceKindLabel(finding.sourceKind)}
                        </span>
                        <span
                          className={`review-disposition-pill review-disposition-pill--${finding.disposition}`}
                        >
                          {getFindingDispositionLabel(finding.disposition)}
                        </span>
                      </div>
                      <h4 className="review-finding-title">{finding.title}</h4>
                      {finding.policyTitle ? (
                        <p className="review-finding-policy">{finding.policyTitle}</p>
                      ) : null}
                    </header>

                    <div className="review-finding-split">
                      <div className="review-finding-pane">
                        <div className="review-pane-label">
                          <span>Matched draft excerpt</span>
                          <span className="tabular">
                            {finding.paragraphNumber !== null
                              ? `Paragraph ${finding.paragraphNumber}`
                              : 'Not explicitly addressed in draft'}
                          </span>
                        </div>
                        {finding.matchedExcerpt ? (
                          <blockquote className="review-quote review-quote--draft">
                            {finding.matchedExcerpt}
                          </blockquote>
                        ) : null}
                        <p className="review-rationale">{finding.rationale}</p>
                        {finding.suggestedAction ? (
                          <div className="review-action-box">
                            <strong>Suggested human action: </strong>
                            <span>{finding.suggestedAction}</span>
                          </div>
                        ) : null}
                      </div>

                      <div className="review-finding-pane">
                        <div className="review-pane-label">
                          <span>
                            {finding.sourceKind === 'custom_rule'
                              ? 'Organisation internal rule'
                              : 'Verbatim primary source'}
                          </span>
                          {finding.sourceLocator ? <span>{finding.sourceLocator}</span> : null}
                        </div>
                        {finding.sourceQuote ? (
                          <blockquote className="review-quote">{finding.sourceQuote}</blockquote>
                        ) : null}
                        <div className="review-provenance">
                          {finding.sourceContentHash ? (
                            <code className="review-hash" title={finding.sourceContentHash}>
                              SHA-256 {finding.sourceContentHash.slice(0, 12)}…
                            </code>
                          ) : null}
                          {finding.sourceUrl ? (
                            <a
                              href={finding.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="wb-source-inline-link"
                            >
                              <span>Primary source</span>
                              <IconExternalLink size={13} />
                            </a>
                          ) : null}
                          {finding.policyId && finding.sourceKind !== 'custom_rule' ? (
                            <a
                              href={`https://policai.org/policies/${encodeURIComponent(finding.policyId)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="wb-source-inline-link"
                            >
                              <span>Verified record on policai.org</span>
                              <IconExternalLink size={13} />
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <footer className="review-finding-foot">
                      <div className="review-finding-controls">
                        <div className="review-finding-buttons">
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={!canMutate || isBusy || isRouted}
                            onClick={() => handleFindingDisposition(finding, 'routed_to_gap')}
                          >
                            <span>
                              {isRouted
                                ? FINDING_DISPOSITION_META.routed_to_gap.label
                                : 'Route to gap register'}
                            </span>
                          </button>

                          {!isDismissed ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={!canMutate || isBusy}
                              onClick={() => {
                                setDismissingFindingId(isDismissing ? null : finding.id);
                                setDismissDraftNote(finding.dispositionNote || '');
                              }}
                            >
                              <span>Dismiss with rationale</span>
                            </button>
                          ) : null}

                          {isRouted || isDismissed ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={!canMutate || isBusy}
                              onClick={() => handleFindingDisposition(finding, 'open', '')}
                            >
                              <span>Reopen</span>
                            </button>
                          ) : null}
                        </div>

                        {finding.dispositionNote ? (
                          <p className="review-disposition-note">
                            Rationale: {finding.dispositionNote}
                          </p>
                        ) : null}
                      </div>

                      {isDismissing ? (
                        <form
                          className="review-dismiss-form"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void handleFindingDisposition(
                              finding,
                              'dismissed_with_note',
                              dismissDraftNote,
                            );
                          }}
                        >
                          <input
                            className="input"
                            type="text"
                            value={dismissDraftNote}
                            onChange={(event) => setDismissDraftNote(event.target.value)}
                            placeholder="Record why this finding is out of scope or already mitigated..."
                            maxLength={1000}
                            disabled={!canMutate || isBusy}
                            aria-label="Dismissal rationale note"
                          />
                          <button
                            type="submit"
                            className="btn btn-secondary btn-sm"
                            disabled={!canMutate || isBusy || !dismissDraftNote.trim()}
                          >
                            <span>Confirm dismissal</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setDismissingFindingId(null);
                              setDismissDraftNote('');
                            }}
                          >
                            <span>Cancel</span>
                          </button>
                        </form>
                      ) : null}

                      {errorMessage ? (
                        <p className="review-error" role="alert">
                          {errorMessage}
                        </p>
                      ) : null}
                    </footer>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      <p className="review-boundary-note">
        Findings are automated triage prompts. A person must review each one. They are not legal
        compliance determinations. Document review surfaces primary-source references and internal
        rule matches and does not provide legal advice.
      </p>
    </div>
  );
}

export { REVIEW_SEVERITIES };
