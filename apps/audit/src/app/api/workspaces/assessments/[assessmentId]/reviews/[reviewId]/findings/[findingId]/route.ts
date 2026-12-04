import { getCloudflareContext } from '@opennextjs/cloudflare';
import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse, optionalText, readJsonBody } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import type { RateLimitBinding } from '@/lib/rate-limit';
import { updateFindingDisposition } from '@/lib/review-store';
import { isFindingDisposition } from '@/lib/review-types';
import { getCurrentSession } from '@/lib/session';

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
  context: {
    params: Promise<{ assessmentId: string; reviewId: string; findingId: string }>;
  },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'contributor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { assessmentId, reviewId, findingId } = await context.params;
    const body = await readJsonBody(request);

    if (!isFindingDisposition(body.disposition)) {
      throw new ValidationError(
        'Disposition must be open, routed_to_gap, or dismissed_with_note.',
      );
    }
    const disposition = body.disposition;

    const rawNote =
      body.rationaleNote !== undefined
        ? optionalText(body.rationaleNote)
        : optionalText(body.dispositionNote);
    const dispositionNote = rawNote === undefined || rawNote === null ? '' : rawNote.trim();
    if (dispositionNote.length > 1000) {
      throw new ValidationError('Disposition note must be 1000 characters or fewer.');
    }

    const result = await withDbTransaction((query) =>
      updateFindingDisposition(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        reviewId,
        findingId,
        actorUserId: session.user.id,
        actorEmail: session.user.email,
        actorRole: session.role,
        disposition,
        dispositionNote,
      }),
    );

    if (!result) {
      return NextResponse.json({ error: 'Review finding not found.' }, { status: 404 });
    }

    return NextResponse.json({
      finding: result.finding,
      updatedResponse: result.routedResponse,
      summaryCounts: result.summaryCounts,
      attestationEvent: result.attestationEvent,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
