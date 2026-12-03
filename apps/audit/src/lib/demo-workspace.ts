import { addDaysIso } from './analytics';
import type {
  AuditCatalog,
  AuditCatalogPolicy,
  AuditObligation,
  AuditRuleScope,
} from './catalog';
import { fetchAuditCatalog } from './catalog';
import type { RemediationPriority } from './taxonomy';
import {
  makeInstrumentObligationId,
  type AssessmentDetail,
  type AttestationEventRecord,
  type DriftEventRecord,
  type EvidenceLink,
  type ObligationResponseRecord,
  type ReadinessStatus,
} from './workspace';

export const DEMO_ORG_ID = '00000000-0000-4000-8000-000000000001';
export const DEMO_ASSESSMENT_ID = '00000000-0000-4000-8000-000000000101';
export const DEMO_ORG_NAME =
  'Southern Cross Financial & Legal Services Pty Ltd (Sample Workspace)';
export const DEMO_ASSESSMENT_TITLE =
  'FY2026 Enterprise & Litigation AI Governance Readiness (Sample)';
export const DEMO_ASSESSMENT_REF = 'AI-GOV-2026-Q4';
export const DEMO_ACTOR_EMAIL = 'auditor@southerncross-sample.com.au';

export const DEMO_FALLBACK_CATALOG: AuditCatalog = {
  "catalogVersion": "9c4f2a8b1d7e503f6a91b8c2d4e7f013a5b6c8d9e0f1a2b3c4d5e6f7a8b9c0d1",
  "generatedAt": "2026-10-01T00:00:00.000Z",
  "policies": [
    {
      "id": "federal-privacy-and-other-legislation-amendment-act-2024",
      "title": "Privacy and Other Legislation Amendment Act 2024",
      "jurisdiction": "federal",
      "type": "legislation",
      "status": "active",
      "themes": [
        "privacy-data",
        "automated-decisions",
        "transparency-disclosure"
      ],
      "sourceUrl": "https://www.legislation.gov.au/C2024A00128/asmade/text",
      "checkedAt": "2026-10-01",
      "revisionHash": "1438985b7c2d166ad2ec033f84aa277792e911bfc914882104e1684bb06c82db",
      "sourceContentHash": "cba0aeb32de70d951426884a20c7a467ae59ccedc3d1ced32830462ec5f6d7a4"
    },
    {
      "id": "oaic-guidance-commercial-ai-products",
      "title": "OAIC guidance on privacy and the use of commercially available AI products",
      "jurisdiction": "federal",
      "type": "guideline",
      "status": "active",
      "themes": [
        "privacy-data",
        "generative-ai"
      ],
      "sourceUrl": "https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/guidance-on-privacy-and-the-use-of-commercially-available-ai-products",
      "checkedAt": "2026-10-01",
      "revisionHash": "2900c134391b3c0b9f4820bad9bb015015fc674c5d5d2fff6e1483ec0a789080",
      "sourceContentHash": "42d7071aa6bcebaed5be4acdf9ab7f00a0ed2fc270bc0bde2279e02aaca929bb"
    },
    {
      "id": "oaic-app-1-7-adm-transparency-guidance",
      "title": "OAIC guidance on APP 1.7–1.9 transparency for automated decision-making",
      "jurisdiction": "federal",
      "type": "guideline",
      "status": "active",
      "themes": [
        "automated-decisions",
        "privacy-data",
        "transparency-disclosure"
      ],
      "sourceUrl": "https://www.oaic.gov.au/__data/assets/pdf_file/0021/269013/APP-1.7-1.9-Transparency-Obligation-Fact-Sheet.PDF",
      "checkedAt": "2026-10-01",
      "revisionHash": "5af9fc971b9fb5a192a48dd965a66ff645a8e39e2bbf5ec92b47c955f2d03761",
      "sourceContentHash": "34c81081beaa697eda7307320cec738a3e8259dee866706db770eb962874ba48"
    },
    {
      "id": "apra-ai-industry-letter-2026",
      "title": "APRA Letter to Industry on Artificial Intelligence (AI)",
      "jurisdiction": "federal",
      "type": "guideline",
      "status": "active",
      "themes": [
        "ai-governance",
        "cyber-security",
        "financial-sector",
        "frontier-ai"
      ],
      "sourceUrl": "https://www.apra.gov.au/apra-letter-to-industry-on-artificial-intelligence-ai",
      "checkedAt": "2026-10-01",
      "revisionHash": "4a75a33ba58292b96540ff82811e773f168cbc01d6f56289cfb2b8f9dba3adf4",
      "sourceContentHash": "587624849530da69e3e4d446ba93c83b514b0ac532c627c2a2664e5fddf7ef80"
    },
    {
      "id": "voluntary-ai-safety-standard",
      "title": "Voluntary AI Safety Standard",
      "jurisdiction": "federal",
      "type": "standard",
      "status": "superseded",
      "themes": [
        "human-oversight",
        "responsible-ai",
        "risk-assurance",
        "standards",
        "transparency-disclosure"
      ],
      "sourceUrl": "https://www.industry.gov.au/publications/voluntary-ai-safety-standard",
      "checkedAt": "2026-10-01",
      "revisionHash": "ed26b4eb12c47b4427d900e2c5779438c16728b0104f4c13e208a6b91ede262a",
      "sourceContentHash": "06850384f800e08e2e5e6d7e84eb19508ff34da5495fc82e8d7615a64c336d5f"
    },
    {
      "id": "federal-court-gpn-ai",
      "title": "GPN-AI — Use of Generative Artificial Intelligence",
      "jurisdiction": "federal",
      "type": "practice_note",
      "status": "active",
      "themes": [
        "courts-tribunals",
        "generative-ai",
        "transparency-disclosure"
      ],
      "sourceUrl": "https://www.fedcourt.gov.au/law-and-practice/practice-documents/practice-notes/gpn-ai",
      "checkedAt": "2026-10-01",
      "revisionHash": "dc273d961e3aedda8a51d0ef867e467f5ff25bcf443c8dbad793fdf604b129bb",
      "sourceContentHash": "3ea3f9b8c96454eeeceee3f67ab4fc8fe170b303f36381eafd892de01101ba22"
    },
    {
      "id": "art-generative-ai-practice-direction",
      "title": "Administrative Review Tribunal (Generative AI) Practice Direction 2026",
      "jurisdiction": "federal",
      "type": "practice_note",
      "status": "active",
      "themes": [
        "courts-tribunals",
        "generative-ai",
        "transparency-disclosure"
      ],
      "sourceUrl": "https://www.art.gov.au/sites/default/files/2026-08/Administrative%20Review%20Tribunal%20%28Generative%20AI%29%20Practice%20Direction.pdf",
      "checkedAt": "2026-10-01",
      "revisionHash": "e4a718d49502673854fdbbbce5e92412ee79dbcd16290ea47ca553e78756644e",
      "sourceContentHash": "0c870bd4ff1236cd4747703e46aa7fa2bb8ef7caee265461c18448887769f051"
    },
    {
      "id": "nsw-supreme-court-sc-gen-23",
      "title": "SC Gen 23 — Use of Artificial Intelligence in Court Proceedings",
      "jurisdiction": "nsw",
      "type": "practice_note",
      "status": "active",
      "themes": [
        "courts-tribunals",
        "transparency-disclosure"
      ],
      "sourceUrl": "https://supremecourt.nsw.gov.au/documents/Practice-and-Procedure/Practice-Notes/general/current/PN_SC_Gen_23.pdf",
      "checkedAt": "2026-10-01",
      "revisionHash": "36cedecd9922e3b9b7c42abc16526c82db929c8fc66998254147d79dc206621d",
      "sourceContentHash": "8e87e71ecfcd9d3ada6cd1cf3ec8b3abd36e9dd2f51e68cc5c649db6eb01bbab"
    },
    {
      "id": "nsw-artificial-intelligence-assessment-framework",
      "title": "NSW AI Assessment Framework",
      "jurisdiction": "nsw",
      "type": "framework",
      "status": "active",
      "themes": [
        "public-sector",
        "risk-assurance"
      ],
      "sourceUrl": "https://www.digital.nsw.gov.au/policy/artificial-intelligence/ai-governance-assurance-and-frameworks/nsw-ai-assessment-framework",
      "checkedAt": "2026-10-01",
      "revisionHash": "8878de45086366a26a7295d631d3929b206d831c82accabddc59a3386502e284",
      "sourceContentHash": "6d373725751ca709b059a1aa9c3f8f83bce09d658af06894c27903a38a49ce62"
    },
    {
      "id": "vic-supreme-court-sc-gen-25",
      "title": "Practice Note SC GEN 25 — Use of Artificial Intelligence by Court Users",
      "jurisdiction": "vic",
      "type": "practice_note",
      "status": "active",
      "themes": [
        "courts-tribunals",
        "generative-ai"
      ],
      "sourceUrl": "https://www.supremecourt.vic.gov.au/areas/legal-resources/practice-notes/sc-gen-25-the-use-of-artificial-intelligence-by-court-users",
      "checkedAt": "2026-10-01",
      "revisionHash": "a6c86d30635d05d4adb0041e4497f23dc7ec24885ee03ce44a3e71920b114077",
      "sourceContentHash": "1cc117fd39f533dc70443141da5073b3edbcc3c13b5a20b7032f024d52e5c22b"
    },
    {
      "id": "vic-ovic-enterprise-generative-ai-guidance",
      "title": "Use of enterprise Generative AI tools in the Victorian public sector",
      "jurisdiction": "vic",
      "type": "guideline",
      "status": "active",
      "themes": [
        "cyber-security",
        "generative-ai",
        "privacy-data",
        "public-sector"
      ],
      "sourceUrl": "https://ovic.vic.gov.au/privacy/resources-for-organisations/use-of-enterprise-generative-ai-tools-in-the-victorian-public-sector",
      "checkedAt": "2026-10-01",
      "revisionHash": "7d1d676eaae6eed8d83840f5f03c92b23800b2672e8cd8e54ed6a3170c1969ce",
      "sourceContentHash": "e0c1f74ec6e55c47d3b806410cb415add75765b6620ed729b6d0508b4c0481d5"
    },
    {
      "id": "qld-supreme-court-ai-practice-direction",
      "title": "Practice Direction 5 of 2025 - Accuracy of References in Submissions",
      "jurisdiction": "qld",
      "type": "practice_note",
      "status": "active",
      "themes": [
        "courts-tribunals",
        "transparency-disclosure"
      ],
      "sourceUrl": "https://www.courts.qld.gov.au/__data/assets/pdf_file/0010/882064/sc-pd-5-pf-2025.pdf",
      "checkedAt": "2026-10-01",
      "revisionHash": "26466f0be0cc404fe8f294c324f53d9c4e8812bd8891d9bac05e4fb15f4c84b4",
      "sourceContentHash": "400251380baf927c289d6c8e974b5d330b160904260f47b968670ccabc4b8a72"
    },
    {
      "id": "queensland-ai-governance-policy",
      "title": "Artificial intelligence governance policy",
      "jurisdiction": "qld",
      "type": "policy",
      "status": "active",
      "themes": [
        "ai-governance",
        "public-sector",
        "risk-assurance"
      ],
      "sourceUrl": "https://www.forgov.qld.gov.au/information-technology/queensland-government-enterprise-architecture-qgea/qgea-directions-and-guidance/qgea-policies-standards-and-guidelines/artificial-intelligence-governance-policy",
      "checkedAt": "2026-10-01",
      "revisionHash": "80772ff120d8a0d300db556c06c6962093639c8908511baf450beea272a12cd0",
      "sourceContentHash": "8adfe2aa27c0fee22b7fe9cebfb0dd6751808c734f625e034cd9687398a5c896"
    },
    {
      "id": "wa-supreme-court-genai-guidelines",
      "title": "Guidelines for the use of generative AI",
      "jurisdiction": "wa",
      "type": "practice_note",
      "status": "active",
      "themes": [
        "courts-tribunals",
        "generative-ai",
        "legal-practice",
        "self-represented-litigants",
        "transparency-disclosure"
      ],
      "sourceUrl": "https://www.supremecourt.wa.gov.au/_files/Guidelines%20for%20the%20Use%20of%20Generative%20Artificial%20Intelligence.pdf",
      "checkedAt": "2026-10-01",
      "revisionHash": "916ee879a4b6de2798a7d8b1b5ddb8c0131a77a9de6c151c6b0d63b25a40dfb4",
      "sourceContentHash": "e24334d7a4fd060df81ef65580112139eac5bd0f2cac509f877c53e2cc6c57de"
    },
    {
      "id": "sa-courts-genai-guidelines",
      "title": "Guidelines for the use of Generative AI in South Australian courts",
      "jurisdiction": "sa",
      "type": "practice_note",
      "status": "active",
      "themes": [
        "courts-tribunals",
        "generative-ai",
        "legal-practice"
      ],
      "sourceUrl": "https://www.courts.sa.gov.au/2026/01/19/supreme-court-issues-guidelines-for-the-use-of-generative-ai",
      "checkedAt": "2026-10-01",
      "revisionHash": "94c9dc8833d9c320300d3e4d87cc3cb2ca6eb4d2aec7d93f5edfed3678ddf8f1",
      "sourceContentHash": "a7f1be221ae5a2941be1ad56f133cd12168bcb84e843d737a02cb3d8f14b6c03"
    },
    {
      "id": "tas-supreme-court-ai-guidelines-2026",
      "title": "Guidelines for the Use of Generative Artificial Intelligence",
      "jurisdiction": "tas",
      "type": "practice_note",
      "status": "active",
      "themes": [
        "courts-tribunals",
        "generative-ai",
        "legal-practice"
      ],
      "sourceUrl": "https://supremecourt-tas-gov-au.assets.ionatahosting.net/uploads/2026/10/No-14-of-2026-AI-Guidelines-for-Court-Users.pdf",
      "checkedAt": "2026-10-01",
      "revisionHash": "9ca66fb863def5120d03e5596aea48185bbccaec660fd39630bb08a68d232808",
      "sourceContentHash": "8d4b2d5d6d616db124bbd9587ed34615cdc0147f0db31e63d709976efa19f4b7"
    },
    {
      "id": "act-ai-policy",
      "title": "ACT Government Artificial Intelligence Policy",
      "jurisdiction": "act",
      "type": "policy",
      "status": "active",
      "themes": [
        "responsible-ai",
        "risk-assurance"
      ],
      "sourceUrl": "https://www.act.gov.au/open/act-government-artificial-intelligence-policy",
      "checkedAt": "2026-10-01",
      "revisionHash": "0e09bcfe6c2497260f9873d0aed75ed83f3891de1352295b1b01c1a882f21878",
      "sourceContentHash": "cdb34c27962256f29f47b043df0ec0ff21fe9231071c6db8b29e1e9eecb9e6d7"
    },
    {
      "id": "nt-artificial-intelligence-assurance-framework",
      "title": "Artificial Intelligence Assurance Framework",
      "jurisdiction": "nt",
      "type": "framework",
      "status": "active",
      "themes": [
        "public-sector",
        "risk-assurance"
      ],
      "sourceUrl": "https://dcdd.nt.gov.au/publications/artificial-intelligence-assurance-framework",
      "checkedAt": "2026-10-01",
      "revisionHash": "fb06d7aa4fd89d0e8185e6f835d52f663db0fa1f702bc25716db0748f517bdc2",
      "sourceContentHash": "863904a4dfab42630c44d318b42a2fa748e8d47d84c4200b532686fc10a39ed3"
    }
  ],
  "ruleScopes": [
    {
      "policyId": "federal-privacy-and-other-legislation-amendment-act-2024",
      "kind": "rule",
      "legalForce": "binding",
      "appliesTo": [
        "privacy_act_entity"
      ],
      "scope": {
        "quote": "1.7 Without limiting subclause 1.3, the APP privacy policy of an APP entity must contain the information covered by subclause 1.8 if: (a) the entity has arranged for a computer program to make, or do a thing that is substantially and directly related to making, a decision; and…",
        "pinpoint": "Sch 1 Pt 15 item 88 (APP 1.7)",
        "url": "https://www.legislation.gov.au/C2024A00128/asmade/2024-12-10/text/1/epub/OEBPS/document_1/document_1.html"
      }
    },
    {
      "policyId": "oaic-guidance-commercial-ai-products",
      "kind": "rule",
      "legalForce": "expectation",
      "appliesTo": [
        "privacy_act_entity"
      ],
      "scope": {
        "quote": "This guidance is intended to assist organisations to comply with their privacy obligations when using commercially available AI products, and to assist with selection of an appropriate product.",
        "pinpoint": "Who is this guidance for?",
        "url": "https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/guidance-on-privacy-and-the-use-of-commercially-available-ai-products"
      }
    },
    {
      "policyId": "oaic-app-1-7-adm-transparency-guidance",
      "kind": "rule",
      "legalForce": "expectation",
      "appliesTo": [
        "privacy_act_entity"
      ],
      "scope": {
        "quote": "This fact sheet is intended to help APP entities implement new Australian Privacy Principle (APP) 1 transparency obligations under APP 1.7-1.9, with respect to the usage of computer programs to make or inform decisions (transparency obligation).",
        "pinpoint": "p 1",
        "url": "https://www.oaic.gov.au/__data/assets/pdf_file/0021/269013/APP-1.7-1.9-Transparency-Obligation-Fact-Sheet.PDF"
      }
    },
    {
      "policyId": "apra-ai-industry-letter-2026",
      "kind": "rule",
      "legalForce": "expectation",
      "appliesTo": [
        "financial_services"
      ],
      "scope": {
        "quote": "APRA requires regulated entities to ensure appropriate risk management of AI, including setting risk appetite, managing AI related exposures, and ensuring appropriate oversight and accountability.",
        "pinpoint": "Letter (To: All APRA-regulated entities)",
        "url": "https://www.apra.gov.au/apra-letter-to-industry-on-artificial-intelligence-ai"
      }
    },
    {
      "policyId": "voluntary-ai-safety-standard",
      "kind": "rule",
      "legalForce": "voluntary",
      "appliesTo": [
        "any_organisation"
      ],
      "scope": {
        "quote": "The Voluntary AI Safety Standard gives practical guidance to all Australian organisations on how to safely and responsibly use and innovate with artificial intelligence (AI).",
        "pinpoint": "Overview",
        "url": "https://www.industry.gov.au/publications/voluntary-ai-safety-standard"
      }
    },
    {
      "policyId": "federal-court-gpn-ai",
      "kind": "rule",
      "legalForce": "binding",
      "appliesTo": [
        "court_user"
      ],
      "scope": {
        "quote": "3.1 This Practice Note applies to all persons who appear before or file documents with the Court. That includes litigants, whether they have legal representation or not.",
        "pinpoint": "para 3.1",
        "url": "https://www.fedcourt.gov.au/law-and-practice/practice-documents/practice-notes/gpn-ai"
      }
    },
    {
      "policyId": "art-generative-ai-practice-direction",
      "kind": "rule",
      "legalForce": "binding",
      "appliesTo": [
        "court_user"
      ],
      "scope": {
        "quote": "The Administrative Review Tribunal (Common Procedures) Practice Direction 2026 prohibits the use of cameras and audio or video recording or transmission devices (including an Artificial Intelligence (AI) agent) in Tribunal case events without the express permission of the Presiding Member or Registrar.",
        "pinpoint": "paragraph 1.8, Note 3",
        "url": "https://www.art.gov.au/sites/default/files/2026-08/Administrative%20Review%20Tribunal%20%28Generative%20AI%29%20Practice%20Direction.pdf"
      }
    },
    {
      "policyId": "nsw-supreme-court-sc-gen-23",
      "kind": "rule",
      "legalForce": "binding",
      "appliesTo": [
        "court_user"
      ],
      "scope": {
        "quote": "This Practice Note was issued on 28 January 2025, commences on 3 February 2025 and will apply to all proceedings from that date.",
        "pinpoint": "para 1",
        "url": "https://supremecourt.nsw.gov.au/documents/Practice-and-Procedure/Practice-Notes/general/current/PN_SC_Gen_23.pdf"
      }
    },
    {
      "policyId": "nsw-artificial-intelligence-assessment-framework",
      "kind": "rule",
      "legalForce": "government_mandatory",
      "appliesTo": [
        "state_entity"
      ],
      "scope": {
        "quote": "All NSW Government agencies must comply with the NSW AI Operational Policy and apply the AI Assessment Framework when required, under Department of Customer Service Circular DCS-2026-02.",
        "pinpoint": "Overview",
        "url": "https://www.digital.nsw.gov.au/policy/artificial-intelligence/ai-governance-assurance-and-frameworks/nsw-ai-assessment-framework"
      }
    },
    {
      "policyId": "vic-supreme-court-sc-gen-25",
      "kind": "rule",
      "legalForce": "binding",
      "appliesTo": [
        "court_user"
      ],
      "scope": {
        "quote": "2.2 This Practice Note applies to all Court users.",
        "pinpoint": "para 2.2",
        "url": "https://www.supremecourt.vic.gov.au/areas/legal-resources/practice-notes/sc-gen-25-the-use-of-artificial-intelligence-by-court-users"
      }
    },
    {
      "policyId": "vic-ovic-enterprise-generative-ai-guidance",
      "kind": "rule",
      "legalForce": "expectation",
      "appliesTo": [
        "state_entity"
      ],
      "scope": {
        "quote": "For the purpose of this guidance, VPS organisations are organisations subject to Parts 3 and 4 of the Privacy and Data Protection Act 2014.",
        "pinpoint": "Definitions",
        "url": "https://ovic.vic.gov.au/privacy/resources-for-organisations/use-of-enterprise-generative-ai-tools-in-the-victorian-public-sector"
      }
    },
    {
      "policyId": "qld-supreme-court-ai-practice-direction",
      "kind": "rule",
      "legalForce": "binding",
      "appliesTo": [
        "court_user"
      ],
      "scope": {
        "quote": "5. For written submissions to the Court, the person or persons who take responsibility for the contents of the document (the responsible person(s)) must be identified by name at the end of the document.",
        "pinpoint": "para 5",
        "url": "https://www.courts.qld.gov.au/__data/assets/pdf_file/0010/882064/sc-pd-5-pf-2025.pdf"
      }
    },
    {
      "policyId": "queensland-ai-governance-policy",
      "kind": "rule",
      "legalForce": "government_mandatory",
      "appliesTo": [
        "state_entity"
      ],
      "scope": {
        "quote": "This policy applies to all Queensland Government departments (as defined by the Public Sector Act 2022).",
        "pinpoint": "Application",
        "url": "https://www.forgov.qld.gov.au/information-technology/queensland-government-enterprise-architecture-qgea/qgea-directions-and-guidance/qgea-policies-standards-and-guidelines/artificial-intelligence-governance-policy"
      }
    },
    {
      "policyId": "wa-supreme-court-genai-guidelines",
      "kind": "rule",
      "legalForce": "expectation",
      "appliesTo": [
        "court_user"
      ],
      "scope": {
        "quote": "These guidelines concern the use of artificial intelligence (AI) in proceedings before the Supreme Court of Western Australia. They are intended to assist all those involved in proceedings, including lawyers, non-lawyers, self-represented litigants in civil and criminal proceedings and expert witnesses.",
        "pinpoint": "para 1",
        "url": "https://www.supremecourt.wa.gov.au/_files/Guidelines%20for%20the%20Use%20of%20Generative%20Artificial%20Intelligence.pdf"
      }
    },
    {
      "policyId": "sa-courts-genai-guidelines",
      "kind": "rule",
      "legalForce": "binding",
      "appliesTo": [
        "court_user"
      ],
      "scope": {
        "quote": "The guidelines will apply to proceedings in the Supreme Court, District Court, Magistrates Court, Youth Court, Environment, Resources and Development Court and the Court of Disputed Returns.",
        "pinpoint": "Media release",
        "url": "https://www.courts.sa.gov.au/2026/01/19/supreme-court-issues-guidelines-for-the-use-of-generative-ai"
      }
    },
    {
      "policyId": "tas-supreme-court-ai-guidelines-2026",
      "kind": "rule",
      "legalForce": "expectation",
      "appliesTo": [
        "court_user"
      ],
      "scope": {
        "quote": "Any person who uses Gen AI to prepare a document must verify all content before submitting the document to the Court.",
        "pinpoint": "para 4.1",
        "url": "https://supremecourt-tas-gov-au.assets.ionatahosting.net/uploads/2026/10/No-14-of-2026-AI-Guidelines-for-Court-Users.pdf"
      }
    },
    {
      "policyId": "act-ai-policy",
      "kind": "rule",
      "legalForce": "government_mandatory",
      "appliesTo": [
        "state_entity"
      ],
      "scope": {
        "quote": "To comply with the policy, directorates must provide bi-annual summaries of their AI initiatives…",
        "pinpoint": "Reporting",
        "url": "https://www.act.gov.au/__data/assets/pdf_file/0010/2931382/ACT-Government-Artificial-Intelligence-Policy.pdf"
      }
    },
    {
      "policyId": "nt-artificial-intelligence-assurance-framework",
      "kind": "rule",
      "legalForce": "government_mandatory",
      "appliesTo": [
        "state_entity"
      ],
      "scope": {
        "quote": "The framework is to be used when NT Government agencies or government owned corporations are designing, building or using AI-enabled systems.",
        "pinpoint": "Purpose",
        "url": "https://dcdd.nt.gov.au/publications/artificial-intelligence-assurance-framework"
      }
    }
  ],
  "obligations": [
    {
      "id": "federal-court-gpn-ai-01",
      "policyId": "federal-court-gpn-ai",
      "domain": "courts",
      "actor": "Any person using Generative AI in connection with proceedings",
      "modality": "must",
      "action": "Use Generative AI appropriately, responsibly and with due care.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "responsible use",
        "administration of justice"
      ],
      "source": {
        "url": "https://www.fedcourt.gov.au/law-and-practice/practice-documents/practice-notes/gpn-ai",
        "contentHash": "3ea3f9b8c96454eeeceee3f67ab4fc8fe170b303f36381eafd892de01101ba22",
        "locator": "paragraph 1.4",
        "quote": "It is fundamental to the administration of justice that Generative AI must be used appropriately, responsibly and with due care."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "federal-court-gpn-ai-02",
      "policyId": "federal-court-gpn-ai",
      "domain": "courts",
      "actor": "Any person who uses Generative AI",
      "modality": "will",
      "action": "Have a basic understanding of the capabilities, limitations and risks of Generative AI.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "competence",
        "understanding of technology"
      ],
      "source": {
        "url": "https://www.fedcourt.gov.au/law-and-practice/practice-documents/practice-notes/gpn-ai",
        "contentHash": "3ea3f9b8c96454eeeceee3f67ab4fc8fe170b303f36381eafd892de01101ba22",
        "locator": "paragraph 2.1(a)",
        "quote": "(a) Any person who uses Generative AI will have a basic understanding of its capabilities, and its limitations and risks."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "federal-court-gpn-ai-03",
      "policyId": "federal-court-gpn-ai",
      "domain": "courts",
      "actor": "Users of Generative AI",
      "modality": "must_not",
      "action": "Use Generative AI in a way that adversely affects the administration of justice.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "administration of justice"
      ],
      "source": {
        "url": "https://www.fedcourt.gov.au/law-and-practice/practice-documents/practice-notes/gpn-ai",
        "contentHash": "3ea3f9b8c96454eeeceee3f67ab4fc8fe170b303f36381eafd892de01101ba22",
        "locator": "paragraph 2.1(b)",
        "quote": "(b) Any use of Generative AI must not adversely affect the administration of justice. This requires users of Generative AI to be guided by, and act in accordance with, their existing legal and professional responsibilities."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "federal-court-gpn-ai-04",
      "policyId": "federal-court-gpn-ai",
      "domain": "courts",
      "actor": "Users of Generative AI",
      "modality": "must",
      "action": "Be guided by, and act in accordance with, their existing legal and professional responsibilities when using Generative AI.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "professional responsibilities",
        "legal obligations"
      ],
      "source": {
        "url": "https://www.fedcourt.gov.au/law-and-practice/practice-documents/practice-notes/gpn-ai",
        "contentHash": "3ea3f9b8c96454eeeceee3f67ab4fc8fe170b303f36381eafd892de01101ba22",
        "locator": "paragraph 2.1(b)",
        "quote": "This requires users of Generative AI to be guided by, and act in accordance with, their existing legal and professional responsibilities."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "art-generative-ai-practice-direction-01",
      "policyId": "art-generative-ai-practice-direction",
      "domain": "courts",
      "actor": "Persons involved in proceedings in the Tribunal",
      "modality": "must_not",
      "action": "Use cameras or audio or video recording or transmission devices (including an AI agent) in Tribunal case events.",
      "conditions": [],
      "exceptions": [
        "With the express permission of the Presiding Member or Registrar"
      ],
      "topics": [
        "recording",
        "AI agents",
        "case events"
      ],
      "source": {
        "url": "https://www.art.gov.au/sites/default/files/2026-08/Administrative%20Review%20Tribunal%20%28Generative%20AI%29%20Practice%20Direction.pdf",
        "contentHash": "0c870bd4ff1236cd4747703e46aa7fa2bb8ef7caee265461c18448887769f051",
        "locator": "paragraph 1.8, Note 3",
        "quote": "The Administrative Review Tribunal (Common Procedures) Practice Direction 2026 prohibits the use of cameras and audio or video recording or transmission devices (including an Artificial Intelligence (AI) agent) in Tribunal case events without the express permission of the Presiding Member or Registrar."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "art-generative-ai-practice-direction-02",
      "policyId": "art-generative-ai-practice-direction",
      "domain": "courts",
      "actor": "All persons involved in proceedings in the Tribunal",
      "modality": "should",
      "action": "Expect that there may be consequences where Generative AI is used inconsistently with the Practice Direction or a Tribunal order or direction.",
      "conditions": [
        "Where Generative AI is used in a way that is inconsistent with the Practice Direction, or with an order or direction of the Tribunal"
      ],
      "exceptions": [],
      "topics": [
        "consequences",
        "non-compliance"
      ],
      "source": {
        "url": "https://www.art.gov.au/sites/default/files/2026-08/Administrative%20Review%20Tribunal%20%28Generative%20AI%29%20Practice%20Direction.pdf",
        "contentHash": "0c870bd4ff1236cd4747703e46aa7fa2bb8ef7caee265461c18448887769f051",
        "locator": "paragraph 1.11",
        "quote": "Where Generative AI is used in way that is inconsistent with this Practice Direction, or with an order or direction of the Tribunal, all persons should expect that there may be consequences."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "nsw-supreme-court-sc-gen-23-001",
      "policyId": "nsw-supreme-court-sc-gen-23",
      "domain": "courts",
      "actor": "legal practitioners and unrepresented parties",
      "modality": "should",
      "action": "Be aware of the limits, risks and shortcomings of any particular Gen AI program which they use, which may include: hallucinations (apparently plausible, authoritative and coherent responses that are inaccurate or fictitious, including false citations and fabricated legislative, case or other secondary references); dependence on the quality and reach of underlying data sets (which may include misinformation, selective or incomplete data, data that is not up to date or data not relevant in New South Wales or Australia); biased or inaccurate output; the automatic addition of prompts and interactions to the large language model database unless disabled; the lack of adequate safeguards for confidentiality, privacy or legal professional privilege in material submitted to a public Gen AI chatbot; and data that may have been obtained in breach of copyright.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "awareness",
        "risks"
      ],
      "source": {
        "url": "https://supremecourt.nsw.gov.au/documents/Practice-and-Procedure/Practice-Notes/general/current/PN_SC_Gen_23.pdf",
        "contentHash": "8e87e71ecfcd9d3ada6cd1cf3ec8b3abd36e9dd2f51e68cc5c649db6eb01bbab",
        "locator": "paragraph 7",
        "quote": "Legal practitioners and unrepresented parties should be aware of limits, risks and shortcomings of any particular Gen AI program which they use. These may include: (a) the scope for “hallucinations”, that is, the generation of apparently plausible, authoritative and coherent responses but which are in fact inaccurate or fictitious. Examples include false citations and fabricated legislative, case or other secondary references; (b) the dependence of Gen AI on the quality and reach of underlying data sets, including the possibility that that underlying database(s) may include misinformation or selective or incomplete data, data that is not up to date or data that is not relevant in New South Wales or Australia; (c) the scope for biased or inaccurate output including by reason of the nature or limitations of the underlying data sets; (d) the fact that any search requests via a chatbot or interactions or prompts within a Gen AI program may, unless disabled, be automatically added to the large language model database, remembered and used to respond to queries from other users; (e) the lack of adequate safeguards, to preserve the confidentiality, privacy or legal professional privilege that may attach to information or otherwise sensitive material submitted to a public Gen AI chatbot; and (f) the fact that data contained in a Gen AI data set or database may have been obtained in breach of copyright."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "nsw-supreme-court-sc-gen-23-002",
      "policyId": "nsw-supreme-court-sc-gen-23",
      "domain": "courts",
      "actor": "legal practitioners and unrepresented parties",
      "modality": "should",
      "action": "Be aware that data entered into Gen AI programs may be used to train the large language model, potentially making confidential information available to others.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "confidentiality",
        "training data"
      ],
      "source": {
        "url": "https://supremecourt.nsw.gov.au/documents/Practice-and-Procedure/Practice-Notes/general/current/PN_SC_Gen_23.pdf",
        "contentHash": "8e87e71ecfcd9d3ada6cd1cf3ec8b3abd36e9dd2f51e68cc5c649db6eb01bbab",
        "locator": "paragraph 8",
        "quote": "Legal practitioners and unrepresented parties should also be aware that data entered into Gen AI programs may be used to train the large language model, potentially making confidential information available to others."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "nsw-supreme-court-sc-gen-23-003",
      "policyId": "nsw-supreme-court-sc-gen-23",
      "domain": "courts",
      "actor": "legal practitioner or person responsible for the conduct of the proceeding",
      "modality": "must_not",
      "action": "Enter into any Gen AI program information subject to non-publication or suppression orders, information subject to the implied (Harman) undertaking not to use information produced under compulsion for any purposes extraneous to the proceedings without the leave of the Court, material produced on subpoena, or any material that is the subject of a statutory prohibition upon publication.",
      "conditions": [],
      "exceptions": [
        "The legal practitioner or person responsible for the conduct of the proceeding is satisfied that the information: (a) will remain within the controlled environment of the technological platform being used and that the platform is the subject of confidentiality restrictions on the supplier of the relevant technology or functionality to ensure that the data is not made publicly available and is not used to train any large language models; (b) is to be used only in connection with that proceeding (unless otherwise required or permitted by law to be disclosed or required to be reviewed by a law enforcement agency for policy purposes); (c) is not used to train the Gen AI program and/or any large language model"
      ],
      "topics": [
        "confidentiality",
        "suppression orders",
        "harman undertaking",
        "subpoena"
      ],
      "source": {
        "url": "https://supremecourt.nsw.gov.au/documents/Practice-and-Procedure/Practice-Notes/general/current/PN_SC_Gen_23.pdf",
        "contentHash": "8e87e71ecfcd9d3ada6cd1cf3ec8b3abd36e9dd2f51e68cc5c649db6eb01bbab",
        "locator": "paragraph 9A",
        "quote": "Information subject to non-publication or suppression orders, the implied ( Harman ) undertaking not to use information produced under compulsion for any purposes extraneous to the proceedings without the leave of the Court, material produced on subpoena, or any material that is the subject of a statutory prohibition upon publication must not be entered into any Gen AI program unless the legal practitioner or person responsible for the conduct of the proceeding is satisfied that the information: (a) will remain within the controlled environment of the technological platform being used and that the platform is the subject of confidentiality restrictions on the supplier of the relevant technology or functionality to ensure that the data is not made publicly available and is not used to train any large language models; (b) is to be used only in connection with that proceeding (unless otherwise required or permitted by law to be disclosed or required to be reviewed by a law enforcement agency for policy purposes); (c) is not used to train the Gen AI program and/or any large language model."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "nsw-supreme-court-sc-gen-23-004",
      "policyId": "nsw-supreme-court-sc-gen-23",
      "domain": "courts",
      "actor": "any person",
      "modality": "may",
      "action": "Use a Gen AI program for any of the following purposes: (a) the generation of chronologies, indexes and witness lists; (b) the preparation of briefs or draft Crown Case Statements; (c) the summarising or review of documents and transcripts; (d) the preparation of written submissions or summaries of argument.",
      "conditions": [
        "Subject to paragraph 9A (the general prohibition)",
        "The preparation of written submissions or summaries of argument is subject to paragraphs 16 to 18"
      ],
      "exceptions": [],
      "topics": [
        "permitted uses"
      ],
      "source": {
        "url": "https://supremecourt.nsw.gov.au/documents/Practice-and-Procedure/Practice-Notes/general/current/PN_SC_Gen_23.pdf",
        "contentHash": "8e87e71ecfcd9d3ada6cd1cf3ec8b3abd36e9dd2f51e68cc5c649db6eb01bbab",
        "locator": "paragraph 9B",
        "quote": "Subject to paragraph 9A and for the avoidance of doubt, a Gen AI program may be used for any of the following purposes: (a) the generation of chronologies, indexes and witness lists; (b) the preparation of briefs or draft Crown Case Statements; (c) the summarising or review of documents and transcripts; (d) the preparation of written submissions or summaries of argument (subject to paragraphs 16 to 18 below)."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "vic-supreme-court-sc-gen-25-001",
      "policyId": "vic-supreme-court-sc-gen-25",
      "domain": "courts",
      "actor": "Court users",
      "modality": "may",
      "action": "Utilise AI in the preparation of Court documents.",
      "conditions": [
        "They comply with this Practice Note"
      ],
      "exceptions": [],
      "topics": [
        "permitted use",
        "court documents"
      ],
      "source": {
        "url": "https://www.supremecourt.vic.gov.au/areas/legal-resources/practice-notes/sc-gen-25-the-use-of-artificial-intelligence-by-court-users",
        "contentHash": "1cc117fd39f533dc70443141da5073b3edbcc3c13b5a20b7032f024d52e5c22b",
        "locator": "paragraph 1.5",
        "quote": "Court users can utilise AI in the preparation of Court documents if they comply with this Practice Note."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "vic-supreme-court-sc-gen-25-002",
      "policyId": "vic-supreme-court-sc-gen-25",
      "domain": "courts",
      "actor": "Court users",
      "modality": "must",
      "action": "Be aware that content generated by AI for the purpose of Court documents may be out of date, incomplete, inaccurate or incorrect, or inapplicable to the jurisdiction.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "awareness",
        "limitations",
        "accuracy"
      ],
      "source": {
        "url": "https://www.supremecourt.vic.gov.au/areas/legal-resources/practice-notes/sc-gen-25-the-use-of-artificial-intelligence-by-court-users",
        "contentHash": "1cc117fd39f533dc70443141da5073b3edbcc3c13b5a20b7032f024d52e5c22b",
        "locator": "paragraph 5.2",
        "quote": "Court users must be aware that content generated by AI for the purpose of Court documents may be: (a) Out of date: the model used may only have been trained on data to a certain point in time and therefore will be unaware of any more recent jurisprudence or other developments in the law that may be relevant to a case. (b) Incomplete: the tool may not generate material addressing all arguments that a party is required to make or all issues that would be in a party’s interests to cover, and summaries generated by such tools may not contain all relevant points. (c) Inaccurate or incorrect: the tool may not produce factually or legally correct output (for example, in some situations, Court users have been adversely affected by placing reliance on made-up cases, legislation or incorrect legal propositions). (d) Inapplicable to the jurisdiction: as the data used to train the underlying model might be drawn from other jurisdictions with different substantive laws and procedural requirements."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "vic-supreme-court-sc-gen-25-003",
      "policyId": "vic-supreme-court-sc-gen-25",
      "domain": "courts",
      "actor": "Court users",
      "modality": "must",
      "action": "Take responsibility for the content of their Court documents, whether or not AI has been utilised.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "responsibility",
        "court documents"
      ],
      "source": {
        "url": "https://www.supremecourt.vic.gov.au/areas/legal-resources/practice-notes/sc-gen-25-the-use-of-artificial-intelligence-by-court-users",
        "contentHash": "1cc117fd39f533dc70443141da5073b3edbcc3c13b5a20b7032f024d52e5c22b",
        "locator": "paragraph 6.1",
        "quote": "Court users are responsible for the content of their Court documents. This is the case whether or not a Court user has utilised AI."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "qld-supreme-court-ai-practice-direction-001",
      "policyId": "qld-supreme-court-ai-practice-direction",
      "domain": "courts",
      "actor": "person or persons who take responsibility for the contents of written submissions",
      "modality": "must",
      "action": "Be identified by name at the end of any written submissions to the Court as the responsible person(s).",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "responsible person",
        "submissions"
      ],
      "source": {
        "url": "https://www.courts.qld.gov.au/__data/assets/pdf_file/0010/882064/sc-pd-5-pf-2025.pdf",
        "contentHash": "400251380baf927c289d6c8e974b5d330b160904260f47b968670ccabc4b8a72",
        "locator": "paragraph 5",
        "quote": "For written submissions to the Court, the person or persons who take responsibility for the contents of the document ( the responsible person(s) ) must be identified by name at the end of the document."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "qld-supreme-court-ai-practice-direction-002",
      "policyId": "qld-supreme-court-ai-practice-direction",
      "domain": "courts",
      "actor": "legal practitioner who is a responsible person",
      "modality": "must",
      "action": "Be named as the individual legal practitioner (whether solicitor or barrister); naming a firm of solicitors on the record for a party is not sufficient.",
      "conditions": [
        "Where a responsible person is a legal practitioner"
      ],
      "exceptions": [],
      "topics": [
        "responsible person"
      ],
      "source": {
        "url": "https://www.courts.qld.gov.au/__data/assets/pdf_file/0010/882064/sc-pd-5-pf-2025.pdf",
        "contentHash": "400251380baf927c289d6c8e974b5d330b160904260f47b968670ccabc4b8a72",
        "locator": "paragraph 6",
        "quote": "Where a responsible person is a legal practitioner, it is the individual legal practitioner (whether solicitor or barrister) who must be named. It is not sufficient for a firm of solicitors on the record for a party to be named."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "wa-supreme-court-genai-guidelines-001",
      "policyId": "wa-supreme-court-genai-guidelines",
      "domain": "courts",
      "actor": "all those involved in proceedings",
      "modality": "should_not",
      "action": "Presume AI generated content to be correct; it is not a substitute for legal research or human experience and oversight.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "verification",
        "human oversight"
      ],
      "source": {
        "url": "https://www.supremecourt.wa.gov.au/_files/Guidelines%20for%20the%20Use%20of%20Generative%20Artificial%20Intelligence.pdf",
        "contentHash": "e24334d7a4fd060df81ef65580112139eac5bd0f2cac509f877c53e2cc6c57de",
        "locator": "paragraph 3",
        "quote": "AI generated content should never be presumed to be correct and is not a substitute for legal research or human experience and oversight."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "wa-supreme-court-genai-guidelines-002",
      "policyId": "wa-supreme-court-genai-guidelines",
      "domain": "courts",
      "actor": "litigants and practitioners",
      "modality": "should",
      "action": "Consider, before using publicly available generative AI tools, what ongoing or future use, if any, the AI tools may make of information and data they provide.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "privacy",
        "public genai"
      ],
      "source": {
        "url": "https://www.supremecourt.wa.gov.au/_files/Guidelines%20for%20the%20Use%20of%20Generative%20Artificial%20Intelligence.pdf",
        "contentHash": "e24334d7a4fd060df81ef65580112139eac5bd0f2cac509f877c53e2cc6c57de",
        "locator": "paragraph 4",
        "quote": "Before using publicly available generative AI tools litigants and practitioners should consider what ongoing or future use, if any, the AI tools may make of information and data that is provided by the litigant or practitioner."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "sa-courts-genai-guidelines-001",
      "policyId": "sa-courts-genai-guidelines",
      "domain": "courts",
      "actor": "Tribunals or other Courts of South Australia",
      "modality": "may",
      "action": "Adopt these guidelines, with such modifications as considered appropriate.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "scope",
        "adoption"
      ],
      "source": {
        "url": "https://www.courts.sa.gov.au/2026/01/19/supreme-court-issues-guidelines-for-the-use-of-generative-ai",
        "contentHash": "a7f1be221ae5a2941be1ad56f133cd12168bcb84e843d737a02cb3d8f14b6c03",
        "locator": "paragraph 2",
        "quote": "These guidelines may also be adopted, with such modifications as considered appropriate, by Tribunals or other Courts of this State."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "sa-courts-genai-guidelines-002",
      "policyId": "sa-courts-genai-guidelines",
      "domain": "courts",
      "actor": "lawyers and litigants",
      "modality": "should",
      "action": "Consider the appropriate use of Gen AI where it might enhance the quality or efficiency of their participation in litigation; lawyers should also consider ways in which access to justice may be facilitated by employing Gen AI to reduce the cost of legal services.",
      "conditions": [
        "Where Gen AI might enhance the quality or efficiency of their participation in litigation"
      ],
      "exceptions": [],
      "topics": [
        "appropriate use",
        "access to justice",
        "cost"
      ],
      "source": {
        "url": "https://www.courts.sa.gov.au/2026/01/19/supreme-court-issues-guidelines-for-the-use-of-generative-ai",
        "contentHash": "a7f1be221ae5a2941be1ad56f133cd12168bcb84e843d737a02cb3d8f14b6c03",
        "locator": "paragraph 6",
        "quote": "Lawyers and litigants are encouraged to consider the appropriate use of Gen AI where it might enhance the quality or efficiency of their participation in litigation. Lawyers are encouraged to consider ways in which access to justice may be facilitated by employing the assistance of Gen AI so as to reduce the cost of legal services."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "tas-sc-ai-guidelines-2026-4-1-verify",
      "policyId": "tas-supreme-court-ai-guidelines-2026",
      "domain": "courts",
      "actor": "Any person who uses Gen AI to prepare a document",
      "modality": "must",
      "action": "Verify all content before submitting the document to the Court.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "verification",
        "court documents"
      ],
      "source": {
        "url": "https://supremecourt-tas-gov-au.assets.ionatahosting.net/uploads/2026/10/No-14-of-2026-AI-Guidelines-for-Court-Users.pdf",
        "contentHash": "8d4b2d5d6d616db124bbd9587ed34615cdc0147f0db31e63d709976efa19f4b7",
        "locator": "paragraph 4.1",
        "quote": "Any person who uses Gen AI to prepare a document must verify all content before submitting the document to the Court."
      },
      "reviewedAt": "2026-10-01"
    },
    {
      "id": "tas-sc-ai-guidelines-2026-4-3-person-check",
      "policyId": "tas-supreme-court-ai-guidelines-2026",
      "domain": "courts",
      "actor": "Court users",
      "modality": "must",
      "action": "Have AI-generated content checked by a person, not solely by a Gen AI tool.",
      "conditions": [],
      "exceptions": [],
      "topics": [
        "verification",
        "human checking"
      ],
      "source": {
        "url": "https://supremecourt-tas-gov-au.assets.ionatahosting.net/uploads/2026/10/No-14-of-2026-AI-Guidelines-for-Court-Users.pdf",
        "contentHash": "8d4b2d5d6d616db124bbd9587ed34615cdc0147f0db31e63d709976efa19f4b7",
        "locator": "paragraph 4.3",
        "quote": "AI-generated content must be checked by a person, not solely by a Gen AI tool."
      },
      "reviewedAt": "2026-10-01"
    }
  ]
};

interface DemoResponseSeed {
  status: ReadinessStatus;
  priority: RemediationPriority;
  ownerName: string | null;
  dueOffsetDays: number | null;
  controlNotes: string;
  remediationPlan: string;
  evidenceLinks: EvidenceLink[];
  attestedDaysAgo: number | null;
  attestedByEmail: string | null;
}

const DEMO_DRIFT_POLICIES: ReadonlyArray<{
  id: string;
  policyId: string;
  previousRevisionHash: string;
  previousSourceHash: string;
  detectedDaysAgo: number;
  acknowledgedDaysAgo: number | null;
  acknowledgedByEmail: string | null;
}> = [
  {
    id: '00000000-0000-4000-8000-000000000401',
    policyId: 'federal-court-gpn-ai',
    previousRevisionHash: '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809',
    previousSourceHash: '7f6e5d4c3b2a190817263544536271809f8e7d6c5b4a39281726354453627180',
    detectedDaysAgo: 3,
    acknowledgedDaysAgo: null,
    acknowledgedByEmail: null,
  },
  {
    id: '00000000-0000-4000-8000-000000000402',
    policyId: 'nsw-supreme-court-sc-gen-23',
    previousRevisionHash: '2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a',
    previousSourceHash: '6e5d4c3b2a190817263544536271809f8e7d6c5b4a392817263544536271809f',
    detectedDaysAgo: 1,
    acknowledgedDaysAgo: null,
    acknowledgedByEmail: null,
  },
  {
    id: '00000000-0000-4000-8000-000000000403',
    policyId: 'oaic-guidance-commercial-ai-products',
    previousRevisionHash: '3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b',
    previousSourceHash: '5d4c3b2a190817263544536271809f8e7d6c5b4a392817263544536271809f8e',
    detectedDaysAgo: 21,
    acknowledgedDaysAgo: 18,
    acknowledgedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
];

const RESPONSE_SEEDS_BY_OBLIGATION: Readonly<Record<string, DemoResponseSeed>> = {
  'instrument:federal-privacy-and-other-legislation-amendment-act-2024': {
    status: 'gap_identified',
    priority: 'critical',
    ownerName: 'Chief Privacy Officer',
    dueOffsetDays: -14,
    controlNotes:
      'Privacy Policy v4.2 drafted; APP 1.7-1.9 automated decision-making disclosures require board sign-off before publication.',
    remediationPlan:
      'Complete inventory of customer-facing AI credit and triage models, publish APP 1.7 privacy policy addendum, and train client intake leads.',
    evidenceLinks: [
      {
        label: 'Privacy Policy v4.2 Draft (ADM Addendum)',
        url: 'https://intranet.example.com.au/governance/privacy-policy-v4-2-draft',
      },
    ],
    attestedDaysAgo: 19,
    attestedByEmail: 'cpo@southerncross-sample.com.au',
  },
  'instrument:oaic-guidance-commercial-ai-products': {
    status: 'evidence_recorded',
    priority: 'high',
    ownerName: 'Chief Privacy Officer',
    dueOffsetDays: null,
    controlNotes:
      'Commercial GenAI vendor due-diligence checklist enforces zero-training enterprise tenants and PIA sign-off prior to onboarding.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Vendor AI Privacy Impact Assessment Template',
        url: 'https://intranet.example.com.au/privacy/ai-vendor-pia-template',
      },
      {
        label: 'Approved Enterprise AI Register Q4',
        url: 'https://intranet.example.com.au/security/approved-ai-tools-q4',
      },
    ],
    attestedDaysAgo: 18,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'instrument:oaic-app-1-7-adm-transparency-guidance': {
    status: 'gap_identified',
    priority: 'high',
    ownerName: 'Chief Privacy Officer',
    dueOffsetDays: 12,
    controlNotes:
      'Customer portal automated eligibility notices cover lending workflows but not yet wealth-advisory screening.',
    remediationPlan:
      'Extend plain-English ADM notice wording to wealth-advisory onboarding flows and archive versioned screenshots.',
    evidenceLinks: [
      {
        label: 'ADM Notice Gap Ticket #GOV-418',
        url: 'https://intranet.example.com.au/tickets/GOV-418',
      },
    ],
    attestedDaysAgo: 11,
    attestedByEmail: 'cpo@southerncross-sample.com.au',
  },
  'instrument:apra-ai-industry-letter-2026': {
    status: 'evidence_recorded',
    priority: 'high',
    ownerName: 'Chief Risk Officer',
    dueOffsetDays: null,
    controlNotes:
      'CPS 230 operational risk register maps critical AI service providers, fallback procedures, and board risk committee reporting.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Board Risk Committee AI Materiality Paper',
        url: 'https://intranet.example.com.au/risk/brc-ai-materiality-2026',
      },
    ],
    attestedDaysAgo: 25,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'instrument:voluntary-ai-safety-standard': {
    status: 'evidence_recorded',
    priority: 'medium',
    ownerName: 'CISO — AI Risk',
    dueOffsetDays: null,
    controlNotes:
      'All 10 guardrails mapped to internal AI Risk Management Policy including lifecycle testing and red-teaming cadence.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'VAISS Guardrail Mapping Matrix',
        url: 'https://intranet.example.com.au/governance/vaiss-mapping-2026',
      },
    ],
    attestedDaysAgo: 30,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'federal-court-gpn-ai-01': {
    status: 'drift_review_required',
    priority: 'critical',
    ownerName: 'Head of Litigation',
    dueOffsetDays: 7,
    controlNotes:
      'Previously verified under Litigation GenAI Protocol v1.3; re-checking updated Federal Court GPN-AI wording.',
    remediationPlan:
      'Compare updated Federal Court GPN-AI paragraphs against Litigation GenAI Protocol and circulate briefing note to partners.',
    evidenceLinks: [
      {
        label: 'Litigation GenAI Protocol v1.3',
        url: 'https://intranet.example.com.au/legal/litigation-genai-protocol-v1-3',
      },
    ],
    attestedDaysAgo: 42,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'federal-court-gpn-ai-02': {
    status: 'drift_review_required',
    priority: 'high',
    ownerName: 'Head of Litigation',
    dueOffsetDays: 10,
    controlNotes:
      'Mandatory annual GenAI capabilities and hallucination training completed by 94% of disputes team.',
    remediationPlan:
      'Verify training deck aligns with updated Federal Court GPN-AI source text and re-attest.',
    evidenceLinks: [
      {
        label: 'Disputes AI Competence Training Log',
        url: 'https://intranet.example.com.au/learning/disputes-ai-training-2026',
      },
    ],
    attestedDaysAgo: 40,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'federal-court-gpn-ai-03': {
    status: 'evidence_recorded',
    priority: 'critical',
    ownerName: 'General Counsel',
    dueOffsetDays: null,
    controlNotes:
      'Pre-filing partner sign-off checklist prohibits unverified AI citations or fabricated authorities.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Court Filing Verification Sign-Off Form',
        url: 'https://intranet.example.com.au/legal/court-filing-verification-checklist',
      },
    ],
    attestedDaysAgo: 15,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'federal-court-gpn-ai-04': {
    status: 'evidence_recorded',
    priority: 'high',
    ownerName: 'General Counsel',
    dueOffsetDays: null,
    controlNotes:
      'Australian Solicitors Conduct Rules duties cross-referenced in firm AI Acceptable Use Standard.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'AI Acceptable Use Standard s 4.1',
        url: 'https://intranet.example.com.au/legal/ai-acceptable-use-standard',
      },
    ],
    attestedDaysAgo: 15,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'art-generative-ai-practice-direction-01': {
    status: 'evidence_recorded',
    priority: 'high',
    ownerName: 'Head of Litigation',
    dueOffsetDays: null,
    controlNotes:
      'Hearing room protocol disables automated meeting transcription bots during tribunal appearances.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Remote Hearing Bot-Block Policy',
        url: 'https://intranet.example.com.au/it/hearing-transcription-block',
      },
    ],
    attestedDaysAgo: 22,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'art-generative-ai-practice-direction-02': {
    status: 'not_assessed',
    priority: 'medium',
    ownerName: 'Head of Litigation',
    dueOffsetDays: 45,
    controlNotes: '',
    remediationPlan: '',
    evidenceLinks: [],
    attestedDaysAgo: null,
    attestedByEmail: null,
  },
  'nsw-supreme-court-sc-gen-23-001': {
    status: 'evidence_recorded',
    priority: 'high',
    ownerName: 'Head of Litigation',
    dueOffsetDays: null,
    controlNotes:
      'NSW Disputes practice group induction covers SC Gen 23 hallucination, bias, and confidentiality limits.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'NSW SC Gen 23 Practice Note Briefing',
        url: 'https://intranet.example.com.au/legal/nsw-sc-gen-23-briefing',
      },
    ],
    attestedDaysAgo: 28,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'nsw-supreme-court-sc-gen-23-002': {
    status: 'evidence_recorded',
    priority: 'high',
    ownerName: 'CISO — AI Risk',
    dueOffsetDays: null,
    controlNotes:
      'DLP rules block uploads of client matter files to consumer GenAI domains; only zero-retention enterprise endpoints permitted.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Cloud DLP GenAI Egress Policy',
        url: 'https://intranet.example.com.au/security/dlp-genai-egress-rules',
      },
    ],
    attestedDaysAgo: 14,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'nsw-supreme-court-sc-gen-23-003': {
    status: 'drift_review_required',
    priority: 'critical',
    ownerName: 'Head of Litigation',
    dueOffsetDays: 5,
    controlNotes:
      'Non-publication and suppression order tagging enforced in matter management system; re-verifying against updated SC Gen 23 hash.',
    remediationPlan:
      'Confirm updated SC Gen 23 paragraph 9A wording and verify suppression-order matter tags block AI assistant access.',
    evidenceLinks: [
      {
        label: 'Matter Management Suppression Tag SOP',
        url: 'https://intranet.example.com.au/legal/suppression-order-ai-block',
      },
    ],
    attestedDaysAgo: 35,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'nsw-supreme-court-sc-gen-23-004': {
    status: 'evidence_recorded',
    priority: 'medium',
    ownerName: 'Head of Litigation',
    dueOffsetDays: null,
    controlNotes:
      'Permitted chronology and summarisation uses documented in NSW litigation workflow guide.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Permitted Litigation AI Workflows Guide',
        url: 'https://intranet.example.com.au/legal/permitted-ai-workflows',
      },
    ],
    attestedDaysAgo: 28,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'instrument:nsw-artificial-intelligence-assessment-framework': {
    status: 'not_applicable_documented',
    priority: 'low',
    ownerName: 'General Counsel',
    dueOffsetDays: null,
    controlNotes:
      'Applies to NSW Government agencies; Southern Cross is a private financial and legal services entity. Documented for NSW agency tender alignment only.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Applicability Scope Determination Memo',
        url: 'https://intranet.example.com.au/governance/public-sector-scope-memo',
      },
    ],
    attestedDaysAgo: 31,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'vic-supreme-court-sc-gen-25-001': {
    status: 'evidence_recorded',
    priority: 'medium',
    ownerName: 'Head of Litigation',
    dueOffsetDays: null,
    controlNotes:
      'Melbourne office litigation guide reflects SC GEN 25 permitted AI document preparation scope.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Victoria SC GEN 25 Quick Reference',
        url: 'https://intranet.example.com.au/legal/vic-sc-gen-25-guide',
      },
    ],
    attestedDaysAgo: 17,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'vic-supreme-court-sc-gen-25-002': {
    status: 'gap_identified',
    priority: 'high',
    ownerName: 'CISO — AI Risk',
    dueOffsetDays: -5,
    controlNotes:
      'Document review AI prompt templates lack mandatory warning banner on potential AI inaccuracies for junior lawyers.',
    remediationPlan:
      'Deploy mandatory citation-verification warning banner inside internal legal drafting assistant and log QA sign-off.',
    evidenceLinks: [
      {
        label: 'Engineering Ticket #AI-209 Banner Rollout',
        url: 'https://intranet.example.com.au/tickets/AI-209',
      },
    ],
    attestedDaysAgo: 20,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'vic-supreme-court-sc-gen-25-003': {
    status: 'evidence_recorded',
    priority: 'critical',
    ownerName: 'General Counsel',
    dueOffsetDays: null,
    controlNotes:
      'Signing practitioner attestation recorded in filing workflow before lodgement in Supreme Court of Victoria.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Melbourne Filing Attestation Procedure',
        url: 'https://intranet.example.com.au/legal/vic-filing-attestation',
      },
    ],
    attestedDaysAgo: 17,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'instrument:vic-ovic-enterprise-generative-ai-guidance': {
    status: 'not_applicable_documented',
    priority: 'low',
    ownerName: 'Chief Privacy Officer',
    dueOffsetDays: null,
    controlNotes:
      'OVIC guidance targets Victorian public sector organisations under PDP Act; retained as reference benchmark for Victorian government panel work.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Public Sector Scope Determination Memo',
        url: 'https://intranet.example.com.au/governance/public-sector-scope-memo',
      },
    ],
    attestedDaysAgo: 31,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'qld-supreme-court-ai-practice-direction-001': {
    status: 'evidence_recorded',
    priority: 'high',
    ownerName: 'Head of Litigation',
    dueOffsetDays: null,
    controlNotes:
      'Brisbane submissions template includes mandatory author identification block at foot of written submissions.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'QLD Written Submissions Word Template v3',
        url: 'https://intranet.example.com.au/legal/qld-submissions-template-v3',
      },
    ],
    attestedDaysAgo: 12,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'qld-supreme-court-ai-practice-direction-002': {
    status: 'gap_identified',
    priority: 'medium',
    ownerName: 'Head of Litigation',
    dueOffsetDays: 24,
    controlNotes:
      'Counsel briefing instructions do not yet prompt for named responsible practitioner block on junior-drafted outlines.',
    remediationPlan:
      'Update Brisbane counsel brief template and circulate Practice Direction 5 of 2025 checklist.',
    evidenceLinks: [],
    attestedDaysAgo: 9,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'instrument:queensland-ai-governance-policy': {
    status: 'not_applicable_documented',
    priority: 'low',
    ownerName: 'General Counsel',
    dueOffsetDays: null,
    controlNotes:
      'Applies to Queensland Government departments and statutory bodies; tracked for government procurement readiness only.',
    remediationPlan: '',
    evidenceLinks: [],
    attestedDaysAgo: 29,
    attestedByEmail: 'general.counsel@southerncross-sample.com.au',
  },
  'wa-supreme-court-genai-guidelines-001': {
    status: 'evidence_recorded',
    priority: 'high',
    ownerName: 'Head of Litigation',
    dueOffsetDays: null,
    controlNotes:
      'Perth disputes peer-review rule requires primary-source verification of all case and legislative references.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'Citation Verification SOP v2.0',
        url: 'https://intranet.example.com.au/legal/citation-verification-sop',
      },
    ],
    attestedDaysAgo: 16,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'wa-supreme-court-genai-guidelines-002': {
    status: 'gap_identified',
    priority: 'high',
    ownerName: null,
    dueOffsetDays: 19,
    controlNotes:
      'External barrister confidentiality undertaking does not explicitly reference public GenAI tools in WA briefs.',
    remediationPlan:
      'Assign Perth disputes partner to add explicit GenAI confidentiality clause to standard WA counsel brief.',
    evidenceLinks: [],
    attestedDaysAgo: 8,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'sa-courts-genai-guidelines-001': {
    status: 'evidence_recorded',
    priority: 'medium',
    ownerName: 'Head of Litigation',
    dueOffsetDays: null,
    controlNotes:
      'Adelaide litigation handbook incorporates South Australian Courts Generative AI Guidelines.',
    remediationPlan: '',
    evidenceLinks: [
      {
        label: 'SA Courts AI Readiness Note',
        url: 'https://intranet.example.com.au/legal/sa-courts-ai-note',
      },
    ],
    attestedDaysAgo: 23,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'sa-courts-genai-guidelines-002': {
    status: 'not_assessed',
    priority: 'low',
    ownerName: 'Head of Litigation',
    dueOffsetDays: null,
    controlNotes: '',
    remediationPlan: '',
    evidenceLinks: [],
    attestedDaysAgo: null,
    attestedByEmail: null,
  },
  'tas-sc-ai-guidelines-2026-4-1-verify': {
    status: 'gap_identified',
    priority: 'medium',
    ownerName: null,
    dueOffsetDays: 55,
    controlNotes:
      'Tasmanian agency briefing checklist has not yet been updated to reference the 2026 Supreme Court AI Guidelines.',
    remediationPlan:
      'Appoint interstate litigation lead to extend national filing verification checklist to Tasmanian Supreme Court matters.',
    evidenceLinks: [],
    attestedDaysAgo: 6,
    attestedByEmail: 'auditor@southerncross-sample.com.au',
  },
  'tas-sc-ai-guidelines-2026-4-3-person-check': {
    status: 'not_assessed',
    priority: 'medium',
    ownerName: null,
    dueOffsetDays: null,
    controlNotes: '',
    remediationPlan: '',
    evidenceLinks: [],
    attestedDaysAgo: null,
    attestedByEmail: null,
  },
  'instrument:act-ai-policy': {
    status: 'not_assessed',
    priority: 'low',
    ownerName: 'Chief Risk Officer',
    dueOffsetDays: null,
    controlNotes: 'Pending applicability review for Canberra federal-government advisory engagements.',
    remediationPlan: '',
    evidenceLinks: [],
    attestedDaysAgo: null,
    attestedByEmail: null,
  },
  'instrument:nt-artificial-intelligence-assurance-framework': {
    status: 'not_assessed',
    priority: 'low',
    ownerName: null,
    dueOffsetDays: null,
    controlNotes: '',
    remediationPlan: '',
    evidenceLinks: [],
    attestedDaysAgo: null,
    attestedByEmail: null,
  },
};

function daysAgoTimestamp(baseDate: string, daysAgo: number, hourOffset: number): string {
  const date = new Date(`${baseDate}T09:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  date.setUTCHours(9 + (hourOffset % 8), (hourOffset * 11) % 60, 0, 0);
  return date.toISOString();
}

function hydrateCatalog(liveCatalog: AuditCatalog | null | undefined): AuditCatalog {
  if (!liveCatalog || !Array.isArray(liveCatalog.policies) || liveCatalog.policies.length === 0) {
    return DEMO_FALLBACK_CATALOG;
  }

  const livePolicyById = new Map(liveCatalog.policies.map((p) => [p.id, p]));
  const liveScopeByPolicyId = new Map(liveCatalog.ruleScopes.map((s) => [s.policyId, s]));
  const liveObligationById = new Map(liveCatalog.obligations.map((o) => [o.id, o]));

  const policies: AuditCatalogPolicy[] = DEMO_FALLBACK_CATALOG.policies.map(
    (fallback) => livePolicyById.get(fallback.id) ?? fallback,
  );
  const ruleScopes: AuditRuleScope[] = DEMO_FALLBACK_CATALOG.ruleScopes.map(
    (fallback) => liveScopeByPolicyId.get(fallback.policyId) ?? fallback,
  );
  const obligations: AuditObligation[] = DEMO_FALLBACK_CATALOG.obligations.map(
    (fallback) => liveObligationById.get(fallback.id) ?? fallback,
  );

  return {
    catalogVersion: liveCatalog.catalogVersion || DEMO_FALLBACK_CATALOG.catalogVersion,
    generatedAt: liveCatalog.generatedAt || DEMO_FALLBACK_CATALOG.generatedAt,
    policies,
    ruleScopes,
    obligations,
  };
}

export function buildDemoAssessmentDetail(options?: {
  catalog?: AuditCatalog | null;
  todayDate?: string;
}): AssessmentDetail {
  const todayDate = options?.todayDate ?? new Date().toISOString().slice(0, 10);
  const catalog = hydrateCatalog(options?.catalog);

  const policyById = new Map(catalog.policies.map((p) => [p.id, p]));
  const obligationsByPolicyId = new Map<string, AuditObligation[]>();
  for (const ob of catalog.obligations) {
    const list = obligationsByPolicyId.get(ob.policyId) ?? [];
    list.push(ob);
    obligationsByPolicyId.set(ob.policyId, list);
  }

  const orderedEntries: Array<{
    policy: AuditCatalogPolicy;
    obligation: AuditObligation | null;
    obligationId: string;
  }> = [];

  for (const policy of catalog.policies) {
    const policyObs = obligationsByPolicyId.get(policy.id) ?? [];
    if (policyObs.length > 0) {
      for (const ob of policyObs) {
        orderedEntries.push({ policy, obligation: ob, obligationId: ob.id });
      }
    } else {
      orderedEntries.push({
        policy,
        obligation: null,
        obligationId: makeInstrumentObligationId(policy.id),
      });
    }
  }

  const responses: ObligationResponseRecord[] = orderedEntries.map((entry, idx) => {
    const seed = RESPONSE_SEEDS_BY_OBLIGATION[entry.obligationId];
    const responseUuid = `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`;
    const controlRef = `CTRL-AI-${String(idx + 1).padStart(3, '0')}`;
    const status: ReadinessStatus = seed?.status ?? 'not_assessed';
    const dueDate =
      seed && seed.dueOffsetDays !== null ? addDaysIso(todayDate, seed.dueOffsetDays) : null;
    const attestedAt =
      seed && seed.attestedDaysAgo !== null
        ? daysAgoTimestamp(todayDate, seed.attestedDaysAgo, idx)
        : null;
    const updatedAt = attestedAt ?? daysAgoTimestamp(todayDate, 4, idx);

    return {
      id: responseUuid,
      orgId: DEMO_ORG_ID,
      assessmentId: DEMO_ASSESSMENT_ID,
      policyId: entry.policy.id,
      obligationId: entry.obligationId,
      readinessStatus: status,
      controlRef,
      priority: seed?.priority ?? 'medium',
      remediationPlan: seed?.remediationPlan ?? '',
      ownerName: seed ? seed.ownerName : null,
      controlNotes: seed?.controlNotes ?? '',
      evidenceLinks: seed ? seed.evidenceLinks.map((link) => ({ ...link })) : [],
      dueDate,
      pinnedPolicyRevisionHash: entry.policy.revisionHash,
      pinnedSourceContentHash:
        entry.obligation?.source.contentHash || entry.policy.sourceContentHash,
      attestedBy: attestedAt ? '00000000-0000-4000-8000-000000000099' : null,
      attestedByEmail: seed?.attestedByEmail ?? null,
      attestedAt,
      updatedAt,
    };
  });

  const driftEvents: DriftEventRecord[] = DEMO_DRIFT_POLICIES.map((seed, idx) => {
    const policy = policyById.get(seed.policyId);
    const affectedCount = responses.filter(
      (r) =>
        r.policyId === seed.policyId &&
        (seed.acknowledgedDaysAgo !== null || r.readinessStatus === 'drift_review_required'),
    ).length;

    return {
      id: seed.id,
      policyId: seed.policyId,
      previousRevisionHash: seed.previousRevisionHash,
      newRevisionHash: policy?.revisionHash ?? seed.previousRevisionHash,
      previousSourceHash: seed.previousSourceHash,
      newSourceHash: policy?.sourceContentHash ?? seed.previousSourceHash,
      affectedObligationCount: Math.max(1, affectedCount),
      detectedAt: daysAgoTimestamp(todayDate, seed.detectedDaysAgo, idx + 2),
      acknowledgedAt:
        seed.acknowledgedDaysAgo !== null
          ? daysAgoTimestamp(todayDate, seed.acknowledgedDaysAgo, idx + 3)
          : null,
      acknowledgedByEmail: seed.acknowledgedByEmail,
      ...(seed.acknowledgedDaysAgo === null && idx === 0
        ? {
            diffSummary: {
              policyId: seed.policyId,
              previousSourceHash: seed.previousSourceHash,
              newSourceHash: policy?.sourceContentHash ?? seed.previousSourceHash,
              generatedAt: daysAgoTimestamp(todayDate, seed.detectedDaysAgo, idx + 2),
              added: [
                {
                  locator: 'para 14A',
                  headingPath: ['Affidavits and Witness Statements'],
                  newExcerpt:
                    'Practitioners must certify in writing that generative AI was not used to generate or alter witness evidence.',
                },
              ],
              modified: [
                {
                  locator: 'para 10',
                  headingPath: ['Written Submissions'],
                  previousExcerpt:
                    'Authors should verify all case authorities cited in written submissions.',
                  newExcerpt:
                    'Authors must personally verify every case authority, statutory reference, and pinpoint before filing.',
                },
              ],
              removed: [],
            },
          }
        : {}),
    };
  });

  const attestations: AttestationEventRecord[] = responses
    .filter((r) => r.attestedAt !== null)
    .map((r, idx) => {
      const previousStatus =
        r.readinessStatus === 'drift_review_required' ? 'evidence_recorded' : 'not_assessed';
      const note =
        r.readinessStatus === 'drift_review_required'
          ? 'Flagged automatically after source SHA-256 update; awaiting auditor re-attestation.'
          : r.controlNotes.slice(0, 180) || 'Recorded initial readiness review.';
      return {
        id: `00000000-0000-4000-8000-000000009${String(idx + 1).padStart(3, '0')}`,
        responseId: r.id,
        obligationId: r.obligationId,
        policyId: r.policyId,
        actorEmail: r.attestedByEmail ?? DEMO_ACTOR_EMAIL,
        previousStatus,
        newStatus: r.readinessStatus,
        note,
        sourceContentHash: r.pinnedSourceContentHash,
        createdAt: r.attestedAt!,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  let evidenceRecorded = 0;
  let gapIdentified = 0;
  let notApplicableDocumented = 0;
  let driftReviewRequired = 0;
  let notAssessed = 0;
  let overdueGaps = 0;

  for (const r of responses) {
    switch (r.readinessStatus) {
      case 'evidence_recorded':
        evidenceRecorded += 1;
        break;
      case 'gap_identified':
        gapIdentified += 1;
        break;
      case 'not_applicable_documented':
        notApplicableDocumented += 1;
        break;
      case 'drift_review_required':
        driftReviewRequired += 1;
        break;
      case 'not_assessed':
        notAssessed += 1;
        break;
    }
    if (
      (r.readinessStatus === 'gap_identified' || r.readinessStatus === 'drift_review_required') &&
      r.dueDate !== null &&
      r.dueDate < todayDate
    ) {
      overdueGaps += 1;
    }
  }

  const unacknowledgedDrifts = driftEvents.filter((ev) => !ev.acknowledgedAt).length;

  return {
    assessment: {
      id: DEMO_ASSESSMENT_ID,
      orgId: DEMO_ORG_ID,
      title: DEMO_ASSESSMENT_TITLE,
      matterOrSystemRef: DEMO_ASSESSMENT_REF,
      audiences: ['financial_services', 'privacy_act_entity', 'court_user'],
      jurisdictions: ['federal', 'nsw', 'vic', 'qld', 'wa', 'sa', 'tas', 'act', 'nt'],
      selectedPolicyIds: catalog.policies.map((p) => p.id),
      catalogVersion: catalog.catalogVersion,
      status: 'active',
      createdAt: daysAgoTimestamp(todayDate, 45, 0),
      updatedAt: daysAgoTimestamp(todayDate, 1, 1),
      counts: {
        total: responses.length,
        evidenceRecorded,
        gapIdentified,
        notApplicableDocumented,
        driftReviewRequired,
        notAssessed,
        overdueGaps,
        unacknowledgedDrifts,
      },
    },
    catalog,
    responses,
    attestations,
    driftEvents,
  };
}

export async function loadDemoAssessmentDetail(options?: {
  catalogUrl?: string;
  fetchImpl?: typeof fetch;
  todayDate?: string;
}): Promise<AssessmentDetail> {
  const baseFetch = options?.fetchImpl ?? fetch;
  const timedFetch: typeof fetch = (input, init) => {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(2500)
        : undefined;
    return baseFetch(input, { ...init, signal: init?.signal ?? signal });
  };

  try {
    const liveCatalog = await fetchAuditCatalog(options?.catalogUrl, timedFetch);
    return buildDemoAssessmentDetail({
      catalog: liveCatalog,
      todayDate: options?.todayDate,
    });
  } catch {
    return buildDemoAssessmentDetail({
      catalog: null,
      todayDate: options?.todayDate,
    });
  }
}
