import { NextResponse } from 'next/server';
import { errorResponse, isJsonRequest, readFormBody, readJsonBody } from '@/lib/api';
import {
  buildBetaCookieHeader,
  createBetaCookieToken,
  readBetaConfig,
  sanitizeBetaRedirectPath,
  verifyBetaAccessCode,
} from '@/lib/beta-gate';
import { allowBetaUnlockRequest } from '@/lib/beta-rate-limit';

const RATE_LIMITED_MESSAGE = 'Too many beta access attempts. Wait a minute, then try again.';
const INVALID_CODE_MESSAGE =
  'That beta access code is not recognised. Check your invite email or contact audit@policai.org.';
const NOT_CONFIGURED_MESSAGE =
  'Private beta passcode access is not enabled yet. Contact audit@policai.org for early access.';

export async function POST(request: Request) {
  try {
    const json = isJsonRequest(request);
    let code = '';
    let redirectTo = '/';

    if (json) {
      const body = await readJsonBody(request);
      code = String(body.code ?? '');
      redirectTo = sanitizeBetaRedirectPath(
        typeof body.next === 'string' ? body.next : typeof body.redirectTo === 'string' ? body.redirectTo : '/',
      );
    } else {
      const form = await readFormBody(request);
      code = String(form.get('code') ?? '');
      redirectTo = sanitizeBetaRedirectPath(
        String(form.get('next') ?? form.get('redirectTo') ?? '/'),
      );
    }

    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;

    const fail = (status: number, errorKey: string, message: string) => {
      if (json) {
        const headers: HeadersInit = status === 429 ? { 'Retry-After': '60' } : {};
        return NextResponse.json({ error: message }, { status, headers });
      }
      const target = new URL('/', origin);
      target.searchParams.set('betaError', errorKey);
      if (redirectTo !== '/') {
        target.searchParams.set('next', redirectTo);
      }
      target.hash = 'beta-access';
      return NextResponse.redirect(target, 303);
    };

    if (!(await allowBetaUnlockRequest(request))) {
      return fail(429, 'rate_limited', RATE_LIMITED_MESSAGE);
    }

    const config = readBetaConfig();
    if (!config.enabled) {
      if (json) {
        return NextResponse.json({ unlocked: true, redirectTo });
      }
      return NextResponse.redirect(new URL(redirectTo, origin), 303);
    }

    if (!config.accessCode) {
      return fail(503, 'not_configured', NOT_CONFIGURED_MESSAGE);
    }

    if (!(await verifyBetaAccessCode(code))) {
      return fail(403, 'invalid_code', INVALID_CODE_MESSAGE);
    }

    const { token, expiresAt } = await createBetaCookieToken();
    const cookieHeader = buildBetaCookieHeader(token, expiresAt);

    if (json) {
      const response = NextResponse.json({ unlocked: true, redirectTo });
      response.headers.append('Set-Cookie', cookieHeader);
      return response;
    }

    const response = NextResponse.redirect(new URL(redirectTo, origin), 303);
    response.headers.append('Set-Cookie', cookieHeader);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
