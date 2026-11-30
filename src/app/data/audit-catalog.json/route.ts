import { NextResponse } from 'next/server';
import { getPublicCourtRequirements } from '@/lib/court-requirements';
import {
  getObligations,
  getPolicies,
  getRuleScopes,
} from '@/lib/data-service';
import { buildAuditCatalog } from '@/lib/obligations';

export const dynamic = 'force-static';
export const revalidate = 3600;

export async function GET() {
  const [policies, ruleScopes, courtRequirements, obligations] =
    await Promise.all([
      getPolicies(),
      getRuleScopes(),
      getPublicCourtRequirements(),
      getObligations(),
    ]);

  const catalog = buildAuditCatalog({
    policies,
    ruleScopes,
    courtRequirements,
    obligations,
  });

  return NextResponse.json(catalog);
}
