import { NextResponse } from 'next/server';
import {
  assertSameOrigin,
  errorResponse,
  isJsonRequest,
  readFormBody,
  readJsonBody,
} from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import {
  createSubscriptionCheckoutSession,
  isBillingInterval,
  isPaidSubscriptionPlan,
} from '@/lib/billing';
import { assertTermsAccepted } from '@/lib/legal';
import { allowCheckoutRequest } from '@/lib/rate-limit';
import { getCurrentSession } from '@/lib/session';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'owner');

    if (!(await allowCheckoutRequest(request, 'billing-checkout', [`org:${session.activeOrg.id}`]))) {
      return NextResponse.json(
        { error: 'Too many checkout requests. Wait a moment, then try again.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) {
      return NextResponse.json(
        { error: 'Stripe Checkout is not configured on this environment.' },
        { status: 503 },
      );
    }

    const json = isJsonRequest(request);
    let rawPlan: unknown = 'practitioner';
    let rawInterval: unknown = 'month';
    let acceptTerms: unknown;

    if (json) {
      const body = await readJsonBody(request);
      rawPlan = body.plan;
      rawInterval = body.interval ?? 'month';
      acceptTerms = body.acceptTerms;
    } else {
      const form = await readFormBody(request);
      rawPlan = form.get('plan');
      rawInterval = form.get('interval') ?? 'month';
      acceptTerms = form.get('acceptTerms');
    }
    assertTermsAccepted(acceptTerms);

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

    if (json) {
      return NextResponse.json({ sessionId: checkout.id, url: checkout.url });
    }
    return NextResponse.redirect(checkout.url, 303);
  } catch (error) {
    return errorResponse(error);
  }
}
