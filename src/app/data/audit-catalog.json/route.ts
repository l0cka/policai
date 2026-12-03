import { NextResponse } from 'next/server';
import { getChunkDiffs } from '@/lib/chunks/store';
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
  const [policies, ruleScopes, courtRequirements, obligations, chunkDiffsFile] =
    await Promise.all([
      getPolicies(),
      getRuleScopes(),
      getPublicCourtRequirements(),
      getObligations(),
      getChunkDiffs(),
    ]);

  const catalog = buildAuditCatalog({
    policies,
    ruleScopes,
    courtRequirements,
    obligations,
    chunkDiffs: chunkDiffsFile.diffs,
  });

  return NextResponse.json(catalog);
}
