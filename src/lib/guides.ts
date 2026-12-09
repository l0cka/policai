import { getPublicCourtRequirements } from '@/lib/court-requirements';
import { getObligations, getPolicies } from '@/lib/data-service';
import type { InstrumentObligation, ObligationModality } from '@/lib/obligations';
import { AUDIT_CTA_ENABLED, AUDIT_URL } from '@/lib/site-nav';
import { sourceUrlsEqual } from '@/lib/source-url';
import type {
  Jurisdiction,
  Policy,
  PolicyDate,
  PolicyStatus,
  PolicyType,
  PublicCourtRequirement,
} from '@/types';

export const GUIDE_SLUGS = [
  'court-ai-rules',
  'privacy-adm-app-1-7',
  'financial-services-ai',
  'government-ai-frameworks',
  'health-and-cyber-ai',
] as const;

export type GuideSlug = (typeof GUIDE_SLUGS)[number];

export interface GuideChecklistItem {
  title: string;
  detail: string;
}

export interface GuideFaqItem {
  question: string;
  answer: string;
}

export interface GuideAuditCta {
  packUrl: string;
  demoUrl: string;
  packLabel: string;
  demoLabel: string;
  heading: string;
  description: string;
}

export interface GuideInstrument {
  id: string;
  title: string;
  jurisdiction: Jurisdiction;
  type: PolicyType;
  status: PolicyStatus;
  effectiveDate: string;
  dates: PolicyDate[];
  agencies: string[];
  description: string;
  sourceUrl: string;
  contentHash: string | null;
  verificationStatus: Policy['verification']['status'];
}

export interface GuideObligation {
  id: string;
  policyId: string;
  policyTitle: string;
  jurisdiction: Jurisdiction;
  actor: string;
  modality: ObligationModality;
  action: string;
  locator: string;
  quote: string;
  sourceUrl: string;
  verificationStatus: 'verified' | 'pending_review';
}

export interface GuideSummary {
  slug: GuideSlug;
  sectorLabel: string;
  title: string;
  shortTitle: string;
  description: string;
  audience: string;
  instrumentCount: number;
  sha256VerifiedCount: number;
  obligationCount: number;
  courtRequirementCount: number;
  jurisdictions: Jurisdiction[];
  auditCta: GuideAuditCta | null;
}

export interface GuideDetail extends GuideSummary {
  executiveSummary: readonly string[];
  registerBoundaryNote: string;
  instruments: readonly GuideInstrument[];
  obligations: readonly GuideObligation[];
  checklist: readonly GuideChecklistItem[];
  faqs: readonly GuideFaqItem[];
}

interface GuideBlueprint {
  slug: GuideSlug;
  sectorLabel: string;
  title: string;
  shortTitle: string;
  description: string;
  audience: string;
  executiveSummary: readonly string[];
  registerBoundaryNote: string;
  packPath: string;
  demoPath: string;
  packLabel: string;
  demoLabel: string;
  ctaHeading: string;
  ctaDescription: string;
  checklist: readonly GuideChecklistItem[];
  faqs: readonly GuideFaqItem[];
  matchesPolicy: (policy: Policy) => boolean;
  includeCourtRequirements?: boolean;
}

const ACTIVE_STATUSES = new Set<PolicyStatus>(['active', 'amended']);

const JURISDICTION_ORDER: Record<Jurisdiction, number> = {
  federal: 0,
  nsw: 1,
  vic: 2,
  qld: 3,
  wa: 4,
  sa: 5,
  tas: 6,
  act: 7,
  nt: 8,
};

const GOVERNMENT_AGENCIES = [
  'digital transformation agency',
  'digital nsw',
  'nsw government',
  'office of digital government',
  'act government',
  'queensland government',
  'department of customer services, open data and small and family business',
  'department of government services',
  'victorian government',
  'public record office victoria',
  'office for ai',
  'south australian government agencies',
  'tasmanian government agencies',
  'digital strategy and services',
  'northern territory government',
  'department of corporate and digital development',
  'australian public service commission',
  'department of finance',
  'data and digital ministers',
];

const FINANCIAL_PATTERN = /\b(asic|apra|accc|financial|prudential|market integrity|corporate|consumer|boards of directors)\b/i;

const HEALTH_CYBER_PATTERN = /\b(health|tga|therapeutic goods|medical|clinical|asd|acsc|cyber|open-weight|agentic ai|essential eight)\b/i;

const MAX_COURT_OBLIGATIONS_SHOWN = 12;

function isActivePolicy(policy: Policy): boolean {
  return ACTIVE_STATUSES.has(policy.status);
}

function isCourtPolicy(policy: Policy): boolean {
  return policy.type === 'practice_note' || policy.themes.includes('courts-tribunals');
}

function policySearchText(policy: Policy): string {
  return [
    policy.id,
    policy.title,
    policy.description,
    ...policy.tags,
    ...policy.agencies,
  ].join(' ');
}

function hasGovernmentAgency(policy: Policy): boolean {
  const agencies = policy.agencies.map((agency) => agency.toLowerCase());
  return agencies.some((agency) =>
    GOVERNMENT_AGENCIES.some((candidate) => agency.includes(candidate)),
  );
}

const GUIDE_BLUEPRINTS: readonly GuideBlueprint[] = [
  {
    slug: 'court-ai-rules',
    sectorLabel: 'Courts & litigation',
    title: 'Australian Court AI Practice Notes & Guidelines',
    shortTitle: 'Court AI rules',
    description:
      'Live primary-source register map of Australian court and tribunal AI practice notes, judicial directions, and verified procedural requirements across federal, state, and territory jurisdictions.',
    audience: 'Litigators, barristers, law firm risk partners, in-house dispute teams, and self-represented litigants',
    executiveSummary: [
      'Australian courts and tribunals have moved rapidly from general cautions to binding practice notes and procedural directions governing generative AI in affidavits, witness statements, expert reports, and written submissions.',
      'Requirements diverge materially across jurisdictions: some courts prohibit entering confidential or non-public material into external AI tools, restrict AI-assisted drafting of evidentiary documents, or require disclosure and verification certificates before filing.',
      'This guide aggregates every live active court and tribunal instrument currently verified in the Policai register alongside extracted primary-source requirements so litigation teams can map obligations before filing.',
    ],
    registerBoundaryNote:
      'This guide maps active primary-source instruments and verified procedural requirements in the Policai register. It is register intelligence and readiness mapping, not legal advice; confirm the current text directly with the relevant court registry before filing.',
    packPath: '/pack?pack=court',
    demoPath: '/demo?preset=court-ai-rules',
    packLabel: 'Build a Court AI Audit Pack',
    demoLabel: 'Explore the Audit sample workspace',
    ctaHeading: 'Freeze a Court AI Audit Pack with SHA-256 provenance',
    ctaDescription:
      'Export every active Australian court and tribunal practice note, verified requirement, and verbatim paragraph pinpoint in HTML, CSV, Markdown, and JSON for firm risk committees or matter files.',
    includeCourtRequirements: true,
    matchesPolicy: (policy) => isActivePolicy(policy) && isCourtPolicy(policy),
    checklist: [
      {
        title: 'Confirm the issuing court or tribunal rule before drafting',
        detail:
          'Check whether the matter sits in a jurisdiction with binding restrictions on affidavits, witness statements, character references, or expert reports, and record the effective version date.',
      },
      {
        title: 'Verify every authority, citation, and quotation against official reports',
        detail:
          'Ensure a human practitioner checks every case name, pinpoint paragraph, legislative provision, and factual record independently of any generative AI output.',
      },
      {
        title: 'Protect confidential, suppressed, and Harman-obligated material',
        detail:
          'Do not enter court-ordered confidential documents, family law records, or material subject to implied undertakings into consumer or unapproved AI tools that retain or train on prompts.',
      },
      {
        title: 'Check disclosure and expert-witness instruction duties',
        detail:
          'Verify whether leave or written disclosure is required when AI is used in expert reports or submissions, and brief experts on the applicable practice note before engagement.',
      },
      {
        title: 'Maintain a matter-level AI usage and verification log',
        detail:
          'Keep a reproducible record of which tools were permitted, which documents were checked, and which version of the court practice note applied at the filing date.',
      },
    ],
    faqs: [
      {
        question: 'Do Australian courts ban generative AI outright?',
        answer:
          'No single national ban applies across all courts, but multiple Australian courts prohibit using generative AI to draft or alter evidentiary documents such as affidavits or witness statements, or restrict uploading confidential court material into external AI services. Each court practice note sets its own scope and exceptions.',
      },
      {
        question: 'How does Policai verify court requirements shown here?',
        answer:
          'Every court requirement displayed in the register is bound to the exact SHA-256 content hash and official URL of the issuing court document and carries a verbatim quote and paragraph locator reviewed against that source.',
      },
      {
        question: 'Does this guide replace reading the court practice note or obtaining legal advice?',
        answer:
          'No. Policai provides primary-source register intelligence and readiness mapping. Practitioners and litigants must verify the current published practice note on the issuing court website and seek qualified legal advice where needed.',
      },
    ],
  },
  {
    slug: 'privacy-adm-app-1-7',
    sectorLabel: 'Privacy & ADM',
    title: 'Privacy Act APP 1.7–1.9 Automated Decision-Making Transparency',
    shortTitle: 'Privacy Act & ADM',
    description:
      'Primary-source register mapping of the Privacy and Other Legislation Amendment Act 2024, OAIC APP 1.7–1.9 automated decision-making transparency guidance, and Australian public and commercial AI privacy guidance.',
    audience: 'Privacy officers, general counsel, product and data governance leads, and APP entities deploying AI',
    executiveSummary: [
      'Schedule 1 Part 15 of the Privacy and Other Legislation Amendment Act 2024 inserts Australian Privacy Principles 1.7 to 1.9, requiring APP entities to disclose specified automated decision-making information in their APP privacy policies where computer programs make or substantially and directly assist in making covered decisions.',
      'Alongside the statutory text, the Office of the Australian Information Commissioner (OAIC) has published dedicated guidance on APP 1.7–1.9 transparency, commercially available AI products, and training generative AI models, complemented by state privacy guidance such as OVIC resources in Victoria.',
      'This guide connects live active privacy and automated decision-making instruments in the Policai register to practical readiness checks so privacy and compliance teams can inventory AI-assisted decisions ahead of operational reviews.',
    ],
    registerBoundaryNote:
      'This guide provides primary-source register intelligence and readiness mapping for Australian privacy and automated decision-making instruments. It is not legal advice; obtain qualified Australian legal advice on APP entity applicability and commencement timing.',
    packPath: '/pack?who=privacy_act_entity',
    demoPath: '/demo?preset=privacy-adm-app-1-7&tab=review',
    packLabel: 'Build a Private Sector & Privacy Audit Pack',
    demoLabel: 'Review AI policies in the Audit demo',
    ctaHeading: 'Map your privacy policy against APP 1.7–1.9 obligations',
    ctaDescription:
      'Generate a private-sector Audit Pack scoped to Australian Privacy Act ADM provisions and OAIC guidance, or test document review workflows in the live Audit demo.',
    matchesPolicy: (policy) => {
      if (!isActivePolicy(policy) || isCourtPolicy(policy)) return false;
      if (policy.themes.includes('privacy-data')) return true;
      if (
        policy.themes.includes('automated-decisions') &&
        !policy.themes.includes('financial-sector')
      ) {
        return true;
      }
      return false;
    },
    checklist: [
      {
        title: 'Inventory computer programs that make or substantially assist covered decisions',
        detail:
          'Catalogue automated scoring, eligibility, triage, pricing, fraud, HR, and AI-assisted workflows that use personal information and could reasonably be expected to significantly affect individual rights or interests.',
      },
      {
        title: 'Map personal information categories fed into each automated workflow',
        detail:
          'Record the kinds of personal and sensitive information used by each system so privacy policy disclosures match actual production inputs rather than high-level assumptions.',
      },
      {
        title: 'Distinguish fully automated decisions from human-in-the-loop assistance',
        detail:
          'Document which decisions are made solely by computer programs and which involve a computer program doing something substantially and directly related to making the decision.',
      },
      {
        title: 'Review commercial AI vendor data handling and training clauses',
        detail:
          'Check commercial AI subscriptions against OAIC guidance on commercially available AI products, including prompt retention, secondary model training, cross-border disclosure, and accuracy controls.',
      },
      {
        title: 'Establish a privacy policy update and evidence-retention cadence',
        detail:
          'Link AI deployment approvals to privacy policy change control so newly launched automated features trigger APP 1.7–1.9 review before release.',
      },
    ],
    faqs: [
      {
        question: 'Which organisations should track APP 1.7–1.9?',
        answer:
          'APP entities regulated under the Privacy Act 1988 (Cth) that arrange for computer programs—including rules-based systems as well as AI models—to make or substantially and directly assist in making decisions affecting individuals.',
      },
      {
        question: 'Does APP 1.7 apply only to generative AI or large language models?',
        answer:
          'No. The statutory wording refers to a computer program making, or doing a thing substantially and directly related to making, a covered decision. Readiness inventories should cover traditional machine learning, scoring engines, and deterministic automation alongside generative AI.',
      },
      {
        question: 'How can teams keep track of updated OAIC guidance or Privacy Act reforms?',
        answer:
          'Every instrument listed in this guide links to its live Policai register record and official source URL with SHA-256 verification metadata. Policai Audit workspaces also track source-level drift against frozen obligation baselines.',
      },
    ],
  },
  {
    slug: 'financial-services-ai',
    sectorLabel: 'Financial services',
    title: 'Financial Services, APRA & ASIC AI Governance',
    shortTitle: 'Financial services AI',
    description:
      'Primary-source Australian register index of APRA and ASIC AI governance publications, market integrity rules for AI-enabled trading, frontier cyber resilience guidance, and national adoption baselines.',
    audience: 'Chief risk officers, AFSL and APRA-regulated entity compliance teams, model risk committees, and board audit committees',
    executiveSummary: [
      'Australian financial regulators have focused on operational resilience, third-party concentration risk, algorithmic and AI-enabled market conduct, and board-level cyber oversight rather than waiting for standalone AI statutes.',
      'Active register instruments span ASIC market integrity rule amendments for AI-enabled and automated trading, joint APRA–ASIC roundtable insights on frontier AI resilience, APRA prudential communications, ASD frontier cyber risk guidance for financial system resilience, and national Essential AI Practices.',
      'This guide brings those primary sources together with structured readiness checks so financial institutions can map existing prudential, market integrity, and governance controls to AI deployments.',
    ],
    registerBoundaryNote:
      'This guide maps active primary-source financial sector and national AI governance instruments tracked in the Policai register. It is register intelligence and readiness mapping, not legal advice, financial advice, or prudential advice.',
    packPath: '/pack?who=financial_services',
    demoPath: '/demo?preset=financial-services-ai',
    packLabel: 'Build a Financial Services Audit Pack',
    demoLabel: 'Explore the Audit sample workspace',
    ctaHeading: 'Prepare board-ready financial services AI governance packs',
    ctaDescription:
      'Generate a pre-scoped Financial Services Audit Pack anchored to APRA, ASIC, ASD, and national primary sources with SHA-256 verification and print-ready board summaries.',
    matchesPolicy: (policy) => {
      if (!isActivePolicy(policy) || isCourtPolicy(policy)) return false;
      if (policy.themes.includes('financial-sector')) return true;
      if (
        policy.id === 'guidance-for-ai-adoption' ||
        policy.id === 'new-ai-frontier-cyber-threat-guidance-for-boards-of-director' ||
        policy.id === 'federal-privacy-and-other-legislation-amendment-act-2024'
      ) {
        return true;
      }
      return FINANCIAL_PATTERN.test(policySearchText(policy));
    },
    checklist: [
      {
        title: 'Assign accountable executive and board oversight for AI risk',
        detail:
          'Map AI systems to existing governance committees, model risk frameworks, and board cyber reporting lines rather than managing AI tools in informal business-unit silos.',
      },
      {
        title: 'Test automated trading, credit, and customer-impacting models pre-deployment',
        detail:
          'Document pre-trade controls, kill switches, validation evidence, and ongoing monitoring for AI-enabled trading, advice-support, claims, or credit decision workflows.',
      },
      {
        title: 'Assess third-party and frontier AI concentration risks',
        detail:
          'Map material AI model providers and cloud dependencies into third-party operational resilience registers, incident escalation playbooks, and exit or fallback testing.',
      },
      {
        title: 'Harden cyber controls against frontier AI-assisted threats',
        detail:
          'Review credential hygiene, privilege boundaries, vulnerability patching speed, and board incident escalation against APRA–ASIC and ASD frontier AI cyber security advisories.',
      },
      {
        title: 'Align customer transparency and privacy disclosures with AI use cases',
        detail:
          'Verify whether AI-assisted customer decisions trigger Privacy Act APP 1.7–1.9 disclosures or existing consumer protection and fair-dealing documentation duties.',
      },
    ],
    faqs: [
      {
        question: 'Do APRA and ASIC regulate AI through new AI-only Acts or existing frameworks?',
        answer:
          'Current active publications in the register show APRA and ASIC applying existing prudential, operational resilience, governance, and market integrity obligations—and amending targeted market integrity rules—to address AI-enabled trading, third-party reliance, and frontier cyber risks.',
      },
      {
        question: 'Why are ASD frontier cyber guidance and Privacy Act APP 1.7 included alongside APRA and ASIC records?',
        answer:
          'Regulated financial entities operate across overlapping obligations: ASD frontier AI guidance explicitly addresses financial system resilience, and APP entities in financial services must map automated customer decisions under the Privacy Act 1988.',
      },
      {
        question: 'Can this guide be cited as prudential or legal advice for a board paper?',
        answer:
          'No. Use this guide as a primary-source index and readiness checklist, cite the official APRA, ASIC, ASD, or legislative sources directly, and obtain qualified legal or regulatory advice for entity-specific determinations.',
      },
    ],
  },
  {
    slug: 'government-ai-frameworks',
    sectorLabel: 'Public sector',
    title: 'Australian Government (DTA) & State AI Frameworks',
    shortTitle: 'Government AI frameworks',
    description:
      'Live primary-source register map of the Commonwealth DTA Policy for the Responsible Use of AI in Government, AI technical standards, NSW AI Assessment Framework, and Victorian, Queensland, WA, SA, TAS, ACT, and NT public-sector frameworks.',
    audience: 'Commonwealth and state agency accountable officials, procurement officers, public-sector AI vendors, and assurance teams',
    executiveSummary: [
      'Public-sector AI governance in Australia spans a national intergovernmental assurance framework, mandatory Commonwealth requirements issued by the Digital Transformation Agency (DTA), and distinct state and territory assurance and operational policies across NSW, Victoria, Queensland, Western Australia, South Australia, Tasmania, the ACT, and the Northern Territory.',
      'Both government agencies and private-sector vendors supplying AI tools into government must navigate accountable-official sign-offs, public AI transparency statements, risk self-assessments (such as the NSW AIAF, Queensland FAIRA, and WA assurance toolkit), procurement clauses, and lifecycle technical standards.',
      'This guide indexes every live active Commonwealth, state, and territory public-sector AI instrument in the Policai register so agencies and government suppliers can compare requirements across jurisdictions from one verified baseline.',
    ],
    registerBoundaryNote:
      'This guide compiles active public-sector AI instruments verified in the Policai register for governance and procurement readiness mapping. It is not legal advice or official departmental advice; confirm agency-specific circulars and exemptions with the administering department.',
    packPath: '/pack?who=commonwealth_entity,state_entity',
    demoPath: '/demo?preset=government-ai-frameworks',
    packLabel: 'Build a Government AI Audit Pack',
    demoLabel: 'Explore the Audit sample workspace',
    ctaHeading: 'Generate a cross-jurisdictional Government AI Audit Pack',
    ctaDescription:
      'Bundle DTA Commonwealth policy requirements, state assurance frameworks, and verified obligations into a SHA-256-provenanced baseline for agency assurance or tender responses.',
    matchesPolicy: (policy) => {
      if (!isActivePolicy(policy) || isCourtPolicy(policy)) return false;
      if (policy.themes.includes('public-sector')) return true;
      return hasGovernmentAgency(policy);
    },
    checklist: [
      {
        title: 'Confirm entity classification and mandatory policy scope',
        detail:
          'Identify whether the deploying body is a non-corporate Commonwealth entity, corporate Commonwealth entity, or state/territory agency subject to mandatory circulars such as DTA policy or NSW Circular DCS-2026-02.',
      },
      {
        title: 'Designate an accountable official and publish required transparency statements',
        detail:
          'Verify whether an accountable official must be notified or named publicly and ensure agency AI transparency statements stay aligned with deployed use cases.',
      },
      {
        title: 'Complete the jurisdiction-specific AI risk or assurance assessment',
        detail:
          'Run the required pre-deployment assurance artefact—such as NSW AIAF, Queensland FAIRA, WA AI Assurance Framework, or NT/ACT self-assessment—and retain signed risk acceptance records.',
      },
      {
        title: 'Check procurement, recordkeeping, and technical standard obligations',
        detail:
          'Align vendor contracts and technical architecture with the Australian Government AI Technical Standard, its Agentic AI Addendum, NSW AI Procurement Essentials, and applicable public recordkeeping rules.',
      },
      {
        title: 'Enforce staff guidance on public versus enterprise generative AI tools',
        detail:
          'Maintain clear acceptable-use boundaries preventing personal, cabinet, or protected government information from being entered into unapproved public generative AI tools.',
      },
    ],
    faqs: [
      {
        question: 'Do Commonwealth DTA AI rules automatically bind state agencies or private vendors?',
        answer:
          'The DTA Policy for the Responsible Use of AI in Government binds in-scope Commonwealth entities directly, while state and territory governments enforce their own frameworks (such as the NSW AI Operational Policy and AIAF). Private vendors are affected through procurement requirements, assurance questionnaires, and contract terms when supplying agencies.',
      },
      {
        question: 'Which jurisdictions are represented in this guide?',
        answer:
          'This guide resolves live active public-sector instruments across Federal (Commonwealth), New South Wales, Victoria, Queensland, Western Australia, South Australia, Tasmania, the Australian Capital Territory, and the Northern Territory directly from the Policai register.',
      },
      {
        question: 'How does Policai keep state and federal frameworks up to date?',
        answer:
          'Policai monitors official government publishers and records SHA-256 hashes of fetched primary-source pages and documents. When a source changes, it is flagged for editorial review rather than silently overwritten.',
      },
    ],
  },
  {
    slug: 'health-and-cyber-ai',
    sectorLabel: 'Health & cyber security',
    title: 'Healthcare/TGA Medical AI & ASD Cyber Security Guidance',
    shortTitle: 'Health & cyber AI',
    description:
      'Primary-source Australian register map of ASD and ACSC AI cyber security guidance, open-weight and agentic AI operational security controls, national Essential AI Practices, and healthcare/TGA medical AI readiness considerations.',
    audience: 'CISOs, security architects, healthcare and medtech compliance teams, AI platform engineers, and clinical governance leads',
    executiveSummary: [
      'Deploying AI in clinical, health-adjacent, or high-assurance Australian environments combines technical security controls with high-consequence safety, privacy, and software lifecycle accountability.',
      'In the live Policai register, the Australian Signals Directorate (ASD) and Australian Cyber Security Centre (ACSC) have published an extensive suite of active operational guidelines covering open-weight AI models, agentic AI harnesses, AI misalignment risks, securing AI APIs and credentials, cloud AI usage policies, and frontier model cyber impacts, alongside the National AI Centre Essential AI Practices.',
      'Healthcare and medtech teams assessing Therapeutic Goods Administration (TGA) Software as a Medical Device (SaMD) pathways, clinical safety cases, and sensitive health-data handling can pair those sector regulatory reviews with the live ASD/ACSC technical security baseline tracked here.',
    ],
    registerBoundaryNote:
      'This guide maps active ASD/ACSC AI cyber security guidelines and national AI adoption standards currently verified in the Policai register, paired with healthcare/TGA readiness prompts. It is register intelligence and readiness mapping, not legal advice or clinical or regulatory advice; check TGA medical device guidance directly for SaMD classifications.',
    packPath: '/pack?sector=health-cyber',
    demoPath: '/demo?preset=health-and-cyber-ai&tab=review',
    packLabel: 'Build a Health & Cyber AI Audit Pack',
    demoLabel: 'Test policy review in the Audit demo',
    ctaHeading: 'Audit your AI security & health-sector readiness controls',
    ctaDescription:
      'Export a Health-scoped Audit Pack anchored to ASD/ACSC AI cyber security guidelines and national Essential AI Practices, or test internal AI policies against primary sources in the Audit demo.',
    matchesPolicy: (policy) => {
      if (!isActivePolicy(policy) || isCourtPolicy(policy)) return false;
      if (policy.themes.includes('cyber-security')) return true;
      if (policy.id === 'guidance-for-ai-adoption') return true;
      return HEALTH_CYBER_PATTERN.test(policySearchText(policy));
    },
    checklist: [
      {
        title: 'Classify clinical or therapeutic functionality before deployment',
        detail:
          'Determine early whether an AI tool informs, diagnoses, triages, or monitors clinical care in a way that triggers TGA Software as a Medical Device (SaMD) regulation, clinical safety review, or human clinician verification.',
      },
      {
        title: 'Harden AI services, API keys, and tenant boundaries',
        detail:
          'Apply ASD guidance on protecting AI services: enforce least-privilege access, rotate and isolate credentials, log prompts and model access, and segment sensitive health or operational data from external training pipelines.',
      },
      {
        title: 'Verify provenance and isolation for open-weight AI models',
        detail:
          'Follow ASD open-weight AI guidelines by checking model artefact provenance, scanning weights and serving dependencies, sandboxing inference runtimes, and establishing patching and rollback plans.',
      },
      {
        title: 'Constrain agentic AI harnesses and prompt-injection exposure',
        detail:
          'Apply ASD agentic AI and misalignment guidance: restrict tool permissions, require human approval for consequential actions, isolate untrusted external inputs, and test failure modes before production rollout.',
      },
      {
        title: 'Maintain an AI usage policy and cyber incident response playbook',
        detail:
          'Document permitted models, shadow-AI controls, and AI-specific incident escalation paths consistent with the ASD Blueprint for Secure Cloud and Essential AI Practices.',
      },
    ],
    faqs: [
      {
        question: 'Why are ASD cyber security and open-weight AI guidelines grouped with healthcare AI readiness?',
        answer:
          'Healthcare and clinical organisations handle high-sensitivity personal health information and safety-critical workflows. Applying ASD/ACSC guidance on securing AI services, open-weight models, and agentic harnesses forms the technical security baseline alongside clinical governance and TGA SaMD assessment.',
      },
      {
        question: 'Are TGA medical device determinations included as register records here?',
        answer:
          'Only active instruments verified in the Policai register are listed in the Live Primary Instruments table below—Policai never fabricates register records. Healthcare teams should consult TGA official guidance directly for medical device classification while using this guide for verified national AI cyber and governance baselines.',
      },
      {
        question: 'How does ASD guidance address open-weight and agentic AI systems?',
        answer:
          'Active ASD/ACSC publications in the register provide dedicated controls for selecting, hosting, and monitoring open-weight models, constraining agentic AI harnesses against prompt injection and over-privileged actions, and managing AI misalignment and API credential risks.',
      },
    ],
  },
];

function effectiveDateTimestamp(policy: Policy): number {
  const raw =
    typeof policy.effectiveDate === 'string'
      ? policy.effectiveDate
      : policy.effectiveDate.toISOString();
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function effectiveDateString(policy: Policy): string {
  return typeof policy.effectiveDate === 'string'
    ? policy.effectiveDate
    : policy.effectiveDate.toISOString().slice(0, 10);
}

function comparePoliciesDeterministically(left: Policy, right: Policy): number {
  const dateDiff = effectiveDateTimestamp(right) - effectiveDateTimestamp(left);
  if (dateDiff !== 0) return dateDiff;
  const jurisdictionDiff =
    JURISDICTION_ORDER[left.jurisdiction] - JURISDICTION_ORDER[right.jurisdiction];
  if (jurisdictionDiff !== 0) return jurisdictionDiff;
  return left.id.localeCompare(right.id);
}

function compareObligationsDeterministically(
  left: GuideObligation,
  right: GuideObligation,
): number {
  if (left.verificationStatus !== right.verificationStatus) {
    return left.verificationStatus === 'verified' ? -1 : 1;
  }
  const policyDiff = left.policyId.localeCompare(right.policyId);
  if (policyDiff !== 0) return policyDiff;
  const locatorDiff = left.locator.localeCompare(right.locator, undefined, {
    numeric: true,
  });
  if (locatorDiff !== 0) return locatorDiff;
  return left.id.localeCompare(right.id);
}

function toGuideInstrument(policy: Policy): GuideInstrument {
  return {
    id: policy.id,
    title: policy.title,
    jurisdiction: policy.jurisdiction,
    type: policy.type,
    status: policy.status,
    effectiveDate: effectiveDateString(policy),
    dates: policy.dates,
    agencies: [...policy.agencies],
    description: policy.description,
    sourceUrl: policy.verification.source.url || policy.sourceUrl,
    contentHash: policy.verification.source.contentHash ?? null,
    verificationStatus: policy.verification.status,
  };
}

function buildAuditCta(
  blueprint: GuideBlueprint,
  auditCtaEnabled: boolean,
): GuideAuditCta | null {
  if (!auditCtaEnabled) return null;
  return {
    packUrl: `${AUDIT_URL}${blueprint.packPath}`,
    demoUrl: `${AUDIT_URL}${blueprint.demoPath}`,
    packLabel: blueprint.packLabel,
    demoLabel: blueprint.demoLabel,
    heading: blueprint.ctaHeading,
    description: blueprint.ctaDescription,
  };
}

function selectRepresentativeCourtObligations(
  requirements: readonly PublicCourtRequirement[],
  activePolicyIds: ReadonlySet<string>,
): { totalCount: number; featured: GuideObligation[] } {
  const matching = requirements.filter((requirement) =>
    activePolicyIds.has(requirement.policyId),
  );
  const allMapped: GuideObligation[] = matching
    .map((requirement) => ({
      id: requirement.id,
      policyId: requirement.policyId,
      policyTitle: requirement.policy.title,
      jurisdiction: requirement.policy.jurisdiction,
      actor: requirement.actor,
      modality: requirement.modality,
      action: requirement.action,
      locator: requirement.source.locator,
      quote: requirement.source.quote,
      sourceUrl: requirement.source.url,
      verificationStatus: 'verified' as const,
    }))
    .sort(compareObligationsDeterministically);

  const featured: GuideObligation[] = [];
  const seenPolicies = new Set<string>();
  for (const item of allMapped) {
    if (featured.length >= MAX_COURT_OBLIGATIONS_SHOWN) break;
    if (!seenPolicies.has(item.policyId)) {
      seenPolicies.add(item.policyId);
      featured.push(item);
    }
  }
  for (const item of allMapped) {
    if (featured.length >= MAX_COURT_OBLIGATIONS_SHOWN) break;
    if (!featured.some((existing) => existing.id === item.id)) {
      featured.push(item);
    }
  }

  return { totalCount: allMapped.length, featured };
}

function resolveGuideFromData(
  blueprint: GuideBlueprint,
  policies: readonly Policy[],
  obligations: readonly InstrumentObligation[],
  courtRequirements: readonly PublicCourtRequirement[],
  auditCtaEnabled: boolean,
): GuideDetail {
  const matchedPolicies = policies
    .filter((policy) => blueprint.matchesPolicy(policy))
    .sort(comparePoliciesDeterministically);

  const instruments = matchedPolicies.map(toGuideInstrument);
  const policyById = new Map(matchedPolicies.map((policy) => [policy.id, policy]));
  const activePolicyIds = new Set(matchedPolicies.map((policy) => policy.id));

  const sha256VerifiedCount = instruments.filter((instrument) =>
    Boolean(instrument.contentHash),
  ).length;

  const jurisdictions = [...new Set(instruments.map((instrument) => instrument.jurisdiction))].sort(
    (left, right) => JURISDICTION_ORDER[left] - JURISDICTION_ORDER[right],
  );

  const instrumentObligations: GuideObligation[] = obligations
    .flatMap((obligation) => {
      if (obligation.verification.status === 'rejected') return [];
      const policy = policyById.get(obligation.policyId);
      if (!policy) return [];
      const currentHash = policy.verification.source.contentHash;
      const currentUrl = policy.verification.source.url || policy.sourceUrl;
      if (
        !currentHash ||
        currentHash !== obligation.source.contentHash ||
        !sourceUrlsEqual(currentUrl, obligation.source.url)
      ) {
        return [];
      }
      return [
        {
          id: obligation.id,
          policyId: obligation.policyId,
          policyTitle: policy.title,
          jurisdiction: policy.jurisdiction,
          actor: obligation.actor,
          modality: obligation.modality,
          action: obligation.action,
          locator: obligation.source.locator,
          quote: obligation.source.quote,
          sourceUrl: obligation.source.url,
          verificationStatus:
            obligation.verification.status === 'verified'
              ? ('verified' as const)
              : ('pending_review' as const),
        },
      ];
    })
    .sort(compareObligationsDeterministically);

  const courtSelection = blueprint.includeCourtRequirements
    ? selectRepresentativeCourtObligations(courtRequirements, activePolicyIds)
    : { totalCount: 0, featured: [] as GuideObligation[] };

  const combinedObligations = blueprint.includeCourtRequirements
    ? [...courtSelection.featured, ...instrumentObligations]
    : instrumentObligations;

  const obligationCount = blueprint.includeCourtRequirements
    ? courtSelection.totalCount + instrumentObligations.length
    : instrumentObligations.length;

  return {
    slug: blueprint.slug,
    sectorLabel: blueprint.sectorLabel,
    title: blueprint.title,
    shortTitle: blueprint.shortTitle,
    description: blueprint.description,
    audience: blueprint.audience,
    executiveSummary: blueprint.executiveSummary,
    registerBoundaryNote: blueprint.registerBoundaryNote,
    instrumentCount: instruments.length,
    sha256VerifiedCount,
    obligationCount,
    courtRequirementCount: courtSelection.totalCount,
    jurisdictions,
    auditCta: buildAuditCta(blueprint, auditCtaEnabled),
    instruments,
    obligations: combinedObligations,
    checklist: blueprint.checklist,
    faqs: blueprint.faqs,
  };
}

export function isGuideSlug(value: string): value is GuideSlug {
  return (GUIDE_SLUGS as readonly string[]).includes(value);
}

export async function getGuides(options?: {
  auditCtaEnabled?: boolean;
}): Promise<GuideSummary[]> {
  const [policies, obligations, courtRequirements] = await Promise.all([
    getPolicies(),
    getObligations(),
    getPublicCourtRequirements(),
  ]);
  const auditCtaEnabled = options?.auditCtaEnabled ?? AUDIT_CTA_ENABLED;
  return GUIDE_BLUEPRINTS.map((blueprint) => {
    const detail = resolveGuideFromData(
      blueprint,
      policies,
      obligations,
      courtRequirements,
      auditCtaEnabled,
    );
    return {
      slug: detail.slug,
      sectorLabel: detail.sectorLabel,
      title: detail.title,
      shortTitle: detail.shortTitle,
      description: detail.description,
      audience: detail.audience,
      instrumentCount: detail.instrumentCount,
      sha256VerifiedCount: detail.sha256VerifiedCount,
      obligationCount: detail.obligationCount,
      courtRequirementCount: detail.courtRequirementCount,
      jurisdictions: detail.jurisdictions,
      auditCta: detail.auditCta,
    };
  });
}

export async function getGuideBySlug(
  slug: string,
  options?: { auditCtaEnabled?: boolean },
): Promise<GuideDetail | null> {
  if (!isGuideSlug(slug)) return null;
  const blueprint = GUIDE_BLUEPRINTS.find((entry) => entry.slug === slug);
  if (!blueprint) return null;
  const [policies, obligations, courtRequirements] = await Promise.all([
    getPolicies(),
    getObligations(),
    blueprint.includeCourtRequirements
      ? getPublicCourtRequirements()
      : Promise.resolve([]),
  ]);
  const auditCtaEnabled = options?.auditCtaEnabled ?? AUDIT_CTA_ENABLED;
  return resolveGuideFromData(
    blueprint,
    policies,
    obligations,
    courtRequirements,
    auditCtaEnabled,
  );
}
