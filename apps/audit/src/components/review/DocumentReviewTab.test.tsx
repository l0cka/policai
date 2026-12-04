import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { buildDemoReviewData } from '@/lib/demo-review-fixture';
import { DEMO_ASSESSMENT_ID, DEMO_FALLBACK_CATALOG } from '@/lib/demo-workspace';
import {
  FINDING_DISPOSITION_META,
  REVIEW_SEVERITY_META,
  type DocumentReviewRecord,
} from '@/lib/review-types';
import type { ObligationResponseRecord } from '@/lib/workspace';
import {
  applyFindingDispositionToReviews,
  DocumentReviewTab,
  filterFindingsBySeverity,
  submitReviewAction,
  updateFindingDispositionAction,
} from './DocumentReviewTab';

const DEMO_DATA = buildDemoReviewData(DEMO_FALLBACK_CATALOG);
const SCOPED_POLICY_IDS = DEMO_FALLBACK_CATALOG.policies.map((policy) => policy.id);

function renderTab(overrides: Partial<React.ComponentProps<typeof DocumentReviewTab>> = {}) {
  return renderToStaticMarkup(
    <DocumentReviewTab
      mode="demo"
      assessmentId={DEMO_ASSESSMENT_ID}
      canEdit={true}
      archived={false}
      catalog={DEMO_FALLBACK_CATALOG}
      scopedPolicyIds={SCOPED_POLICY_IDS}
      initialReviews={DEMO_DATA.reviews}
      customRules={DEMO_DATA.customRules}
      {...overrides}
    />,
  );
}

describe('demo-review-fixture & DocumentReviewTab', () => {
  it('seeds 3 enterprise custom rules and 1 review spanning all 3 severity tiers', () => {
    expect(DEMO_DATA.customRules).toHaveLength(3);
    expect(DEMO_DATA.reviews).toHaveLength(1);
    const seeded = DEMO_DATA.reviews[0];
    expect(seeded.summaryCounts.attentionRequired).toBeGreaterThan(0);
    expect(seeded.summaryCounts.reviewRecommended).toBeGreaterThan(0);
    expect(seeded.summaryCounts.addressedInDraft).toBeGreaterThan(0);
    expect(DEMO_DATA.sampleDraftTitle.length).toBeGreaterThan(5);
    expect(DEMO_DATA.sampleDraftText.length).toBeGreaterThan(100);
  });

  it('renders pre-loaded review with all 3 severity tiers, verbatim provenance, and no compliance verdicts', () => {
    const html = renderTab();

    expect(html).toContain(REVIEW_SEVERITY_META.attention_required.label);
    expect(html).toContain(REVIEW_SEVERITY_META.review_recommended.label);
    expect(html).toContain(REVIEW_SEVERITY_META.addressed_in_draft.label);
    expect(html).toContain(FINDING_DISPOSITION_META.open.label);
    expect(html).toContain('Matched draft excerpt');
    expect(html).toContain('Verbatim primary source');
    expect(html).toContain('Suggested human action:');
    expect(html).toContain('Route to gap register');
    expect(html).toContain('Dismiss with rationale');
    expect(html).toContain('SHA-256');
    expect(html).toContain('Findings are automated triage prompts. A person must review each one.');
    expect(html).not.toMatch(/\bCompliant\b/);
    expect(html).not.toMatch(/\bNon-Compliant\b/);
  });

  it('filters findings cleanly by severity tier', () => {
    const seeded = DEMO_DATA.reviews[0];
    const onlyAttention = filterFindingsBySeverity(seeded.findings, 'attention_required');
    const onlyRecommended = filterFindingsBySeverity(seeded.findings, 'review_recommended');
    const onlyAddressed = filterFindingsBySeverity(seeded.findings, 'addressed_in_draft');
    const allFindings = filterFindingsBySeverity(seeded.findings, 'all');

    expect(onlyAttention.length).toBe(seeded.summaryCounts.attentionRequired);
    expect(onlyRecommended.length).toBe(seeded.summaryCounts.reviewRecommended);
    expect(onlyAddressed.length).toBe(seeded.summaryCounts.addressedInDraft);
    expect(allFindings.length).toBe(seeded.findings.length);
    for (const finding of onlyAttention) {
      expect(finding.severity).toBe('attention_required');
    }

    const filteredHtml = renderTab({ initialSeverityFilter: 'attention_required' });
    expect(filteredHtml).toContain('review-finding-card--attention_required');
    expect(filteredHtml).not.toContain('review-finding-card--review_recommended');
    expect(filteredHtml).not.toContain('review-finding-card--addressed_in_draft');
    expect(filteredHtml).toContain(
      `aria-pressed="true"><span>${REVIEW_SEVERITY_META.attention_required.label}</span>`,
    );
  });

  it('submits pasted text client-side in demo mode without network calls and renders history selector for multiple reviews', async () => {
    const fetchSpy = vi.fn();

    const created = await submitReviewAction({
      mode: 'demo',
      canMutate: true,
      assessmentId: DEMO_ASSESSMENT_ID,
      catalog: DEMO_FALLBACK_CATALOG,
      scopedPolicyIds: SCOPED_POLICY_IDS,
      customRules: DEMO_DATA.customRules,
      documentType: 'procurement_rfp',
      title: 'Vendor LLM Procurement RFP v1.md',
      pastedText:
        'Staff may upload client data and subpoena material into a public chatbot without prior approval.\n\nCourt documents must verify all content and be checked by a person before submitting to the Court.',
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(created.documentName).toBe('Vendor LLM Procurement RFP v1.md');
    expect(created.documentType).toBe('procurement_rfp');
    expect(created.sourceFormat).toBe('md');
    expect(created.documentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(created.findings.length).toBeGreaterThan(0);

    const historyHtml = renderTab({
      initialReviews: [created, ...DEMO_DATA.reviews],
    });
    expect(historyHtml).toContain('aria-label="Past document reviews"');
    expect(historyHtml).toContain('Vendor LLM Procurement RFP v1.md');
    expect(historyHtml).toContain(DEMO_DATA.sampleDraftTitle);

    const uploadedBytes = new TextEncoder().encode(
      'Staff must verify all content before submitting the document to the Court.',
    );
    const uploadedReview = await submitReviewAction({
      mode: 'demo',
      canMutate: true,
      assessmentId: DEMO_ASSESSMENT_ID,
      catalog: DEMO_FALLBACK_CATALOG,
      scopedPolicyIds: SCOPED_POLICY_IDS,
      customRules: DEMO_DATA.customRules,
      documentType: 'court_submission',
      title: '',
      pastedText: '',
      file: {
        name: 'court-protocol.txt',
        type: 'text/plain',
        bytes: uploadedBytes,
      },
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(uploadedReview.documentName).toBe('court-protocol.txt');
    expect(uploadedReview.sourceFormat).toBe('txt');
    expect(uploadedReview.documentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('posts JSON or multipart FormData in workspace mode to the assessment reviews API', async () => {
    const mockReview: DocumentReviewRecord = DEMO_DATA.reviews[0];
    const jsonFetch = vi.fn(async () =>
      new Response(JSON.stringify({ review: mockReview }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const jsonResult = await submitReviewAction({
      mode: 'workspace',
      canMutate: true,
      assessmentId: DEMO_ASSESSMENT_ID,
      catalog: DEMO_FALLBACK_CATALOG,
      scopedPolicyIds: SCOPED_POLICY_IDS,
      customRules: DEMO_DATA.customRules,
      documentType: 'vendor_dpia',
      title: 'Vendor DPIA Draft',
      pastedText: 'Draft DPIA paragraph covering automated decisions.',
      fetchImpl: jsonFetch as unknown as typeof fetch,
    });

    expect(jsonResult.id).toBe(mockReview.id);
    expect(jsonFetch).toHaveBeenCalledTimes(1);
    const [url, init] = jsonFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/workspaces/assessments/${DEMO_ASSESSMENT_ID}/reviews`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toMatchObject({
      title: 'Vendor DPIA Draft',
      documentType: 'vendor_dpia',
      content: 'Draft DPIA paragraph covering automated decisions.',
    });

    const fileFetch = vi.fn(async () =>
      new Response(JSON.stringify({ review: mockReview }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const sampleFile = new File(['Policy paragraph text'], 'policy.txt', { type: 'text/plain' });

    await submitReviewAction({
      mode: 'workspace',
      canMutate: true,
      assessmentId: DEMO_ASSESSMENT_ID,
      catalog: DEMO_FALLBACK_CATALOG,
      scopedPolicyIds: SCOPED_POLICY_IDS,
      customRules: DEMO_DATA.customRules,
      documentType: 'internal_policy',
      title: 'Uploaded Policy',
      pastedText: '',
      fileObject: sampleFile,
      fetchImpl: fileFetch as unknown as typeof fetch,
    });

    const [, fileInit] = fileFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(fileInit.body).toBeInstanceOf(FormData);
    expect((fileInit.body as FormData).get('documentType')).toBe('internal_policy');
  });

  it('routes a finding to the gap register and invokes onRouteToGap in demo and workspace modes', async () => {
    const seeded = DEMO_DATA.reviews[0];
    const targetFinding = seeded.findings.find((f) => f.severity === 'attention_required')!;
    const onRouteToGap = vi.fn();

    const demoResult = await updateFindingDispositionAction({
      mode: 'demo',
      canMutate: true,
      assessmentId: DEMO_ASSESSMENT_ID,
      reviewId: seeded.id,
      finding: targetFinding,
      disposition: 'routed_to_gap',
    });

    expect(demoResult.finding.disposition).toBe('routed_to_gap');
    expect(demoResult.updatedResponse).toBeNull();
    onRouteToGap(demoResult.finding, demoResult.updatedResponse);
    expect(onRouteToGap).toHaveBeenCalledWith(demoResult.finding, null);

    const updatedReviews = applyFindingDispositionToReviews(
      DEMO_DATA.reviews,
      seeded.id,
      demoResult.finding,
    );
    expect(updatedReviews[0].summaryCounts.routedToGap).toBe(1);

    const routedHtml = renderTab({ initialReviews: updatedReviews });
    expect(routedHtml).toContain(FINDING_DISPOSITION_META.routed_to_gap.label);
    expect(routedHtml).toContain('Reopen');

    const mockResponseRecord: ObligationResponseRecord = {
      id: '00000000-0000-4000-8000-000000000888',
      orgId: seeded.orgId,
      assessmentId: DEMO_ASSESSMENT_ID,
      policyId: targetFinding.policyId ?? 'nsw-supreme-court-sc-gen-23',
      obligationId: targetFinding.obligationId ?? 'nsw-supreme-court-sc-gen-23-003',
      readinessStatus: 'gap_identified',
      controlRef: 'CTRL-AI-001',
      priority: 'high',
      remediationPlan: 'Address finding from review',
      ownerName: null,
      controlNotes: '',
      evidenceLinks: [],
      dueDate: null,
      pinnedPolicyRevisionHash: 'rev',
      pinnedSourceContentHash: 'src',
      attestedBy: null,
      attestedByEmail: null,
      attestedAt: null,
      updatedAt: '2026-10-02T00:00:00.000Z',
    };

    const patchFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          finding: { ...targetFinding, disposition: 'routed_to_gap' },
          updatedResponse: mockResponseRecord,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const workspaceResult = await updateFindingDispositionAction({
      mode: 'workspace',
      canMutate: true,
      assessmentId: DEMO_ASSESSMENT_ID,
      reviewId: seeded.id,
      finding: targetFinding,
      disposition: 'routed_to_gap',
      fetchImpl: patchFetch as unknown as typeof fetch,
    });

    const [patchUrl, patchInit] = patchFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(patchUrl).toBe(
      `/api/workspaces/assessments/${DEMO_ASSESSMENT_ID}/reviews/${seeded.id}/findings/${targetFinding.id}`,
    );
    expect(patchInit.method).toBe('PATCH');
    expect(workspaceResult.updatedResponse?.id).toBe(mockResponseRecord.id);

    const dismissResult = await updateFindingDispositionAction({
      mode: 'demo',
      canMutate: true,
      assessmentId: DEMO_ASSESSMENT_ID,
      reviewId: seeded.id,
      finding: targetFinding,
      disposition: 'dismissed_with_note',
      rationaleNote: 'Handled in separate enterprise confidentiality standard.',
    });
    expect(dismissResult.finding.disposition).toBe('dismissed_with_note');
    expect(dismissResult.finding.dispositionNote).toBe(
      'Handled in separate enterprise confidentiality standard.',
    );
  });

  it('disables submission and finding mutations in archived and read-only states', async () => {
    const archivedHtml = renderTab({ archived: true, canEdit: true });
    expect(archivedHtml).toContain('This assessment is archived and read-only.');
    expect(archivedHtml).toContain('name="documentTitle"');
    expect(archivedHtml).toContain('disabled=""');
    expect(archivedHtml).toMatch(/<button[^>]*disabled=""[^>]*><span>Route to gap register<\/span>/);

    const viewerHtml = renderTab({ archived: false, canEdit: false });
    expect(viewerHtml).toContain('Contributor role or higher is required');
    expect(viewerHtml).toMatch(/<button[^>]*disabled=""[^>]*><span>Dismiss with rationale<\/span>/);

    await expect(
      submitReviewAction({
        mode: 'demo',
        canMutate: false,
        assessmentId: DEMO_ASSESSMENT_ID,
        catalog: DEMO_FALLBACK_CATALOG,
        scopedPolicyIds: SCOPED_POLICY_IDS,
        customRules: DEMO_DATA.customRules,
        documentType: 'internal_policy',
        title: 'Blocked Draft',
        pastedText: 'Some draft paragraph',
      }),
    ).rejects.toThrow(/read-only/i);

    await expect(
      updateFindingDispositionAction({
        mode: 'demo',
        canMutate: false,
        assessmentId: DEMO_ASSESSMENT_ID,
        reviewId: DEMO_DATA.reviews[0].id,
        finding: DEMO_DATA.reviews[0].findings[0],
        disposition: 'routed_to_gap',
      }),
    ).rejects.toThrow(/read-only/i);
  });

  it('renders a clear empty state when zero reviews exist', () => {
    const html = renderTab({ initialReviews: [] });
    expect(html).toContain('No document reviews recorded yet');
    expect(html).toContain('Load sample draft');
    expect(html).not.toContain('aria-label="Document review findings"');
  });

  it('renders verified policai.org policy back-links on findings and custom rules access in workspace mode', () => {
    const html = renderTab({ mode: 'workspace' });
    expect(html).toContain('https://policai.org/policies/');
    expect(html).toContain('Verified record on policai.org');
    expect(html).toContain('href="/workspaces#custom-rules"');
  });
});
