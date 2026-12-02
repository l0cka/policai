import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError } from '@/lib/auth';
import {
  createSubscriptionCheckoutSession,
  isBillingInterval,
  isPaidSubscriptionPlan,
} from '@/lib/billing';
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
      { error: 'Stripe Checkout is not configured on this environment.' },
      { status: 503 },
    );
  }

  const contentType = request.headers.get('content-type') ?? '';
  let rawPlan: unknown = 'practitioner';
  let rawInterval: unknown = 'month';

  if (contentType.includes('application/json')) {
    const body = (await request.json()) as Record<string, unknown>;
    rawPlan = body.plan;
    rawInterval = body.interval ?? 'month';
  } else {
    const form = await request.formData();
    rawPlan = form.get('plan');
    rawInterval = form.get('interval') ?? 'month';
  }

  if (!isPaidSubscriptionPlan(rawPlan) || !isBillingInterval(rawInterval)) {
    return NextResponse.json(
      { error: 'Invalid subscription plan or billing interval.' },
      { status: 400 },
    );
  }

  const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
  const checkout = await createSubscriptionCheckoutSession({
    secretKey,
    orgId: session.activeOrg.id,
    orgName: session.activeOrg.name,
    customerEmail: session.user.email,
    stripeCustomerId: session.activeOrg.stripeCustomerId,
    plan: rawPlan,
    interval: rawInterval,
    successUrl: `${origin}/workspaces?subscribed=1`,
    cancelUrl: `${origin}/workspaces?canceled=1`,
  });

  if (contentType.includes('application/json')) {
    return NextResponse.json({ sessionId: checkout.id, url: checkout.url });
  }
  return NextResponse.redirect(checkout.url, 303);
}
