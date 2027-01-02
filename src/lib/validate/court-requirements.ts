import type { z } from 'zod';
import { COURT_REQUIREMENT_MODALITIES, type Policy } from '@/types';
import { extractedRequirementFields, validateExtractedRequirements } from './extracted-requirement';
import type { ValidationReport } from './primitives';
import { oneOf, record } from './schema';

const courtRequirementSchema = record(
  {
    ...extractedRequirementFields,
    modality: oneOf(COURT_REQUIREMENT_MODALITIES, 'invalid modality'),
  },
  'requirement must be an object',
);

export type CourtRequirement = z.infer<typeof courtRequirementSchema>;

export function validateCourtRequirements(
  requirements: readonly unknown[],
  policies: readonly Policy[],
): ValidationReport {
  return validateExtractedRequirements(requirements, policies, {
    name: 'court-requirements',
    noun: 'requirements',
    schema: courtRequirementSchema,
    policyError: (policy) =>
      policy.type === 'practice_note'
        ? undefined
        : 'policyId must reference a court practice note',
  });
}
