import type { z } from 'zod';
import { OBLIGATION_DOMAINS, OBLIGATION_MODALITIES } from '@/lib/obligations';
import type { Policy } from '@/types';
import { extractedRequirementFields, validateExtractedRequirements } from './extracted-requirement';
import type { ValidationReport } from './primitives';
import { oneOf, record } from './schema';

const obligationSchema = record(
  {
    ...extractedRequirementFields,
    domain: oneOf(OBLIGATION_DOMAINS, 'invalid domain'),
    modality: oneOf(OBLIGATION_MODALITIES, 'invalid modality'),
  },
  'obligation must be an object',
);

export type InstrumentObligation = z.infer<typeof obligationSchema>;

export function validateObligations(raw: unknown, policies: readonly Policy[]): ValidationReport {
  if (!Array.isArray(raw)) {
    return { errors: ['obligations: root value must be an array'], warnings: [] };
  }
  return validateExtractedRequirements(raw, policies, {
    name: 'obligations',
    noun: 'obligations',
    schema: obligationSchema,
  });
}
