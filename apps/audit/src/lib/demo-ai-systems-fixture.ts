import type { AiSystemRecord } from './ai-systems-types';
import { DEMO_ASSESSMENT_ID, DEMO_ORG_ID } from './demo-workspace';
import type { AssessmentDetail } from './workspace';

const DEMO_SEEDED_REVIEW_ID = '00000000-0000-4000-8000-000000000701';

function pickExistingObligations(
  availableIds: ReadonlySet<string>,
  preferred: readonly string[],
  fallbackPool: readonly string[],
  minimumCount: number,
): string[] {
  const picked: string[] = [];
  const seen = new Set<string>();

  for (const id of preferred) {
    if (!availableIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    picked.push(id);
  }

  for (const id of fallbackPool) {
    if (picked.length >= minimumCount) break;
    if (!availableIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    picked.push(id);
  }

  return picked;
}

export function buildDemoAiSystems(
  detail: AssessmentDetail,
  reviewIds: readonly string[] = [DEMO_SEEDED_REVIEW_ID],
): AiSystemRecord[] {
  const orgId = detail.assessment.orgId || DEMO_ORG_ID;
  const assessmentId = detail.assessment.id || DEMO_ASSESSMENT_ID;
  const createdAt = detail.assessment.createdAt || '2026-10-01T00:00:00.000Z';
  const updatedAt = detail.assessment.updatedAt || '2026-10-15T00:00:00.000Z';

  const availableObligationIds = new Set(
    detail.responses.map((response) => response.obligationId),
  );
  const openDriftPolicyIds = new Set(
    detail.driftEvents
      .filter((event) => event.acknowledgedAt === null)
      .map((event) => event.policyId),
  );

  const driftedObligationIds = detail.responses
    .filter(
      (response) =>
        response.readinessStatus === 'drift_review_required' ||
        openDriftPolicyIds.has(response.policyId),
    )
    .map((response) => response.obligationId);

  const nonDriftedObligationIds = detail.responses
    .filter(
      (response) =>
        response.readinessStatus !== 'drift_review_required' &&
        !openDriftPolicyIds.has(response.policyId),
    )
    .map((response) => response.obligationId);

  const allObligationIds = detail.responses.map((response) => response.obligationId);
  const primaryReviewIds = reviewIds.length > 0 ? [reviewIds[0]] : [];

  const litigationObligations = pickExistingObligations(
    availableObligationIds,
    [
      'federal-court-gpn-ai-01',
      'federal-court-gpn-ai-02',
      'nsw-supreme-court-sc-gen-23-003',
      'vic-supreme-court-sc-gen-25-003',
      'qld-supreme-court-ai-practice-direction-001',
    ],
    [...driftedObligationIds, ...allObligationIds],
    3,
  );

  const claimsObligations = pickExistingObligations(
    availableObligationIds,
    [
      'instrument:federal-privacy-and-other-legislation-amendment-act-2024',
      'instrument:oaic-app-1-7-adm-transparency-guidance',
      'instrument:apra-ai-industry-letter-2026',
      'instrument:oaic-guidance-commercial-ai-products',
    ],
    [...nonDriftedObligationIds, ...allObligationIds],
    3,
  );

  const intakeObligations = pickExistingObligations(
    availableObligationIds,
    [
      'nsw-supreme-court-sc-gen-23-002',
      'nsw-supreme-court-sc-gen-23-003',
      'wa-supreme-court-genai-guidelines-002',
      'instrument:oaic-guidance-commercial-ai-products',
    ],
    [...driftedObligationIds, ...allObligationIds],
    3,
  );

  const precedentObligations = pickExistingObligations(
    availableObligationIds,
    [
      'instrument:voluntary-ai-safety-standard',
      'vic-supreme-court-sc-gen-25-001',
      'sa-courts-genai-guidelines-001',
    ],
    nonDriftedObligationIds,
    2,
  );

  return [
    {
      id: '00000000-0000-4000-8000-000000000802',
      orgId,
      assessmentId,
      name: 'Claims Eligibility Triage Model',
      vendor: 'Southern Cross Data Science (Internal)',
      modelOrPlatform: 'Azure ML Sydney — Gradient Boosted Triage v3.4',
      deploymentStatus: 'production',
      riskTier: 'critical',
      ownerName: 'Chief Privacy Officer',
      ownerEmail: 'cpo@southerncross-sample.com.au',
      dataClassification: 'personal_information',
      usesAdmApp17: true,
      purposeSummary:
        'Scores incoming consumer claims and routes eligibility queues for underwriter review; materially informs customer entitlement decisions subject to Privacy Act APP 1.7–1.9 disclosure governance.',
      linkedObligationIds: claimsObligations,
      linkedReviewIds: primaryReviewIds,
      lastReviewedAt: updatedAt,
      createdAt,
      updatedAt,
    },
    {
      id: '00000000-0000-4000-8000-000000000801',
      orgId,
      assessmentId,
      name: 'Litigation Drafting Copilot',
      vendor: 'LexAssist Enterprise AU',
      modelOrPlatform: 'Private Sydney LLM Workspace (Zero-Retention)',
      deploymentStatus: 'production',
      riskTier: 'high',
      ownerName: 'Head of Litigation',
      ownerEmail: 'litigation.lead@southerncross-sample.com.au',
      dataClassification: 'court_restricted',
      usesAdmApp17: false,
      purposeSummary:
        'Assists disputes lawyers with chronology extraction, transcript summarisation, and first-draft outlines for Federal and State court proceedings with mandatory practitioner verification.',
      linkedObligationIds: litigationObligations,
      linkedReviewIds: primaryReviewIds,
      lastReviewedAt: updatedAt,
      createdAt,
      updatedAt,
    },
    {
      id: '00000000-0000-4000-8000-000000000803',
      orgId,
      assessmentId,
      name: 'Client Matter Intake Assistant',
      vendor: 'HarbourFlow Legal Tech',
      modelOrPlatform: 'Claude Enterprise (Sydney AU Residency)',
      deploymentStatus: 'pilot',
      riskTier: 'high',
      ownerName: 'General Counsel',
      ownerEmail: 'general.counsel@southerncross-sample.com.au',
      dataClassification: 'confidential_client',
      usesAdmApp17: false,
      purposeSummary:
        'Structures client conflict-check briefs, engagement scoping notes, and confidential matter intake packets inside a zero-training enterprise boundary.',
      linkedObligationIds: intakeObligations,
      linkedReviewIds: primaryReviewIds,
      lastReviewedAt: updatedAt,
      createdAt,
      updatedAt,
    },
    {
      id: '00000000-0000-4000-8000-000000000804',
      orgId,
      assessmentId,
      name: 'Internal Precedent Search',
      vendor: 'Southern Cross Knowledge Ops',
      modelOrPlatform: 'Private RAG Search Index (De-identified Precedents)',
      deploymentStatus: 'production',
      riskTier: 'low',
      ownerName: 'CISO — AI Risk',
      ownerEmail: 'ciso@southerncross-sample.com.au',
      dataClassification: 'internal',
      usesAdmApp17: false,
      purposeSummary:
        'Semantic search across de-identified internal clause banks, board templates, and practice guides; excludes personal information and court-restricted filings.',
      linkedObligationIds: precedentObligations,
      linkedReviewIds: [],
      lastReviewedAt: updatedAt,
      createdAt,
      updatedAt,
    },
  ];
}
