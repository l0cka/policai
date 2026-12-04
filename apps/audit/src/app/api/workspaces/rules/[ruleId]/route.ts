import { getCloudflareContext } from '@opennextjs/cloudflare';
import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse, readJsonBody } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import type { RateLimitBinding } from '@/lib/rate-limit';
import { deleteOrgCustomRule, updateOrgCustomRule } from '@/lib/review-store';
import { isReviewSeverity, type ReviewSeverity } from '@/lib/review-types';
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

function parseKeywordsField(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  throw new ValidationError('Rule keywords must be a string or an array of strings.');
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ ruleId: string }> },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'contributor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { ruleId } = await context.params;
    const body = await readJsonBody(request);

    let title: string | undefined;
    if (body.title !== undefined) {
      if (typeof body.title !== 'string') {
        throw new ValidationError('Rule title must be between 3 and 160 characters.');
      }
      const trimmed = body.title.trim();
      if (trimmed.length < 3 || trimmed.length > 160) {
        throw new ValidationError('Rule title must be between 3 and 160 characters.');
      }
      title = trimmed;
    }

    let category: string | undefined;
    if (body.category !== undefined) {
      if (typeof body.category !== 'string') {
        throw new ValidationError('Rule category must be between 1 and 60 characters.');
      }
      const trimmed = body.category.trim();
      if (trimmed.length < 1 || trimmed.length > 60) {
        throw new ValidationError('Rule category must be between 1 and 60 characters.');
      }
      category = trimmed;
    }

    const rawRequirement =
      body.requirementText !== undefined
        ? body.requirementText
        : body.guidanceNote !== undefined
          ? body.guidanceNote
          : body.guidance;
    let requirementText: string | undefined;
    if (rawRequirement !== undefined) {
      if (typeof rawRequirement !== 'string') {
        throw new ValidationError('Rule requirement text must be between 10 and 2000 characters.');
      }
      const trimmed = rawRequirement.trim();
      if (trimmed.length < 10 || trimmed.length > 2000) {
        throw new ValidationError('Rule requirement text must be between 10 and 2000 characters.');
      }
      requirementText = trimmed;
    }

    const keywords = parseKeywordsField(body.keywords);

    let severity: ReviewSeverity | undefined;
    if (body.severity !== undefined) {
      if (!isReviewSeverity(body.severity)) {
        throw new ValidationError(
          'Rule severity must be attention_required, review_recommended, or addressed_in_draft.',
        );
      }
      severity = body.severity;
    }

    let enabled: boolean | undefined;
    if (body.enabled !== undefined) {
      if (typeof body.enabled !== 'boolean') {
        throw new ValidationError('Rule enabled flag must be a boolean.');
      }
      enabled = body.enabled;
    }

    const rule = await withDbTransaction((query) =>
      updateOrgCustomRule(query, {
        orgId: session.activeOrg.id,
        ruleId,
        actorRole: session.role,
        patch: {
          title,
          category,
          requirementText,
          keywords,
          severity,
          enabled,
        },
      }),
    );

    if (!rule) {
      return NextResponse.json({ error: 'Custom rule not found.' }, { status: 404 });
    }

    return NextResponse.json({ rule });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ ruleId: string }> },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'auditor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { ruleId } = await context.params;

    const deleted = await withDbTransaction((query) =>
      deleteOrgCustomRule(query, {
        orgId: session.activeOrg.id,
        ruleId,
        actorRole: session.role,
      }),
    );

    if (!deleted) {
      return NextResponse.json({ error: 'Custom rule not found.' }, { status: 404 });
    }

    return NextResponse.json({ deleted: true, ruleId });
  } catch (error) {
    return errorResponse(error);
  }
}
