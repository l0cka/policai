import { NextResponse, type NextRequest } from 'next/server';
import {
  BETA_COOKIE_NAME,
  classifyBetaRoute,
  isBetaModeEnabled,
  verifyBetaCookieToken,
} from '@/lib/beta-gate';

export async function proxy(request: NextRequest) {
  if (!isBetaModeEnabled()) {
    return NextResponse.next();
  }

  const { pathname, search } = request.nextUrl;
  const policy = classifyBetaRoute(pathname);
  if (policy === 'public') {
    return NextResponse.next();
  }

  const cookieToken = request.cookies.get(BETA_COOKIE_NAME)?.value ?? null;
  if (await verifyBetaCookieToken(cookieToken)) {
    return NextResponse.next();
  }

  if (policy === 'gate_api') {
    return NextResponse.json(
      {
        error:
          'Policai Audit is currently in private beta. Unlock beta access on audit.policai.org or contact audit@policai.org.',
        code: 'BETA_ACCESS_REQUIRED',
      },
      { status: 403 },
    );
  }

  const target = new URL('/', request.url);
  target.searchParams.set('beta', 'required');
  target.searchParams.set('next', `${pathname}${search}`);
  target.hash = 'beta-access';
  return NextResponse.redirect(target, 303);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|images/|icon\\.svg|favicon\\.ico|robots\\.txt|sitemap\\.xml).*)',
  ],
};
