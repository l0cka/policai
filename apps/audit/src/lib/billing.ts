import type { DbQuery } from './db';
import {
  PACK_PRODUCTS,
  SUBSCRIPTION_PLANS,
  type PackKind,
  type SubscriptionPlan,
} from './pricing';
import type { CheckoutSessionResult } from './stripe';

export type PaidSubscriptionPlan = 'practitioner' | 'team';
export type BillingInterval = 'month' | 'year';

export const ENTITLED_STATUSES: ReadonlySet<string> = new Set(['active', 'trialing']);

export function hasPaidEntitlement(org: {
  plan: SubscriptionPlan;
  planStatus?: string | null;
}): boolean {
  return org.plan !== 'free' && ENTITLED_STATUSES.has((org.planStatus ?? '').toLowerCase());
}

export function effectiveSubscriptionPlan(org: {
  plan: SubscriptionPlan;
  planStatus?: string | null;
}): SubscriptionPlan {
  return hasPaidEntitlement(org) ? org.plan : 'free';
}

export function effectiveSeatLimit(org: {
  plan: SubscriptionPlan;
  planStatus?: string | null;
  seatLimit: number;
}): number {
  return hasPaidEntitlement(org) ? org.seatLimit : SUBSCRIPTION_PLANS.free.seatLimit;
}

export function isPaidSubscriptionPlan(value: unknown): value is PaidSubscriptionPlan {
  return value === 'practitioner' || value === 'team';
}

export function isBillingInterval(value: unknown): value is BillingInterval {
  return value === 'month' || value === 'year';
}

export function isSubscriptionPlan(value: unknown): value is SubscriptionPlan {
  return value === 'free' || value === 'practitioner' || value === 'team' || value === 'enterprise';
}

export async function createSubscriptionCheckoutSession(input: {
  secretKey: string;
  orgId: string;
  orgName: string;
  customerEmail: string;
  stripeCustomerId?: string | null;
  plan: PaidSubscriptionPlan;
  interval: BillingInterval;
  successUrl: string;
  cancelUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<CheckoutSessionResult> {
  const planDef = SUBSCRIPTION_PLANS[input.plan];
  const unitAmount =
    input.interval === 'year' ? planDef.annualCentsAud : planDef.monthlyCentsAud;
  if (!unitAmount) {
    throw new Error(`No AUD price configured for ${input.plan} (${input.interval})`);
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const form = new URLSearchParams();
  form.set('mode', 'subscription');
  if (input.stripeCustomerId) {
    form.set('customer', input.stripeCustomerId);
  } else {
    form.set('customer_email', input.customerEmail);
  }
  form.set('success_url', input.successUrl);
  form.set('cancel_url', input.cancelUrl);
  form.set('allow_promotion_codes', 'true');
  form.set('automatic_tax[enabled]', 'true');
  form.set('tax_id_collection[enabled]', 'true');
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', 'aud');
  form.set('line_items[0][price_data][unit_amount]', String(unitAmount));
  form.set('line_items[0][price_data][tax_behavior]', 'inclusive');
  form.set('line_items[0][price_data][recurring][interval]', input.interval);
  form.set(
    'line_items[0][price_data][product_data][name]',
    `Policai Audit — ${planDef.name}`,
  );
  form.set(
    'line_items[0][price_data][product_data][description]',
    `${planDef.seatLimit} seat(s), persistent obligation registers, auditor attestation trail, and SHA-256 drift alerts.`,
  );
  form.set('metadata[org_id]', input.orgId);
  form.set('metadata[plan]', input.plan);
  form.set('metadata[billing_interval]', input.interval);
  form.set('subscription_data[metadata][org_id]', input.orgId);
  form.set('subscription_data[metadata][plan]', input.plan);
  form.set('subscription_data[metadata][billing_interval]', input.interval);

  const response = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.error(`Stripe subscription checkout error (${response.status}): ${detail}`);
    throw new Error('Unable to start Stripe subscription checkout right now.');
  }

  const payload = (await response.json()) as { id?: string; url?: string };
  if (!payload.id || !payload.url) {
    throw new Error('Stripe subscription checkout response missing session id or url');
  }
  return { id: payload.id, url: payload.url };
}

export async function createBillingPortalSession(input: {
  secretKey: string;
  stripeCustomerId: string;
  returnUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<{ url: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const form = new URLSearchParams();
  form.set('customer', input.stripeCustomerId);
  form.set('return_url', input.returnUrl);

  const response = await fetchImpl('https://api.stripe.com/v1/billing_portal/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.error(`Stripe billing portal error (${response.status}): ${detail}`);
    throw new Error('Unable to open the Stripe billing portal right now.');
  }

  const payload = (await response.json()) as { url?: string };
  if (!payload.url) {
    throw new Error('Stripe billing portal response missing url');
  }
  return { url: payload.url };
}

export async function createPackCreditPromoCode(input: {
  secretKey: string;
  packKind: PackKind;
  checkoutSessionId: string;
  nowMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const amountCentsAud = PACK_PRODUCTS[input.packKind].amountCentsAud;
  const nowMs = input.nowMs ?? Date.now();
  const expiresAtUnix = Math.floor((nowMs + 30 * 24 * 60 * 60 * 1000) / 1000);

  const couponForm = new URLSearchParams();
  couponForm.set('amount_off', String(amountCentsAud));
  couponForm.set('currency', 'aud');
  couponForm.set('duration', 'once');
  couponForm.set('max_redemptions', '1');
  couponForm.set('redeem_by', String(expiresAtUnix));
  couponForm.set('name', `Policai Audit Pack Credit (${input.packKind})`);
  couponForm.set('metadata[checkout_session_id]', input.checkoutSessionId);

  const couponRes = await fetchImpl('https://api.stripe.com/v1/coupons', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: couponForm.toString(),
  });
  if (!couponRes.ok) {
    const detail = await couponRes.text().catch(() => '');
    console.error(`Stripe coupon error (${couponRes.status}): ${detail}`);
    throw new Error('Unable to create Stripe pack credit coupon right now.');
  }
  const coupon = (await couponRes.json()) as { id?: string };
  if (!coupon.id) throw new Error('Stripe coupon missing id');

  const promoForm = new URLSearchParams();
  promoForm.set('coupon', coupon.id);
  promoForm.set('max_redemptions', '1');
  promoForm.set('expires_at', String(expiresAtUnix));
  promoForm.set('metadata[checkout_session_id]', input.checkoutSessionId);

  const promoRes = await fetchImpl('https://api.stripe.com/v1/promotion_codes', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: promoForm.toString(),
  });
  if (!promoRes.ok) {
    const detail = await promoRes.text().catch(() => '');
    console.error(`Stripe promotion code error (${promoRes.status}): ${detail}`);
    throw new Error('Unable to create Stripe pack credit promotion code right now.');
  }
  const promo = (await promoRes.json()) as { code?: string };
  if (!promo.code) throw new Error('Stripe promotion code missing code');
  return promo.code;
}

export async function applySubscriptionWebhookEvent(
  query: DbQuery,
  event: { type: string; data: { object: Record<string, unknown> } },
): Promise<{ applied: boolean; orgId: string | null }> {
  const obj = event.data.object;
  const metadata = (obj.metadata ?? {}) as Record<string, unknown>;

  if (event.type === 'checkout.session.completed' && obj.mode === 'subscription') {
    if (obj.payment_status !== 'paid' && obj.payment_status !== 'no_payment_required') {
      return { applied: false, orgId: null };
    }
    const orgId = typeof metadata.org_id === 'string' ? metadata.org_id : null;
    if (!orgId) return { applied: false, orgId: null };
    const plan: SubscriptionPlan = isSubscriptionPlan(metadata.plan)
      ? metadata.plan
      : 'practitioner';
    const interval = isBillingInterval(metadata.billing_interval)
      ? metadata.billing_interval
      : 'month';
    const customerId = typeof obj.customer === 'string' ? obj.customer : null;
    const subscriptionId = typeof obj.subscription === 'string' ? obj.subscription : null;

    await query(
      `UPDATE organisations
       SET plan = $2,
           plan_status = 'active',
           seat_limit = $3,
           billing_interval = $4,
           stripe_customer_id = COALESCE($5, stripe_customer_id),
           stripe_subscription_id = COALESCE($6, stripe_subscription_id)
       WHERE id = $1`,
      [orgId, plan, SUBSCRIPTION_PLANS[plan].seatLimit, interval, customerId, subscriptionId],
    );
    return { applied: true, orgId };
  }

  if (
    event.type === 'customer.subscription.created' ||
    event.type === 'customer.subscription.updated' ||
    event.type === 'customer.subscription.deleted'
  ) {
    const subscriptionId = typeof obj.id === 'string' ? obj.id : null;
    const customerId = typeof obj.customer === 'string' ? obj.customer : null;
    const rawStatus = typeof obj.status === 'string' ? obj.status : 'canceled';
    const isDeleted =
      event.type === 'customer.subscription.deleted' || rawStatus === 'canceled';
    const isEntitled = !isDeleted && ENTITLED_STATUSES.has(rawStatus);
    const planFromMeta: SubscriptionPlan = isSubscriptionPlan(metadata.plan)
      ? metadata.plan
      : 'practitioner';
    const nextPlan: SubscriptionPlan = isEntitled ? planFromMeta : 'free';
    const nextStatus = isDeleted ? 'canceled' : rawStatus;
    const nextSeatLimit = SUBSCRIPTION_PLANS[nextPlan].seatLimit;
    const nextInterval = isEntitled
      ? isBillingInterval(metadata.billing_interval)
        ? metadata.billing_interval
        : null
      : null;

    const orgIdFromMeta = typeof metadata.org_id === 'string' ? metadata.org_id : null;
    const updated = await query<{ id: string }>(
      `UPDATE organisations
       SET plan = $1,
           plan_status = $2,
           seat_limit = $3,
           billing_interval = COALESCE($4, billing_interval),
           stripe_customer_id = COALESCE($5, stripe_customer_id),
           stripe_subscription_id = CASE WHEN $2 = 'canceled' THEN NULL ELSE COALESCE($6, stripe_subscription_id) END
       WHERE ($7::uuid IS NOT NULL AND id = $7::uuid)
          OR ($6::text IS NOT NULL AND stripe_subscription_id = $6::text)
          OR ($5::text IS NOT NULL AND stripe_customer_id = $5::text)
       RETURNING id`,
      [
        nextPlan,
        nextStatus,
        nextSeatLimit,
        nextInterval,
        customerId,
        subscriptionId,
        orgIdFromMeta,
      ],
    );
    return {
      applied: (updated.rowCount ?? 0) > 0,
      orgId: updated.rows[0]?.id ?? null,
    };
  }

  return { applied: false, orgId: null };
}
