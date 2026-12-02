import { NextResponse } from 'next/server';
import { createMagicLink, sanitizeRedirectPath } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';
import { createPostmarkTransport } from '@/lib/email';

export async function POST(request: Request) {
  const contentType = request.headers.get('content-type') ?? '';
  let email = '';
  let orgName = '';
  let redirectTo = '/workspaces';

  if (contentType.includes('application/json')) {
    const body = (await request.json()) as Record<string, unknown>;
    email = String(body.email ?? '');
    orgName = String(body.orgName ?? '');
    redirectTo = sanitizeRedirectPath(String(body.redirectTo ?? '/workspaces'));
  } else {
    const form = await request.formData();
    email = String(form.get('email') ?? '');
    orgName = String(form.get('orgName') ?? '');
    redirectTo = sanitizeRedirectPath(String(form.get('redirectTo') ?? '/workspaces'));
  }

  try {
    const issued = await withDbTransaction((query) =>
      createMagicLink(query, { email, orgName, redirectTo }),
    );

    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    const verifyUrl = `${origin}/api/auth/verify?token=${encodeURIComponent(issued.token)}`;
    const postmarkToken = process.env.POSTMARK_SERVER_TOKEN?.trim();
    const fromEmail =
      process.env.AUDIT_FROM_EMAIL?.trim() ?? 'Policai Audit <audit@policai.org>';

    if (postmarkToken) {
      const transport = createPostmarkTransport({
        serverToken: postmarkToken,
        from: fromEmail,
      });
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

    if (contentType.includes('application/json')) {
      return NextResponse.json({
        sent: true,
        email: issued.email,
        ...(process.env.NODE_ENV !== 'production' && !postmarkToken
          ? { devVerifyUrl: verifyUrl }
          : {}),
      });
    }

    const sentUrl = new URL('/login', origin);
    sentUrl.searchParams.set('sent', '1');
    sentUrl.searchParams.set('email', issued.email);
    return NextResponse.redirect(sentUrl, 303);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to send sign-in link.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
