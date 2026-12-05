import { getPolicies, getRuleScopes } from '@/lib/data-service';
import {
  checkPublicApiRequest,
  enumListParam,
  publicApiInternalError,
  publicApiJson,
  publicApiOptions,
} from '@/lib/public-api';
import { STATE_JURISDICTIONS } from '@/lib/rule-finder/questions';
import {
  AUDIENCES,
  findRules,
  reviewedRuleCount,
  type FinderPolicy,
} from '@/lib/rule-finder/scope';
import { parseSourceUrl } from '@/lib/source-url';

const AUDIENCE_KEYS = AUDIENCES.map(({ key }) => key);

export async function GET(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  try {
    const { searchParams } = parseSourceUrl(request.url);
    const audiences = enumListParam(
      searchParams,
      'who',
      AUDIENCE_KEYS,
      'audience',
    );
    if (audiences.error) return audiences.error;
    const jurisdictions = enumListParam(
      searchParams,
      'j',
      STATE_JURISDICTIONS,
      'state or territory jurisdiction',
    );
    if (jurisdictions.error) return jurisdictions.error;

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

    const groups = findRules(reviewed, rows, {
      audiences: new Set(audiences.value),
      jurisdictions: new Set(jurisdictions.value),
    });
    const total = groups.reduce((sum, group) => sum + group.rules.length, 0);

    return publicApiJson({
      data: groups,
      total,
      success: true,
    });
  } catch (error) {
    return publicApiInternalError('rule-finder', error);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
