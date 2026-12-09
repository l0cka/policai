import { getClauseKindLabel } from '@/lib/chunks/labels';
import type { ClauseSearchHit } from '@/lib/chunks/search';
import { getJurisdictionName, getPolicyStatusName } from '@/types';
import {
  audienceLabel,
  LEGAL_FORCES,
  type FinderAnswers,
  type FinderPolicy,
  type FoundRule,
  type LegalForce,
} from './scope';

export function formatFoundRulesMarkdown<P extends FinderPolicy>(
  groups: readonly { force: LegalForce; rules: FoundRule<P>[] }[],
  answers: FinderAnswers,
  origin = 'https://policai.org',
  matchedClauses?: ReadonlyMap<string, readonly ClauseSearchHit[]>,
): string {
  const total = groups.reduce((sum, group) => sum + group.rules.length, 0);
  const where = [...answers.jurisdictions].map(getJurisdictionName);
  const lines: string[] = [
    `# Policai AI Rule Finder (${total} ${total === 1 ? 'rule' : 'rules'})`,
    '',
    `Scope: Commonwealth rules${where.length ? ` and ${where.join(', ')}` : ''}.`,
  ];
  if (answers.useCase?.trim()) {
    lines.push(`AI use case: ${answers.useCase.trim()}`);
  }
  lines.push('');

  for (const group of groups) {
    const force = LEGAL_FORCES.find(({ key }) => key === group.force);
    lines.push(`## ${force?.label ?? group.force} (${group.rules.length})`);
    lines.push('');
    for (const { policy, rule } of group.rules) {
      lines.push(
        `- **[${policy.title}](${origin}/policies/${policy.id})** (${getJurisdictionName(policy.jurisdiction)} · ${getPolicyStatusName(policy.status)})`,
      );
      lines.push(`  > "${rule.scope.quote}"`);
      lines.push(
        `  Source: [${rule.scope.pinpoint}](${rule.scope.url}) · Applies to: ${rule.appliesTo.map(audienceLabel).join(', ')}`,
      );
      const clauses = matchedClauses?.get(policy.id) ?? [];
      for (const clause of clauses) {
        lines.push(
          `  - Matched ${getClauseKindLabel(clause.clauseKind).toLowerCase()} ([${clause.locator}](${origin}/policies/${policy.id}#chunk-${encodeURIComponent(clause.anchorSlug)})): "${clause.excerpt}"`,
        );
      }
    }
    lines.push('');
  }

  lines.push(
    '_General information only, not legal advice. Verify against the primary instrument._',
  );
  return lines.join('\n');
}
