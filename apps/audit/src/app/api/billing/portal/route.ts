import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError } from '@/lib/auth';
import { createBillingPortalSession } from '@/lib/billing';
import { getCurrentSession } from '@/lib/session';

export async function POST(request: Request) {
  const session = await getCurrentSession();
  try {
    assertOrgRole(session, 'owner');
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) {
    return NextResponse.json(
      { error: 'Stripe Billing Portal is not configured on this environment.' },
      { status: 503 },
    );
  }
  if (!session.activeOrg.stripeCustomerId) {
    return NextResponse.json(
      { error: 'No active Stripe billing profile exists for this workspace yet.' },
      { status: 400 },
    );
  }

  const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
  const portal = await createBillingPortalSession({
    secretKey,
    stripeCustomerId: session.activeOrg.stripeCustomerId,
    returnUrl: `${origin}/workspaces`,
  });

  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return NextResponse.json({ url: portal.url });
  }
  return NextResponse.redirect(portal.url, 303);
}
