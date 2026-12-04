import { getCloudflareContext } from '@opennextjs/cloudflare';
import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse, readJsonBody } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { withDb, withDbTransaction } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import type { RateLimitBinding } from '@/lib/rate-limit';
import { createOrgCustomRule, listOrgCustomRules } from '@/lib/review-store';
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

export async function GET(request: Request) {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'viewer');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const enabledParam = new URL(request.url).searchParams.get('enabledOnly');
    const enabledOnly = enabledParam === 'true' || enabledParam === '1';

    const rules = await withDb((query) =>
      listOrgCustomRules(query, {
        orgId: session.activeOrg.id,
        enabledOnly,
      }),
    );

    return NextResponse.json({ rules });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'contributor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const body = await readJsonBody(request);

    if (typeof body.title !== 'string') {
      throw new ValidationError('Rule title must be between 3 and 160 characters.');
    }
    const title = body.title.trim();
    if (title.length < 3 || title.length > 160) {
      throw new ValidationError('Rule title must be between 3 and 160 characters.');
    }

    const rawRequirement =
      body.requirementText !== undefined
        ? body.requirementText
        : body.guidanceNote !== undefined
          ? body.guidanceNote
          : body.guidance;
    if (typeof rawRequirement !== 'string') {
      throw new ValidationError('Rule requirement text must be between 10 and 2000 characters.');
    }
    const requirementText = rawRequirement.trim();
    if (requirementText.length < 10 || requirementText.length > 2000) {
      throw new ValidationError('Rule requirement text must be between 10 and 2000 characters.');
    }

    let category: string | undefined;
    if (body.category !== undefined && body.category !== null) {
      if (typeof body.category !== 'string') {
        throw new ValidationError('Rule category must be between 1 and 60 characters.');
      }
      const trimmedCategory = body.category.trim();
      if (trimmedCategory.length > 60) {
        throw new ValidationError('Rule category must be between 1 and 60 characters.');
      }
      category = trimmedCategory || undefined;
    }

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

    const keywords = parseKeywordsField(body.keywords);

    const rule = await withDbTransaction((query) =>
      createOrgCustomRule(query, {
        orgId: session.activeOrg.id,
        actorUserId: session.user.id,
        actorRole: session.role,
        title,
        category,
        requirementText,
        keywords,
        severity,
        enabled,
      }),
    );

    return NextResponse.json({ rule }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
