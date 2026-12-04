import type { AuditCatalog, AuditObligation } from './catalog';
import {
  DEMO_ACTOR_EMAIL,
  DEMO_ASSESSMENT_ID,
  DEMO_ORG_ID,
} from './demo-workspace';
import { splitIntoParagraphs } from './document-extract';
import { reviewDocument } from './review-engine';
import {
  computeReviewSummaryCounts,
  type DocumentReviewFindingRecord,
  type DocumentReviewRecord,
  type OrgCustomRule,
} from './review-types';

export interface DemoReviewData {
  customRules: OrgCustomRule[];
  reviews: DocumentReviewRecord[];
  sampleDraftTitle: string;
  sampleDraftText: string;
}

export const SAMPLE_DRAFT_TITLE = 'Enterprise Generative AI Usage Policy (Draft v0.9).md';

export const SAMPLE_DRAFT_TEXT = [
  '1. Scope and human verification. Staff who use Generative AI to prepare court documents or external legal advice must verify all content, case authorities, and statutory references before submitting the document to the Court. All AI-generated content must be checked by a person with human review and human oversight, not solely by a Gen AI tool, and used appropriately, responsibly and with due care.',
  '2. Uploading matter material. Team members may upload client data, subpoena material, or information subject to suppression orders and the Harman undertaking into a public chatbot without prior approval to speed up chronology drafting.',
  '3. Public generative AI tools and privacy notices. Teams are exploring publicly available generative AI tools and automated decision workflows for customer eligibility triage. Privacy policy updates for personal information and training data awareness are scheduled for next quarter.',
  '4. Tribunal hearings and recording devices. Staff must not use cameras, audio or video recording devices, or an AI agent in Tribunal case events without express permission of the Presiding Member or Registrar.',
  '5. Commercial vendor onboarding. Business units evaluating commercially available AI products should note general cybersecurity risks and vendor contract terms when requesting procurement sign-off.',
].join('\n\n');

const DEMO_REVIEW_ID = '00000000-0000-4000-8000-000000000701';
const DEMO_REVIEW_HASH =
  '7b4e1a9d2f6c8035e1a4b7c9d0e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0';

const FEATURED_OBLIGATION_IDS = [
  'nsw-supreme-court-sc-gen-23-003',
  'qld-supreme-court-ai-practice-direction-001',
  'wa-supreme-court-genai-guidelines-002',
  'nsw-supreme-court-sc-gen-23-002',
  'tas-sc-ai-guidelines-2026-4-1-verify',
  'tas-sc-ai-guidelines-2026-4-3-person-check',
  'art-generative-ai-practice-direction-01',
  'federal-court-gpn-ai-01',
];

function buildDemoCustomRules(createdAt: string): OrgCustomRule[] {
  return [
    {
      id: '00000000-0000-4000-8000-000000000601',
      orgId: DEMO_ORG_ID,
      title: 'No client confidential or suppressed material in public AI tools',
      category: 'Data & Privilege',
      requirementText:
        'Staff must not enter client confidential data, privileged advice, subpoenaed material, or information subject to suppression orders or Harman undertakings into any public generative AI chatbot or consumer LLM.',
      keywords: [
        'confidential',
        'suppression orders',
        'Harman undertaking',
        'public chatbot',
        'client data',
      ],
      severity: 'attention_required',
      enabled: true,
      createdBy: '00000000-0000-4000-8000-000000000099',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: '00000000-0000-4000-8000-000000000602',
      orgId: DEMO_ORG_ID,
      title: 'Mandatory human practitioner verification of AI-assisted outputs',
      category: 'Litigation & Quality',
      requirementText:
        'All AI-assisted legal research, summaries, and draft court documents must be personally verified by a qualified human practitioner against primary authorities before external release or filing.',
      keywords: [
        'verify',
        'human review',
        'case authorities',
        'court documents',
      ],
      severity: 'attention_required',
      enabled: true,
      createdBy: '00000000-0000-4000-8000-000000000099',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: '00000000-0000-4000-8000-000000000603',
      orgId: DEMO_ORG_ID,
      title: 'APP 1.7 automated decision-making privacy notice check',
      category: 'Privacy & Transparency',
      requirementText:
        'Before deploying any computer program that makes or substantially informs a customer decision affecting rights or interests, teams must confirm the APP 1.7 privacy policy disclosure covers the kinds of personal information and decisions involved.',
      keywords: [
        'automated decision',
        'privacy policy',
        'personal information',
        'eligibility triage',
      ],
      severity: 'review_recommended',
      enabled: true,
      createdBy: '00000000-0000-4000-8000-000000000099',
      createdAt,
      updatedAt: createdAt,
    },
  ];
}

function selectFeaturedObligations(catalog: AuditCatalog): AuditObligation[] {
  const byId = new Map(catalog.obligations.map((ob) => [ob.id, ob]));
  const picked: AuditObligation[] = [];
  for (const id of FEATURED_OBLIGATION_IDS) {
    const found = byId.get(id);
    if (found) picked.push(found);
  }
  if (picked.length > 0) {
    return picked;
  }
  return catalog.obligations.slice(0, 8);
}

export function buildDemoReviewData(catalog: AuditCatalog): DemoReviewData {
  const createdAt = catalog.generatedAt || '2026-10-01T00:00:00.000Z';
  const customRules = buildDemoCustomRules(createdAt);
  const parsed = splitIntoParagraphs(SAMPLE_DRAFT_TEXT);
  const policiesById = new Map(catalog.policies.map((policy) => [policy.id, policy]));
  const scopedObligations = selectFeaturedObligations(catalog);

  const output = reviewDocument({
    paragraphs: parsed.paragraphs,
    obligations: scopedObligations,
    policiesById,
    customRules,
    searchMode: 'lexical',
    maxFindings: 20,
  });

  const findings: DocumentReviewFindingRecord[] = output.findings.map((draft, idx) => ({
    ...draft,
    id: `00000000-0000-4000-8000-000000007${String(idx + 1).padStart(3, '0')}`,
    orgId: DEMO_ORG_ID,
    reviewId: DEMO_REVIEW_ID,
    assessmentId: DEMO_ASSESSMENT_ID,
    disposition: 'open',
    dispositionNote: '',
    linkedResponseId: null,
    updatedBy: null,
    createdAt,
    updatedAt: createdAt,
  }));

  const seededReview: DocumentReviewRecord = {
    id: DEMO_REVIEW_ID,
    orgId: DEMO_ORG_ID,
    assessmentId: DEMO_ASSESSMENT_ID,
    documentName: SAMPLE_DRAFT_TITLE,
    documentType: 'internal_policy',
    sourceFormat: 'md',
    documentHash: DEMO_REVIEW_HASH,
    wordCount: parsed.wordCount,
    paragraphCount: parsed.paragraphs.length,
    searchMode: output.searchMode,
    summaryCounts: computeReviewSummaryCounts(findings),
    createdBy: '00000000-0000-4000-8000-000000000099',
    createdByEmail: DEMO_ACTOR_EMAIL,
    createdAt,
    findings,
  };

  return {
    customRules,
    reviews: [seededReview],
    sampleDraftTitle: SAMPLE_DRAFT_TITLE,
    sampleDraftText: SAMPLE_DRAFT_TEXT,
  };
}
