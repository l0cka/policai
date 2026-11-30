import { getPolicies, getRuleScopes } from '@/lib/data-service';
import {
  checkPublicApiRequest,
  publicApiError,
  publicApiJson,
  publicApiOptions,
} from '@/lib/public-api';
import { STATE_JURISDICTIONS } from '@/lib/rule-finder/questions';
import {
  findRules,
  isAudience,
  reviewedRuleCount,
  type Audience,
  type FinderPolicy,
} from '@/lib/rule-finder/scope';
import { parseSourceUrl } from '@/lib/source-url';
import type { Jurisdiction } from '@/types';

const STATE_SET = new Set<string>(STATE_JURISDICTIONS);

export async function GET(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  const { searchParams } = parseSourceUrl(request.url);
  const rawWho = searchParams.get('who');
  const rawJ = searchParams.get('j');

  const audiences = new Set<Audience>();
  if (rawWho) {
    for (const token of rawWho.split(',').filter(Boolean)) {
      if (!isAudience(token)) {
        return publicApiError(`Invalid audience: ${token}`);
      }
      audiences.add(token);
    }
  }

  const jurisdictions = new Set<Jurisdiction>();
  if (rawJ) {
    for (const token of rawJ.split(',').filter(Boolean)) {
      if (!STATE_SET.has(token)) {
        return publicApiError(`Invalid state or territory jurisdiction: ${token}`);
      }
      jurisdictions.add(token as Jurisdiction);
    }
  }

  const [scopes, policies] = await Promise.all([getRuleScopes(), getPolicies()]);
  if (reviewedRuleCount(scopes) === 0) {
    return publicApiJson({ data: [], total: 0, success: true });
  }

  const reviewed = scopes.filter(
    (scope) => scope.kind === 'rule' && scope.review.status === 'reviewed',
  );
  const rows: FinderPolicy[] = policies.map(({ id, title, jurisdiction, status }) => ({
    id,
    title,
    jurisdiction,
    status,
  }));

  const groups = findRules(reviewed, rows, { audiences, jurisdictions });
  const total = groups.reduce((sum, group) => sum + group.rules.length, 0);

  return publicApiJson({
    data: groups,
    total,
    success: true,
  });
}

export function OPTIONS() {
  return publicApiOptions();
}
