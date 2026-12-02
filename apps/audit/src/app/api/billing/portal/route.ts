import { NextResponse } from 'next/server';
import { errorResponse, isJsonRequest } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { createBillingPortalSession } from '@/lib/billing';
import { getCurrentSession } from '@/lib/session';

export async function POST(request: Request) {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'owner');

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

    if (isJsonRequest(request)) {
      return NextResponse.json({ url: portal.url });
    }
    return NextResponse.redirect(portal.url, 303);
  } catch (error) {
    return errorResponse(error);
  }
}
