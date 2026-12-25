import type { Jurisdiction, ShownCourtRequirement } from '@/types';

/** The four questions a person asks of a court's AI rules, in display order. */
export const COURT_QUESTION_IDS = ['tell', 'evidence', 'keepOut', 'check'] as const;
export type CourtQuestionId = (typeof COURT_QUESTION_IDS)[number];

export type CourtAnswerTone = 'strong' | 'limited' | 'plain' | 'quiet';

interface CourtAnswerGroup {
  label: string;
  tone: CourtAnswerTone;
}

export interface CourtQuestion {
  label: string;
  /** Comparison headings, in display order. */
  groups: Record<string, CourtAnswerGroup>;
}

const NONE: CourtAnswerGroup = { label: 'Nothing recorded', tone: 'quiet' };
const PENDING: CourtAnswerGroup = { label: 'Awaiting review', tone: 'quiet' };

export const COURT_QUESTIONS: Record<CourtQuestionId, CourtQuestion> = {
  tell: {
    label: 'Do I have to tell the court?',
    groups: {
      yes: { label: 'Yes, up front', tone: 'strong' },
      documents: { label: 'In certain documents', tone: 'limited' },
      asked: { label: 'When asked, or in some cases', tone: 'plain' },
      none: NONE,
      pending: PENDING,
    },
  },
  evidence: {
    label: 'Can AI help write affidavits or witness statements?',
    groups: {
      no: { label: 'Not for the content', tone: 'strong' },
      care: { label: 'With care', tone: 'limited' },
      none: NONE,
      pending: PENDING,
    },
  },
  keepOut: {
    label: 'What must I keep out of AI tools?',
    groups: {
      restricted: { label: 'Restricted or confidential material', tone: 'strong' },
      public: { label: 'Confidential material, in tools that are not secure', tone: 'limited' },
      none: NONE,
      pending: PENDING,
    },
  },
  check: {
    label: 'Who has to check the output?',
    groups: {
      person: { label: 'A person, not only an AI tool', tone: 'strong' },
      responsible: { label: 'The person responsible for the document', tone: 'limited' },
      none: NONE,
      pending: PENDING,
    },
  },
};

/** Why a question has no short answer; absent when it has one. */
export type CourtAnswerGap = 'none' | 'pending';

export const COURT_ANSWER_GAP_TEXT: Record<CourtAnswerGap, string> = {
  none: 'The register records no requirement on this question for this instrument. That is not a statement that no rule applies.',
  pending:
    'The requirements behind this answer have not finished review, so it is withheld. Check the official source.',
};

/**
 * A recorded quote without the Markdown its extraction left behind: quote
 * markers, emphasis and link targets. The words themselves are never changed.
 */
export function readableQuote(quote: string): string {
  return quote
    .replace(/(^|\s)(?:>\s+)+/g, '$1')
    .replace(/\[([^\]]+)\]\(https?:[^)\s]*\)/g, '$1')
    .replace(/(^|[\s(“‘])_([^_]+)_(?=$|[\s.,;:)”’])/g, '$1$2');
}

export interface ShownCourtAnswer {
  group: string;
  answer: string;
  gap?: CourtAnswerGap;
  /** The verified requirements the answer summarises, in reading order. */
  basis: ShownCourtRequirement[];
}

export interface CourtInstrumentLink {
  policyId: string;
  title: string;
  note: string;
}

export interface CourtAnswers {
  policyId: string;
  court: string;
  jurisdiction: Jurisdiction;
  /** Set when the court adopts another court's instrument. */
  follows?: { policyId: string; court: string; title: string; adoption: ShownCourtRequirement };
  answers: Record<CourtQuestionId, ShownCourtAnswer>;
  seeAlso: CourtInstrumentLink[];
}

/** What the comparison ships up front; the wording loads when a row opens. */
export interface CourtComparisonRow {
  policyId: string;
  court: string;
  jurisdiction: Jurisdiction;
  follows?: string;
  answers: Record<
    CourtQuestionId,
    Pick<ShownCourtAnswer, 'group' | 'answer' | 'gap'> & { basisIds: string[]; locator?: string }
  >;
}
