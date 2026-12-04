import { NextResponse } from 'next/server';
import {
  assertSameOrigin,
  errorResponse,
  isJsonRequest,
  readFormBody,
  readJsonBody,
} from '@/lib/api';
import { buildSessionCookie, consumeMagicLink, peekMagicLink } from '@/lib/auth';
import { withDb, withDbTransaction } from '@/lib/db';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderConfirmationHtml(email: string, token: string): string {
  const safeEmail = escapeHtml(email);
  const safeToken = escapeHtml(token);
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Confirm sign-in — Policai Audit</title>',
    '<style>',
    'body{font-family:system-ui,-apple-system,sans-serif;background:#f7f7f5;color:#111;margin:0;padding:2rem;display:grid;place-items:center;min-height:100vh;box-sizing:border-box}',
    'main{background:#fff;border:1px solid #d9d9d4;border-radius:10px;max-width:440px;width:100%;padding:2rem;box-sizing:border-box}',
    'h1{font-size:1.25rem;margin:0 0 0.75rem}',
    'p{line-height:1.5;margin:0 0 1rem;color:#333}',
    'strong{color:#111;word-break:break-all}',
    'button{background:#111;color:#fff;border:0;border-radius:6px;padding:0.75rem 1.25rem;font-size:0.95rem;font-weight:600;cursor:pointer;width:100%}',
    'a{color:#444;font-size:0.875rem;display:inline-block;margin-top:1rem}',
    '</style>',
    '</head>',
    '<body>',
    '<main>',
    '<h1>Confirm sign-in to Policai Audit</h1>',
    `<p>You are about to sign in as <strong>${safeEmail}</strong>.</p>`,
    '<p>If you did not request this sign-in link, close this page without continuing.</p>',
    '<form method="post" action="/api/auth/verify">',
    `<input type="hidden" name="token" value="${safeToken}">`,
    '<button type="submit">Continue to Policai Audit</button>',
    '</form>',
    '<a href="/login">Back to sign in</a>',
    '</main>',
    '</body>',
    '</html>',
  ].join('');
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token')?.trim() ?? '';
  const origin = process.env.AUDIT_APP_ORIGIN ?? url.origin;

  if (!token) {
    return NextResponse.redirect(new URL('/login?error=missing_token', origin), 303);
  }

  const pending = await withDb((query) => peekMagicLink(query, { token }));
  if (!pending) {
    return NextResponse.redirect(new URL('/login?error=invalid_or_expired', origin), 303);
  }

  return new NextResponse(renderConfirmationHtml(pending.email, token), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);

    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    const json = isJsonRequest(request);
    let token = '';

    if (json) {
      const body = await readJsonBody(request);
      token = typeof body.token === 'string' ? body.token.trim() : '';
    } else {
      const form = await readFormBody(request);
      token = String(form.get('token') ?? '').trim();
    }

    if (!token) {
      if (json) {
        return NextResponse.json({ error: 'Missing sign-in token.' }, { status: 400 });
      }
      return NextResponse.redirect(new URL('/login?error=missing_token', origin), 303);
    }

    const session = await withDbTransaction((query) => consumeMagicLink(query, { token }));
    if (!session) {
      if (json) {
        return NextResponse.json(
          { error: 'This sign-in link is invalid or has expired.' },
          { status: 401 },
        );
      }
      return NextResponse.redirect(new URL('/login?error=invalid_or_expired', origin), 303);
    }

    const response = json
      ? NextResponse.json({ authenticated: true, redirectTo: session.redirectTo })
      : NextResponse.redirect(new URL(session.redirectTo, origin), 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.append(
      'Set-Cookie',
      buildSessionCookie(session.sessionToken, session.expiresAt),
    );
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
