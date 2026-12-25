import { createHash } from 'node:crypto';
import { getPublicCourtRequirements, toShownRequirement } from '@/lib/court-requirements';
import {
  COURT_QUESTION_IDS,
  type CourtAnswers,
  type CourtComparisonRow,
  type CourtQuestionId,
  type ShownCourtAnswer,
} from '@/lib/court-questions';
import { dataFile } from '@/lib/data-files';
import { getPolicies } from '@/lib/data-service';
import { readJsonFile } from '@/lib/file-store';
import type { ScopeReview } from '@/lib/rule-finder/scope';
import type { CourtRequirement, PublicCourtRequirement } from '@/types';

/**
 * An editorial short answer and the requirements it summarises. `basisHash`
 * fingerprints the quotes the wording was written against.
 */
export interface CourtAnswerRecord {
  group: string;
  answer: string;
  basis: string[];
  basisHash?: string;
}

export interface CourtAnswersRecord {
  policyId: string;
  court: string;
  /** `draft` until an editor checks the short answers against the wording. */
  review: ScopeReview;
  follows?: { policyId: string; basis: string[]; basisHash: string };
  answers?: Record<CourtQuestionId, CourtAnswerRecord>;
  seeAlso?: { policyId: string; note: string }[];
}

export function courtAnswerBasisHash(quotes: readonly string[]): string {
  return createHash('sha256').update(quotes.join('\n')).digest('hex').slice(0, 16);
}

/**
 * The requirements behind an answer, or null when any is not public or its
 * wording has changed since the answer was written: an answer never outlives
 * the text it summarises.
 */
function currentBasis(
  basis: readonly string[],
  basisHash: string | undefined,
  requirements: ReadonlyMap<string, CourtRequirement>,
): CourtRequirement[] | null {
  const found = basis.flatMap((id) => requirements.get(id) ?? []);
  if (found.length !== basis.length) return null;
  const hash = courtAnswerBasisHash(found.map((requirement) => requirement.source.quote));
  return hash === basisHash ? found : null;
}

const PENDING_ANSWER: ShownCourtAnswer = {
  group: 'pending',
  answer: 'Awaiting review',
  gap: 'pending',
  basis: [],
};

function shownAnswer(
  record: CourtAnswerRecord,
  requirements: ReadonlyMap<string, CourtRequirement>,
): ShownCourtAnswer {
  if (record.group === 'none') {
    return { group: 'none', answer: record.answer, gap: 'none', basis: [] };
  }
  const basis = currentBasis(record.basis, record.basisHash, requirements);
  if (!basis?.length) return PENDING_ANSWER;
  return { group: record.group, answer: record.answer, basis: basis.map(toShownRequirement) };
}

function shownAnswers(
  answers: Record<CourtQuestionId, CourtAnswerRecord> | undefined,
  requirements: ReadonlyMap<string, CourtRequirement>,
): Record<CourtQuestionId, ShownCourtAnswer> {
  return Object.fromEntries(
    COURT_QUESTION_IDS.map((id) => [
      id,
      answers ? shownAnswer(answers[id], requirements) : PENDING_ANSWER,
    ]),
  ) as Record<CourtQuestionId, ShownCourtAnswer>;
}

/** Reviewed short answers for every public, active court instrument that has them. */
export async function getCourtAnswers(): Promise<CourtAnswers[]> {
  const [records, policies, publicRequirements] = await Promise.all([
    readJsonFile<CourtAnswersRecord[]>(dataFile('courtAnswers'), []),
    getPolicies({ type: 'practice_note' }),
    getPublicCourtRequirements(),
  ]);
  return resolveCourtAnswers(records, policies, publicRequirements);
}

export function resolveCourtAnswers(
  records: readonly CourtAnswersRecord[],
  policies: Awaited<ReturnType<typeof getPolicies>>,
  publicRequirements: readonly PublicCourtRequirement[],
): CourtAnswers[] {
  const policiesById = new Map(policies.map((policy) => [policy.id, policy]));
  const recordsById = new Map(records.map((record) => [record.policyId, record]));
  const requirements = new Map(
    publicRequirements.map((requirement) => [requirement.id, requirement]),
  );

  return records.flatMap((record): CourtAnswers[] => {
    const policy = policiesById.get(record.policyId);
    if (policy?.status !== 'active' || record.review.status !== 'reviewed') return [];

    let answers = record.answers;
    let follows: CourtAnswers['follows'];
    if (record.follows) {
      const target = policiesById.get(record.follows.policyId);
      const targetRecord = recordsById.get(record.follows.policyId);
      const adoption = currentBasis(record.follows.basis, record.follows.basisHash, requirements);
      if (
        target?.status === 'active' &&
        targetRecord?.review.status === 'reviewed' &&
        adoption?.length
      ) {
        answers = targetRecord.answers;
        follows = {
          policyId: target.id,
          court: targetRecord.court,
          title: target.title,
          adoption: toShownRequirement(adoption[0]),
        };
      }
    }

    return [
      {
        policyId: policy.id,
        court: record.court,
        jurisdiction: policy.jurisdiction,
        ...(follows ? { follows } : {}),
        answers: shownAnswers(answers, requirements),
        seeAlso: (record.seeAlso ?? []).flatMap(({ policyId, note }) => {
          const linked = policiesById.get(policyId);
          return linked ? [{ policyId, note, title: linked.title }] : [];
        }),
      },
    ];
  });
}

export function toComparisonRow({
  policyId,
  court,
  jurisdiction,
  follows,
  answers,
}: CourtAnswers): CourtComparisonRow {
  return {
    policyId,
    court,
    jurisdiction,
    ...(follows ? { follows: follows.court } : {}),
    answers: Object.fromEntries(
      COURT_QUESTION_IDS.map((id) => {
        const { group, answer, gap, basis } = answers[id];
        return [
          id,
          {
            group,
            answer,
            ...(gap ? { gap } : {}),
            basisIds: basis.map((requirement) => requirement.id),
            ...(basis[0] ? { locator: basis[0].source.locator } : {}),
          },
        ];
      }),
    ) as CourtComparisonRow['answers'],
  };
}
