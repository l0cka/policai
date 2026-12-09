/* @vitest-environment node */

import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { approvalSubject, type EditorApproval, type EditorPasskey } from '@/lib/approval-subject';
import { softwarePasskey } from '@/test/software-passkey';

const {
  decideSourceReview,
  proposeSourceDecision,
  recordManualSourceReview,
  rejectStagedSource,
  stageSourceCapture,
  stageSourceUrl,
  verifyRegisterRecord,
  getCourtRequirementsForReview,
  reviewCourtRequirement,
  passkeys,
  mailbox,
} = vi.hoisted(() => ({
  decideSourceReview: vi.fn(),
  proposeSourceDecision: vi.fn(),
  stageSourceUrl: vi.fn(),
  stageSourceCapture: vi.fn(),
  recordManualSourceReview: vi.fn(),
  rejectStagedSource: vi.fn(),
  verifyRegisterRecord: vi.fn(),
  getCourtRequirementsForReview: vi.fn(),
  reviewCourtRequirement: vi.fn(),
  passkeys: [] as EditorPasskey[],
  mailbox: [] as EditorApproval[],
}));

vi.mock('@/lib/source-ingest', () => ({
  analyseSourceUrl: vi.fn(),
  auditMcpTool: vi.fn(),
  checkCoverage: vi.fn(),
  normalizeReviewStatus: vi.fn((status?: string) => status),
  decideSourceReview,
  proposeSourceDecision,
  stageSourceCapture,
  stageSourceUrl,
  recordManualSourceReview,
  rejectStagedSource,
  verifyRegisterRecord,
}));

vi.mock('@/lib/data-service', () => ({
  getSourceReviews: vi.fn(),
}));

vi.mock('@/lib/court-requirements', () => ({
  getCourtRequirementsForReview,
  reviewCourtRequirement,
}));

vi.mock('@/lib/editor-approval', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/editor-approval')>()),
  readEditorPasskeys: async () => passkeys,
  fetchEditorApproval: async (subject: string) =>
    mailbox.findLast((approval) => approval.subject === subject) ?? null,
}));

import {
  MAX_THEMES_PER_RECORD,
  MIN_RECORDS_PER_THEME,
  MIN_THEMES_PER_RECORD,
  THEMES,
} from '@/lib/themes';
import {
  handleListThemes,
  handleListCourtRequirementCandidates,
  handleRecordManualSourceReview,
  handleStageSourceCapture,
  handleReviewCourtRequirement,
  handleVerifyRegisterRecord,
} from './tool-handlers';

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalValue(item));
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        sorted[key] = canonicalValue(entry);
      }
    }
    return sorted;
  }
  return value;
}

function actionHash(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonicalValue(payload))).digest('hex');
}

describe('MCP tool handlers', () => {
  beforeEach(() => {
    stageSourceUrl.mockReset();
    stageSourceCapture.mockReset();
    decideSourceReview.mockReset();
    proposeSourceDecision.mockReset();
    recordManualSourceReview.mockReset();
    rejectStagedSource.mockReset();
    verifyRegisterRecord.mockReset();
    getCourtRequirementsForReview.mockReset();
    reviewCourtRequirement.mockReset();
    passkeys.length = 0;
    mailbox.length = 0;
  });

  it('lists and reviews court requirement candidates with an allowlisted Signal reviewer when no passkey is registered', async () => {
    getCourtRequirementsForReview.mockResolvedValue({
      total: 1,
      requirements: [{ id: 'requirement-1' }],
    });
    reviewCourtRequirement.mockResolvedValue({ id: 'requirement-1' });

    await expect(
      handleListCourtRequirementCandidates({ status: 'pending_review' }),
    ).resolves.toEqual({
      total: 1,
      requirements: [{ id: 'requirement-1' }],
    });
    await handleReviewCourtRequirement({
      id: 'requirement-1',
      decision: 'verified',
      reviewer: ' Daniel ',
      notes: 'Compared against paragraph 4.',
    });

    expect(reviewCourtRequirement).toHaveBeenCalledWith({
      id: 'requirement-1',
      decision: 'verified',
      reviewer: 'Daniel',
      notes: 'Compared against paragraph 4.',
      revision: undefined,
    });
  });

  it('forwards reviewer-attributed browser captures without persisting the token', async () => {
    stageSourceCapture.mockResolvedValue({ id: 'source-review-1' });
    const capture = {
      pageTitle: 'Official policy',
      pageText: 'Official policy text with enough content for review.',
      references: ['https://example.gov.au/policy.pdf'],
      capturedAt: new Date().toISOString(),
      capturedBy: 'Jane Reviewer',
      notes: 'Captured from the official page in a controlled browser.',
      linkedDocuments: [
        {
          url: 'https://example.gov.au/policy.pdf',
          filePath: '/tmp/policy.pdf',
        },
      ],
    };

    await handleStageSourceCapture({
      url: 'https://example.gov.au/policy',
      entryKind: 'policy',
      targetRecordId: 'policy-1',
      capture,
    });

    expect(stageSourceCapture).toHaveBeenCalledWith({
      url: 'https://example.gov.au/policy',
      entryKind: 'policy',
      targetRecordId: 'policy-1',
      proposedRecord: undefined,
      replaceTargetSource: undefined,
      notes: undefined,
      actor: 'local-mcp-admin',
      browserCapture: capture,
    });
  });

  it('attributes manual source checks to an allowlisted reviewer when no passkey is registered', async () => {
    recordManualSourceReview.mockResolvedValue({ sourceId: 'dta-media' });

    await handleRecordManualSourceReview({
      sourceId: 'dta-media',
      status: 'checked',
      reviewer: 'Daniel Alkurdi',
      notes: 'Checked in a browser.',
    });

    expect(recordManualSourceReview).toHaveBeenCalledWith({
      sourceId: 'dta-media',
      status: 'checked',
      actor: 'Daniel Alkurdi',
      notes: 'Checked in a browser.',
    });
  });

  it('passes browser inspection evidence through to the manual review record', async () => {
    recordManualSourceReview.mockResolvedValue({ sourceId: 'dta-media' });

    await handleRecordManualSourceReview({
      sourceId: 'dta-media',
      status: 'checked',
      reviewer: 'Daniel',
      notes: 'Reviewed the full listing and checked every current entry.',
      evidence: {
        title: 'Latest news',
        publisher: 'Digital Transformation Agency',
        finalUrl: 'https://www.dta.gov.au/news-and-blogs/latest',
      },
    });

    expect(recordManualSourceReview).toHaveBeenCalledWith({
      sourceId: 'dta-media',
      status: 'checked',
      actor: 'Daniel',
      notes: 'Reviewed the full listing and checked every current entry.',
      evidence: {
        title: 'Latest news',
        publisher: 'Digital Transformation Agency',
        finalUrl: 'https://www.dta.gov.au/news-and-blogs/latest',
      },
    });
  });

  it('rejects manual source checks and court reviews without an allowlisted reviewer when no passkey is registered', async () => {
    await expect(
      handleRecordManualSourceReview({
        sourceId: 'dta-media',
        status: 'checked',
        reviewer: '   ',
      }),
    ).rejects.toThrow('human reviewer identity');

    await expect(
      handleRecordManualSourceReview({
        sourceId: 'dta-media',
        status: 'checked',
        reviewer: 'Random Agent',
      }),
    ).rejects.toThrow('Signal reviewer must be one of: Daniel Alkurdi, Daniel');

    await expect(
      handleReviewCourtRequirement({
        id: 'requirement-1',
        decision: 'verified',
        reviewer: 'Random Agent',
        notes: 'Compared against paragraph 4.',
      }),
    ).rejects.toThrow('Signal reviewer must be one of: Daniel Alkurdi, Daniel');

    expect(recordManualSourceReview).not.toHaveBeenCalled();
    expect(reviewCourtRequirement).not.toHaveBeenCalled();
  });

  it('verifies a named public register record for an allowlisted Signal reviewer when no passkey is registered', async () => {
    verifyRegisterRecord.mockResolvedValue({ id: 'policy-1' });

    await handleVerifyRegisterRecord({
      policyId: 'policy-1',
      reviewer: 'Daniel',
      notes: 'Checked against source.',
    });

    expect(verifyRegisterRecord).toHaveBeenCalledWith({
      policyId: 'policy-1',
      actor: 'Daniel',
      notes: 'Checked against source.',
    });
  });

  it('refuses verify_register_record for a non-allowlisted reviewer', async () => {
    await expect(
      handleVerifyRegisterRecord({
        policyId: 'policy-1',
        reviewer: 'Random Agent',
      }),
    ).rejects.toThrow('Signal reviewer must be one of: Daniel Alkurdi, Daniel');
    expect(verifyRegisterRecord).not.toHaveBeenCalled();
  });

  it('requires passkey-signed approval on verify_register_record, review_court_requirement, and record_manual_source_review once a passkey is registered', async () => {
    const editor = softwarePasskey('Daniel Alkurdi');
    passkeys.push(editor.passkey);

    await expect(
      handleVerifyRegisterRecord({
        policyId: 'policy-1',
        reviewer: 'Daniel',
        notes: 'Checked against source.',
      }),
    ).rejects.toThrow('https://policai.org/approve?subject=verify-register');
    expect(verifyRegisterRecord).not.toHaveBeenCalled();

    await expect(
      handleReviewCourtRequirement({
        id: 'requirement-1',
        decision: 'verified',
        reviewer: 'Daniel',
        notes: 'Compared against paragraph 4.',
      }),
    ).rejects.toThrow('https://policai.org/approve?subject=court-requirement');
    expect(reviewCourtRequirement).not.toHaveBeenCalled();

    await expect(
      handleRecordManualSourceReview({
        sourceId: 'dta-media',
        status: 'checked',
        reviewer: 'Daniel',
        notes: 'Checked in a browser.',
      }),
    ).rejects.toThrow('https://policai.org/approve?subject=manual-source-review');
    expect(recordManualSourceReview).not.toHaveBeenCalled();

    const verifySubject = approvalSubject({
      kind: 'verify-register',
      id: 'policy-1',
      actionHash: actionHash({ policyId: 'policy-1', notes: 'Checked against source.' }),
    });
    mailbox.push(editor.approve(verifySubject));
    verifyRegisterRecord.mockResolvedValue({ id: 'policy-1' });
    await handleVerifyRegisterRecord({
      policyId: 'policy-1',
      reviewer: 'Spoofed Name',
      notes: 'Checked against source.',
    });
    expect(verifyRegisterRecord).toHaveBeenCalledWith({
      policyId: 'policy-1',
      actor: 'Daniel Alkurdi',
      notes: 'Checked against source.',
    });

    const courtSubject = approvalSubject({
      kind: 'court-requirement',
      id: 'requirement-1',
      actionHash: actionHash({
        id: 'requirement-1',
        decision: 'verified',
        notes: 'Compared against paragraph 4.',
        revision: null,
      }),
    });
    mailbox.push(editor.approve(courtSubject));
    reviewCourtRequirement.mockResolvedValue({ id: 'requirement-1' });
    await handleReviewCourtRequirement({
      id: 'requirement-1',
      decision: 'verified',
      reviewer: 'Spoofed Name',
      notes: 'Compared against paragraph 4.',
    });
    expect(reviewCourtRequirement).toHaveBeenCalledWith({
      id: 'requirement-1',
      decision: 'verified',
      reviewer: 'Daniel Alkurdi',
      notes: 'Compared against paragraph 4.',
      revision: undefined,
    });

    const manualSubject = approvalSubject({
      kind: 'manual-source-review',
      id: 'dta-media',
      actionHash: actionHash({
        sourceId: 'dta-media',
        status: 'checked',
        notes: 'Checked in a browser.',
        evidence: null,
      }),
    });
    mailbox.push(editor.approve(manualSubject));
    recordManualSourceReview.mockResolvedValue({ sourceId: 'dta-media' });
    await handleRecordManualSourceReview({
      sourceId: 'dta-media',
      status: 'checked',
      reviewer: 'Spoofed Name',
      notes: 'Checked in a browser.',
    });
    expect(recordManualSourceReview).toHaveBeenCalledWith({
      sourceId: 'dta-media',
      status: 'checked',
      actor: 'Daniel Alkurdi',
      notes: 'Checked in a browser.',
    });

    const trimmedVerifySubject = approvalSubject({
      kind: 'verify-register',
      id: 'policy-trim',
      actionHash: actionHash({ notes: 'Trimmed.', policyId: 'policy-trim' }),
    });
    mailbox.push(editor.approve(trimmedVerifySubject));
    verifyRegisterRecord.mockResolvedValue({ id: 'policy-trim' });
    await handleVerifyRegisterRecord({
      policyId: '  policy-trim  ',
      notes: 'Trimmed.',
    });
    expect(verifyRegisterRecord).toHaveBeenLastCalledWith({
      policyId: 'policy-trim',
      actor: 'Daniel Alkurdi',
      notes: 'Trimmed.',
    });

    const reorderedEvidenceSubject = approvalSubject({
      kind: 'manual-source-review',
      id: 'dta-trim',
      actionHash: actionHash({
        evidence: { title: 'Notice', excerpt: 'Body' },
        notes: 'Canonical.',
        sourceId: 'dta-trim',
        status: 'checked',
      }),
    });
    mailbox.push(editor.approve(reorderedEvidenceSubject));
    recordManualSourceReview.mockResolvedValue({ sourceId: 'dta-trim' });
    await handleRecordManualSourceReview({
      sourceId: '  dta-trim  ',
      status: 'checked',
      notes: 'Canonical.',
      evidence: { excerpt: 'Body', title: 'Notice' } as never,
    });
    expect(recordManualSourceReview).toHaveBeenLastCalledWith({
      sourceId: 'dta-trim',
      status: 'checked',
      actor: 'Daniel Alkurdi',
      notes: 'Canonical.',
      evidence: { excerpt: 'Body', title: 'Notice' },
    });

    const trimmedCourtSubject = approvalSubject({
      kind: 'court-requirement',
      id: 'req-trim',
      actionHash: actionHash({
        revision: { summary: 'Updated', locator: 'Para 4' },
        notes: 'Canonical revision.',
        decision: 'verified',
        id: 'req-trim',
      }),
    });
    mailbox.push(editor.approve(trimmedCourtSubject));
    reviewCourtRequirement.mockResolvedValue({ id: 'req-trim' });
    await handleReviewCourtRequirement({
      id: '  req-trim  ',
      decision: 'verified',
      notes: 'Canonical revision.',
      revision: { locator: 'Para 4', summary: 'Updated' } as never,
    });
    expect(reviewCourtRequirement).toHaveBeenLastCalledWith({
      id: 'req-trim',
      decision: 'verified',
      reviewer: 'Daniel Alkurdi',
      notes: 'Canonical revision.',
      revision: { locator: 'Para 4', summary: 'Updated' },
    });
  });

  it('lists every theme key and label in table order with the theme rules', () => {
    const listing = handleListThemes();

    expect(listing.themes).toHaveLength(THEMES.length);
    expect(listing.themes[0]).toEqual({ key: 'generative-ai', label: 'Generative AI' });
    expect(listing.themes.map(({ key }) => key)).toEqual(THEMES.map(({ key }) => key));
    expect(listing.themes).toEqual(THEMES.map(({ key, label }) => ({ key, label })));
    expect(listing).toEqual({
      themes: listing.themes,
      minThemesPerRecord: MIN_THEMES_PER_RECORD,
      maxThemesPerRecord: MAX_THEMES_PER_RECORD,
      minRecordsPerTheme: MIN_RECORDS_PER_THEME,
    });
  });

  it('derives the listing from the table it reads, keeping only key and label', () => {
    const table = [
      ...THEMES,
      { key: 'new-theme', label: 'New theme', note: 'not listed' },
    ];

    const listing = handleListThemes(table);

    expect(listing.themes).toHaveLength(THEMES.length + 1);
    expect(listing.themes.at(-1)).toEqual({ key: 'new-theme', label: 'New theme' });
  });
});
