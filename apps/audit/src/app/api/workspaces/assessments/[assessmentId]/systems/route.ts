import { getCloudflareContext } from '@opennextjs/cloudflare';
import { NextResponse } from 'next/server';
import {
  createAiSystem,
  listAssessmentAiSystems,
  parseCreateAiSystemInput,
} from '@/lib/ai-systems-store';
import { computeSystemDriftImpacts, summarizeAiSystems } from '@/lib/ai-systems-types';
import { assertSameOrigin, errorResponse, readJsonBody } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import type { AuditCatalog } from '@/lib/catalog';
import { withDb, withDbTransaction } from '@/lib/db';
import type { RateLimitBinding } from '@/lib/rate-limit';
import { getCurrentSession } from '@/lib/session';
import { isUuid, type ReadinessStatus } from '@/lib/workspace';

interface AuditRateLimitEnv {
  RATE_LIMIT_AUDIT_API?: RateLimitBinding;
}

function clientRateKey(ip: string): string {
  if (!ip.includes(':')) return `ip4:${ip}`;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const missing = ip.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  const groups = [
    ...headGroups,
    ...Array<string>(Math.max(missing, 0)).fill('0'),
    ...tailGroups,
  ];
  return `ip6:${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')}`;
}

async function checkAuditApiRateLimit(
  request: Request,
  orgId: string,
): Promise<NextResponse | null> {
  const onWorkers =
    typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
  if (!onWorkers) return null;
  const limiter = (getCloudflareContext().env as AuditRateLimitEnv).RATE_LIMIT_AUDIT_API;
  if (!limiter) return null;
  const keys = [`audit-api:org:${orgId}`];
  const ip = request.headers.get('cf-connecting-ip')?.trim();
  if (ip) keys.push(`audit-api:${clientRateKey(ip)}`);
  const results = await Promise.all(keys.map((key) => limiter.limit({ key })));
  if (results.every((result) => result.success)) return null;
  return NextResponse.json(
    { error: 'Too many requests. Wait a moment, then try again.' },
    { status: 429, headers: { 'Retry-After': '60' } },
  );
}

export async function GET(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'viewer');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { assessmentId } = await context.params;
    if (!isUuid(assessmentId)) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    const loaded = await withDb(async (query) => {
      const assessmentRes = await query<{
        id: string;
        payload: AuditCatalog | null;
      }>(
        `SELECT a.id, cs.payload
         FROM assessments a
         LEFT JOIN catalog_snapshots cs ON cs.catalog_version = a.catalog_version
         WHERE a.id = $1 AND a.org_id = $2`,
        [assessmentId, session.activeOrg.id],
      );
      const assessment = assessmentRes.rows[0];
      if (!assessment) return null;

      const systems = await listAssessmentAiSystems(query, {
        orgId: session.activeOrg.id,
        assessmentId,
      });

      const responsesRes = await query<{
        obligation_id: string;
        policy_id: string;
        readiness_status: ReadinessStatus;
      }>(
        `SELECT obligation_id, policy_id, readiness_status
         FROM obligation_responses
         WHERE assessment_id = $1 AND org_id = $2`,
        [assessmentId, session.activeOrg.id],
      );

      const driftRes = await query<{
        policy_id: string;
        acknowledged_at: string | null;
      }>(
        `SELECT policy_id, acknowledged_at
         FROM drift_events
         WHERE assessment_id = $1 AND org_id = $2`,
        [assessmentId, session.activeOrg.id],
      );

      const policies = Array.isArray(assessment.payload?.policies)
        ? assessment.payload.policies
        : [];
      const driftImpactsBySystemId = computeSystemDriftImpacts(
        systems,
        responsesRes.rows.map((row) => ({
          obligationId: row.obligation_id,
          policyId: row.policy_id,
          readinessStatus: row.readiness_status,
        })),
        driftRes.rows.map((row) => ({
          policyId: row.policy_id,
          acknowledgedAt: row.acknowledged_at,
        })),
        policies,
      );
      const summary = summarizeAiSystems(systems, driftImpactsBySystemId);

      return { systems, driftImpactsBySystemId, summary };
    });

    if (!loaded) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    return NextResponse.json(loaded);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'contributor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { assessmentId } = await context.params;
    const body = await readJsonBody(request);
    const payload = parseCreateAiSystemInput(body);

    if (!isUuid(assessmentId)) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    const system = await withDbTransaction((query) =>
      createAiSystem(query, {
        ...payload,
        orgId: session.activeOrg.id,
        assessmentId,
        actorUserId: session.user.id,
        actorRole: session.role,
      }),
    );

    if (!system) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    return NextResponse.json({ system }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
