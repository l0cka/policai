import { NextResponse } from 'next/server';
import { errorResponse, isJsonRequest, readFormBody, readJsonBody } from '@/lib/api';
import { createMagicLink, sanitizeRedirectPath } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import { createPostmarkTransportFromEnv } from '@/lib/email';

export async function POST(request: Request) {
  try {
    const json = isJsonRequest(request);
    let email = '';
    let orgName = '';
    let redirectTo = '/workspaces';

    if (json) {
      const body = await readJsonBody(request);
      email = String(body.email ?? '');
      orgName = String(body.orgName ?? '');
      redirectTo = sanitizeRedirectPath(String(body.redirectTo ?? '/workspaces'));
    } else {
      const form = await readFormBody(request);
      email = String(form.get('email') ?? '');
      orgName = String(form.get('orgName') ?? '');
      redirectTo = sanitizeRedirectPath(String(form.get('redirectTo') ?? '/workspaces'));
    }

    const issued = await withDbTransaction((query) =>
      createMagicLink(query, { email, orgName, redirectTo }),
    );

    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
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
      return NextResponse.json(
        { error: 'Transactional email delivery is not configured.' },
        { status: 503 },
      );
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
