import type { ClauseKind, ReproductionTier } from './types';

export const CLAUSE_KIND_LABELS: Record<ClauseKind, string> = {
  obligation: 'Obligation',
  prohibition: 'Prohibition',
  definition: 'Definition',
  scope: 'Scope',
  exception: 'Exception',
  guidance: 'Guidance',
  governance: 'Governance',
  procedural: 'Procedural',
  background: 'Background',
};

export const REPRODUCTION_TIER_LABELS: Record<ReproductionTier, string> = {
  verbatim_full: 'Verbatim (open licence)',
  pinpoint_excerpt: 'Pinpoint excerpt',
};

export function getClauseKindLabel(kind: ClauseKind): string {
  return CLAUSE_KIND_LABELS[kind];
}

export function getReproductionTierLabel(tier: ReproductionTier): string {
  return REPRODUCTION_TIER_LABELS[tier];
}
