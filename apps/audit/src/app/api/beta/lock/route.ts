import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse, isJsonRequest } from '@/lib/api';
import { buildClearBetaCookieHeader } from '@/lib/beta-gate';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const cookieHeader = buildClearBetaCookieHeader();
    if (isJsonRequest(request)) {
      const response = NextResponse.json({ locked: true });
      response.headers.append('Set-Cookie', cookieHeader);
      return response;
    }
    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    const response = NextResponse.redirect(new URL('/', origin), 303);
    response.headers.append('Set-Cookie', cookieHeader);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
