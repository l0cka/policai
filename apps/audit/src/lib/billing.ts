import type { DbQuery } from './db';
import {
  PACK_PRODUCTS,
  SUBSCRIPTION_PLANS,
  type PackKind,
  type SubscriptionPlan,
} from './pricing';
import { CHECKOUT_TERMS_MESSAGE } from './legal';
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
  form.set('consent_collection[terms_of_service]', 'required');
  form.set('custom_text[terms_of_service_acceptance][message]', CHECKOUT_TERMS_MESSAGE);
  form.set('tax_id_collection[enabled]', 'true');
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', 'aud');
  form.set('line_items[0][price_data][unit_amount]', String(unitAmount));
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

export async function cancelSubscriptionNow(input: {
  secretKey: string;
  stripeSubscriptionId: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(
    `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(input.stripeSubscriptionId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${input.secretKey}`, Accept: 'application/json' },
    },
  );
  if (response.ok || response.status === 404) return;
  const detail = await response.text().catch(() => '');
  throw new Error(`Stripe subscription cancel error (${response.status}): ${detail}`);
}

export const PACK_CREDIT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export interface PackCreditPromoCode {
  code: string;
  expiresAt: string;
}

export async function createPackCreditPromoCode(input: {
  secretKey: string;
  packKind: PackKind;
  checkoutSessionId: string;
  nowMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<PackCreditPromoCode> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const amountCentsAud = PACK_PRODUCTS[input.packKind].amountCentsAud;
  const nowMs = input.nowMs ?? Date.now();
  const expiresAtUnix = Math.floor((nowMs + PACK_CREDIT_WINDOW_MS) / 1000);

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
  return { code: promo.code, expiresAt: new Date(expiresAtUnix * 1000).toISOString() };
}

export function formatPackCreditExpiry(expiresAt: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(expiresAt));
}

async function stripeJson<T>(input: {
  secretKey: string;
  method: 'GET' | 'POST';
  path: string;
  form?: URLSearchParams;
  idempotencyKey?: string;
  fetchImpl: typeof fetch;
}): Promise<T> {
  const response = await input.fetchImpl(`https://api.stripe.com/v1/${input.path}`, {
    method: input.method,
    headers: {
      Authorization: `Bearer ${input.secretKey}`,
      Accept: 'application/json',
      ...(input.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(input.idempotencyKey ? { 'Idempotency-Key': input.idempotencyKey } : {}),
    },
    ...(input.form ? { body: input.form.toString() } : {}),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Stripe ${input.method} ${input.path} error (${response.status}): ${detail}`);
  }
  return (await response.json()) as T;
}

interface ExpandedCheckoutSession {
  discounts?: Array<{ promotion_code?: unknown } | null> | null;
  total_details?: {
    amount_discount?: number | null;
    breakdown?: {
      discounts?: Array<{ discount?: { promotion_code?: unknown } | null } | null> | null;
    } | null;
  } | null;
}

function promotionCodeId(value: unknown): string | null {
  if (typeof value === 'string' && value) return value;
  const id = (value as { id?: unknown } | null)?.id;
  return typeof id === 'string' && id ? id : null;
}

function sessionPromotionCodeIds(session: ExpandedCheckoutSession): string[] {
  const attached = (session.discounts ?? []).map((entry) => entry?.promotion_code);
  const applied = (session.total_details?.breakdown?.discounts ?? []).map(
    (entry) => entry?.discount?.promotion_code,
  );
  const ids = [...attached, ...applied].map(promotionCodeId);
  return Array.from(new Set(ids.filter((id): id is string => id !== null)));
}

export async function rollOverUnusedPackCredit(input: {
  secretKey: string;
  session: Record<string, unknown>;
  lookupPackKind: (packCheckoutSessionId: string) => Promise<PackKind | null>;
  fetchImpl?: typeof fetch;
}): Promise<{ creditedCentsAud: number }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const { secretKey } = input;
  const customerId = typeof input.session.customer === 'string' ? input.session.customer : null;
  const subscriptionSessionId = typeof input.session.id === 'string' ? input.session.id : null;
  if (!customerId || !subscriptionSessionId) return { creditedCentsAud: 0 };

  const session = await stripeJson<ExpandedCheckoutSession>({
    secretKey,
    method: 'GET',
    path: `checkout/sessions/${encodeURIComponent(subscriptionSessionId)}?expand[]=total_details.breakdown`,
    fetchImpl,
  });
  const promotionCodeIds = sessionPromotionCodeIds(session);
  if (promotionCodeIds.length === 0) return { creditedCentsAud: 0 };

  let packCheckoutSessionId: string | null = null;
  for (const promotionCodeId of promotionCodeIds) {
    const promo = await stripeJson<{ metadata?: Record<string, string> | null }>({
      secretKey,
      method: 'GET',
      path: `promotion_codes/${encodeURIComponent(promotionCodeId)}`,
      fetchImpl,
    });
    const linked = promo.metadata?.checkout_session_id;
    if (linked) {
      packCheckoutSessionId = linked;
      break;
    }
  }
  if (!packCheckoutSessionId) return { creditedCentsAud: 0 };

  const packKind = await input.lookupPackKind(packCheckoutSessionId);
  if (!packKind) {
    throw new Error(
      `Pack credit rollover: no paid pack for checkout session ${packCheckoutSessionId}`,
    );
  }

  const appliedCents = session.total_details?.amount_discount ?? 0;
  const remainderCents = PACK_PRODUCTS[packKind].amountCentsAud - appliedCents;
  if (remainderCents <= 0) return { creditedCentsAud: 0 };

  const existing = await stripeJson<{
    data?: Array<{ metadata?: Record<string, string> | null }>;
  }>({
    secretKey,
    method: 'GET',
    path: `customers/${encodeURIComponent(customerId)}/balance_transactions?limit=100`,
    fetchImpl,
  });
  const alreadyCredited = (existing.data ?? []).some(
    (transaction) => transaction.metadata?.pack_checkout_session_id === packCheckoutSessionId,
  );
  if (alreadyCredited) return { creditedCentsAud: 0 };

  const form = new URLSearchParams();
  form.set('amount', String(-remainderCents));
  form.set('currency', 'aud');
  form.set('description', 'Unused Policai Audit Pack credit carried to later invoices');
  form.set('metadata[pack_checkout_session_id]', packCheckoutSessionId);
  form.set('metadata[subscription_checkout_session_id]', subscriptionSessionId);
  await stripeJson({
    secretKey,
    method: 'POST',
    path: `customers/${encodeURIComponent(customerId)}/balance_transactions`,
    form,
    idempotencyKey: `pack-credit-rollover:${packCheckoutSessionId}`,
    fetchImpl,
  });
  return { creditedCentsAud: remainderCents };
}

export async function voidPackCreditForRefundedCharge(input: {
  secretKey: string;
  charge: Record<string, unknown>;
  lookupCreditPromoCode: (packCheckoutSessionId: string) => Promise<string | null>;
  fetchImpl?: typeof fetch;
}): Promise<{ voided: boolean }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const { secretKey, charge } = input;
  const paymentIntentId =
    typeof charge.payment_intent === 'string' ? charge.payment_intent : null;
  if (charge.refunded !== true || !paymentIntentId) return { voided: false };

  const sessions = await stripeJson<{ data?: Array<{ id?: string; mode?: string }> }>({
    secretKey,
    method: 'GET',
    path: `checkout/sessions?payment_intent=${encodeURIComponent(paymentIntentId)}&limit=1`,
    fetchImpl,
  });
  const packSession = sessions.data?.[0];
  if (!packSession?.id || packSession.mode !== 'payment') return { voided: false };

  const code = await input.lookupCreditPromoCode(packSession.id);
  if (!code) return { voided: false };

  const promos = await stripeJson<{ data?: Array<{ id?: string }> }>({
    secretKey,
    method: 'GET',
    path: `promotion_codes?code=${encodeURIComponent(code)}&limit=1`,
    fetchImpl,
  });
  const promotionCodeId = promos.data?.[0]?.id;
  if (!promotionCodeId) {
    throw new Error(`Pack credit void: promotion code for session ${packSession.id} not found`);
  }

  const form = new URLSearchParams();
  form.set('active', 'false');
  await stripeJson({
    secretKey,
    method: 'POST',
    path: `promotion_codes/${encodeURIComponent(promotionCodeId)}`,
    form,
    fetchImpl,
  });
  return { voided: true };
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
