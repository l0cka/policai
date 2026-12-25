import {
  courtAnswerBasisHash,
  type CourtAnswerRecord,
  type CourtAnswersRecord,
} from '@/lib/court-answers';
import { COURT_QUESTIONS, COURT_QUESTION_IDS } from '@/lib/court-questions';
import { parseReview } from '@/lib/rule-finder/scope';
import { isNonEmptyString, isRecord, type ValidationReport } from '@/lib/validate/primitives';
import type { CourtRequirement, Policy } from '@/types';

/**
 * Checks that every short answer is anchored to its own court's requirements.
 * A basis whose wording has moved is a warning, not an error: the site already
 * withholds that answer, and a source review must not wait on this file.
 */
export function validateCourtAnswers(
  candidates: unknown,
  requirements: readonly CourtRequirement[],
  policies: readonly Policy[],
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!Array.isArray(candidates)) {
    return { errors: ['court-answers: file must contain an array'], warnings };
  }
  const policiesById = new Map(policies.map((policy) => [policy.id, policy]));
  const requirementsById = new Map(requirements.map((item) => [item.id, item]));
  const withAnswers = new Set(
    candidates.filter((item) => isRecord(item) && item.answers).map((item) => item.policyId),
  );
  const seen = new Set<string>();

  const checkBasis = (label: string, policyId: string, basis: unknown, hash: unknown) => {
    if (!Array.isArray(basis) || basis.length === 0) {
      errors.push(`${label}: basis must name at least one requirement`);
      return;
    }
    const found = basis.flatMap((id) => requirementsById.get(id) ?? []);
    if (found.length !== basis.length) {
      errors.push(`${label}: basis names an unknown requirement`);
      return;
    }
    if (found.some((requirement) => requirement.policyId !== policyId)) {
      errors.push(`${label}: basis must come from ${policyId}`);
    }
    if (found.some((requirement) => requirement.verification.status === 'rejected')) {
      errors.push(`${label}: basis includes a rejected requirement`);
    }
    if (hash !== courtAnswerBasisHash(found.map((requirement) => requirement.source.quote))) {
      warnings.push(
        `${label}: the wording behind this answer changed, so the site withholds it until the answer is checked and basisHash updated`,
      );
    }
  };

  candidates.forEach((candidate, index) => {
    if (!isRecord(candidate) || !isNonEmptyString(candidate.policyId)) {
      errors.push(`court-answers[${index}]: missing policyId`);
      return;
    }
    const record = candidate as unknown as CourtAnswersRecord;
    const label = `court-answers ${record.policyId}`;
    if (seen.has(record.policyId)) errors.push(`${label}: duplicate policyId`);
    seen.add(record.policyId);
    if (policiesById.get(record.policyId)?.type !== 'practice_note') {
      errors.push(`${label}: policyId must match a court practice note`);
    }
    if (!isNonEmptyString(record.court)) errors.push(`${label}: missing court`);
    try {
      parseReview(record.review, label);
    } catch (error) {
      errors.push((error as Error).message);
    }
    for (const link of record.seeAlso ?? []) {
      if (!policiesById.has(link.policyId)) errors.push(`${label}: seeAlso names an unknown policy`);
      if (!isNonEmptyString(link.note)) errors.push(`${label}: seeAlso needs a note`);
    }

    if (Boolean(record.follows) === Boolean(record.answers)) {
      errors.push(`${label}: needs either answers or follows, not both`);
      return;
    }
    if (record.follows) {
      if (!withAnswers.has(record.follows.policyId)) {
        errors.push(`${label}: follows must name an instrument with its own answers`);
      }
      checkBasis(`${label} follows`, record.policyId, record.follows.basis, record.follows.basisHash);
      return;
    }
    for (const id of COURT_QUESTION_IDS) {
      const answer: CourtAnswerRecord | undefined = record.answers?.[id];
      if (!answer) {
        errors.push(`${label}: missing answer for ${id}`);
        continue;
      }
      if (answer.group === 'pending' || !Object.hasOwn(COURT_QUESTIONS[id].groups, answer.group)) {
        errors.push(`${label} ${id}: unknown group ${answer.group}`);
      }
      if (!isNonEmptyString(answer.answer)) errors.push(`${label} ${id}: missing answer`);
      if (answer.group !== 'none') {
        checkBasis(`${label} ${id}`, record.policyId, answer.basis, answer.basisHash);
      } else if (answer.basis.length > 0) {
        errors.push(`${label} ${id}: "none" cannot have a basis`);
      }
    }
  });
  return { errors, warnings };
}
