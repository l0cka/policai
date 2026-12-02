import { NextResponse } from 'next/server';
import { buildSessionCookie, consumeMagicLink } from '@/lib/auth';
import { withDbTransaction } from '@/lib/db';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token')?.trim() ?? '';
  const origin = process.env.AUDIT_APP_ORIGIN ?? url.origin;

  if (!token) {
    return NextResponse.redirect(new URL('/login?error=missing_token', origin), 303);
  }

  const session = await withDbTransaction((query) => consumeMagicLink(query, { token }));
  if (!session) {
    return NextResponse.redirect(new URL('/login?error=invalid_or_expired', origin), 303);
  }

  const response = NextResponse.redirect(new URL(session.redirectTo, origin), 303);
  response.headers.append(
    'Set-Cookie',
    buildSessionCookie(session.sessionToken, session.expiresAt),
  );
  return response;
}
