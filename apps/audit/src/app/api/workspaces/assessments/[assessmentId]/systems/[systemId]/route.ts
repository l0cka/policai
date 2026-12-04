import { getCloudflareContext } from '@opennextjs/cloudflare';
import { NextResponse } from 'next/server';
import {
  deleteAiSystem,
  parseUpdateAiSystemInput,
  updateAiSystem,
} from '@/lib/ai-systems-store';
import { assertSameOrigin, errorResponse, readJsonBody } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import type { RateLimitBinding } from '@/lib/rate-limit';
import { getCurrentSession } from '@/lib/session';
import { isUuid } from '@/lib/workspace';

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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ assessmentId: string; systemId: string }> },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'contributor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { assessmentId, systemId } = await context.params;
    const body = await readJsonBody(request);
    const patch = parseUpdateAiSystemInput(body);

    if (!isUuid(assessmentId) || !isUuid(systemId)) {
      return NextResponse.json({ error: 'AI system not found.' }, { status: 404 });
    }

    const system = await withDbTransaction((query) =>
      updateAiSystem(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        systemId,
        actorUserId: session.user.id,
        actorRole: session.role,
        patch,
      }),
    );

    if (!system) {
      return NextResponse.json({ error: 'AI system not found.' }, { status: 404 });
    }

    return NextResponse.json({ system });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ assessmentId: string; systemId: string }> },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'auditor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { assessmentId, systemId } = await context.params;
    if (!isUuid(assessmentId) || !isUuid(systemId)) {
      return NextResponse.json({ error: 'AI system not found.' }, { status: 404 });
    }

    const deleted = await withDbTransaction((query) =>
      deleteAiSystem(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        systemId,
        actorRole: session.role,
      }),
    );

    if (!deleted) {
      return NextResponse.json({ error: 'AI system not found.' }, { status: 404 });
    }

    return NextResponse.json({ deleted: true, systemId });
  } catch (error) {
    return errorResponse(error);
  }
}
