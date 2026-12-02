import { NextResponse } from 'next/server';
import {
  buildClearSessionCookie,
  deleteSessionByToken,
  readSessionTokenFromCookieHeader,
} from '@/lib/auth';
import { withDb } from '@/lib/db';

export async function POST(request: Request) {
  const token = readSessionTokenFromCookieHeader(request.headers.get('cookie'));
  if (token) {
    await withDb((query) => deleteSessionByToken(query, token));
  }

  const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
  const response = NextResponse.redirect(new URL('/login', origin), 303);
  response.headers.append('Set-Cookie', buildClearSessionCookie());
  return response;
}
