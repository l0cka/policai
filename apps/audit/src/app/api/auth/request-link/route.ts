import { NextResponse } from 'next/server';
import { errorResponse, isJsonRequest, readFormBody, readJsonBody } from '@/lib/api';
import { createMagicLink, normalizeEmail, sanitizeRedirectPath } from '@/lib/auth';
import { isBetaEmailAllowed } from '@/lib/beta-gate';
import { withDbTransaction } from '@/lib/db';
import { createPostmarkTransportFromEnv } from '@/lib/email';
import { assertTermsAccepted } from '@/lib/legal';
import { allowSignInRequest } from '@/lib/rate-limit';

const RATE_LIMITED_MESSAGE = 'Too many sign-in requests. Wait a while, then try again.';
const BETA_INVITE_MESSAGE =
  'This email address is not on the private beta list yet. Contact audit@policai.org to request an invite.';

export async function POST(request: Request) {
  try {
    const json = isJsonRequest(request);
    let email = '';
    let orgName = '';
    let redirectTo = '/workspaces';
    let acceptTerms: unknown;

    if (json) {
      const body = await readJsonBody(request);
      email = String(body.email ?? '');
      orgName = String(body.orgName ?? '');
      redirectTo = sanitizeRedirectPath(String(body.redirectTo ?? '/workspaces'));
      acceptTerms = body.acceptTerms;
    } else {
      const form = await readFormBody(request);
      email = String(form.get('email') ?? '');
      orgName = String(form.get('orgName') ?? '');
      redirectTo = sanitizeRedirectPath(String(form.get('redirectTo') ?? '/workspaces'));
      acceptTerms = form.get('acceptTerms');
    }
    assertTermsAccepted(acceptTerms);

    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    const rateLimited = () => {
      if (json) {
        return NextResponse.json(
          { error: RATE_LIMITED_MESSAGE },
          { status: 429, headers: { 'Retry-After': '60' } },
        );
      }
      const limitedUrl = new URL('/login', origin);
      limitedUrl.searchParams.set('error', 'rate_limited');
      return NextResponse.redirect(limitedUrl, 303);
    };
    const normalizedEmail = normalizeEmail(email);
    if (!isBetaEmailAllowed(normalizedEmail)) {
      if (json) {
        return NextResponse.json({ error: BETA_INVITE_MESSAGE }, { status: 403 });
      }
      const blockedUrl = new URL('/login', origin);
      blockedUrl.searchParams.set('error', 'beta_not_invited');
      blockedUrl.searchParams.set('email', normalizedEmail);
      return NextResponse.redirect(blockedUrl, 303);
    }

    if (!(await allowSignInRequest(request, normalizedEmail))) return rateLimited();

    const issued = await withDbTransaction((query) =>
      createMagicLink(query, { email, orgName, redirectTo }),
    );
    if (!issued) return rateLimited();

    const verifyUrl = `${origin}/api/auth/verify?token=${encodeURIComponent(issued.token)}`;
    const transport = createPostmarkTransportFromEnv();

    if (transport) {
      await transport.send({
        to: issued.email,
        subject: 'Sign in to Policai Audit',
        tag: 'audit-magic-link',
        textBody: [
          'Use the link below to sign in to your Policai Audit workspace:',
          '',
          verifyUrl,
          '',
          'This sign-in link expires in 15 minutes and can only be used once.',
        ].join('\n'),
      });
    } else if (process.env.NODE_ENV === 'production') {
      if (json) {
        return NextResponse.json(
          { error: 'Transactional email delivery is not configured.' },
          { status: 503 },
        );
      }
      const unavailableUrl = new URL('/login', origin);
      unavailableUrl.searchParams.set('error', 'email_unavailable');
      unavailableUrl.searchParams.set('email', issued.email);
      return NextResponse.redirect(unavailableUrl, 303);
    }

    if (json) {
      return NextResponse.json({
        sent: true,
        email: issued.email,
        ...(process.env.NODE_ENV !== 'production' && !transport
          ? { devVerifyUrl: verifyUrl }
          : {}),
      });
    }

    const sentUrl = new URL('/login', origin);
    sentUrl.searchParams.set('sent', '1');
    sentUrl.searchParams.set('email', issued.email);
    return NextResponse.redirect(sentUrl, 303);
  } catch (error) {
    return errorResponse(error);
  }
}
