import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PackScopeParams } from './catalog';
import { ValidationError } from './errors';
import { CHECKOUT_TERMS_MESSAGE } from './legal';
import { PACK_PRODUCTS } from './pricing';

export const STRIPE_CHECKOUT_SESSION_ID_RE = /^cs_(live|test)_[A-Za-z0-9]+$/;

export function isValidCheckoutSessionId(sessionId: string): boolean {
  return STRIPE_CHECKOUT_SESSION_ID_RE.test(sessionId);
}

export interface CreatePackCheckoutInput {
  secretKey: string;
  scope: PackScopeParams;
  customerEmail: string;
  successUrl: string;
  cancelUrl: string;
  fetchImpl?: typeof fetch;
}

export interface CheckoutSessionResult {
  id: string;
  url: string;
}

export interface RetrievedCheckoutSession {
  id: string;
  mode: string;
  paymentStatus: string;
  customerEmail: string;
  metadata: Record<string, string>;
}

export async function retrieveCheckoutSession(
  sessionId: string,
  secretKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RetrievedCheckoutSession> {
  if (!isValidCheckoutSessionId(sessionId)) {
    throw new ValidationError('Invalid checkout session identifier.');
  }
  const response = await fetchImpl(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        Accept: 'application/json',
      },
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.error(`Stripe session retrieval error (${response.status}): ${detail}`);
    throw new Error('Unable to verify your checkout session with Stripe right now.');
  }
  const payload = (await response.json()) as {
    id?: string;
    mode?: string;
    payment_status?: string;
    customer_email?: string | null;
    customer_details?: { email?: string | null } | null;
    metadata?: Record<string, string> | null;
  };
  return {
    id: String(payload.id ?? sessionId),
    mode: String(payload.mode ?? ''),
    paymentStatus: String(payload.payment_status ?? ''),
    customerEmail: String(
      payload.customer_details?.email ?? payload.customer_email ?? '',
    ).trim(),
    metadata: payload.metadata ?? {},
  };
}

export function generateDownloadToken(): string {
  return randomBytes(32).toString('base64url');
}

export function derivePackDownloadToken(sessionId: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(`policai-audit-pack-v1:${sessionId}`)
    .digest('base64url');
}

export function resolvePackTokenSecret(): string {
  const secret =
    process.env.AUDIT_DOWNLOAD_TOKEN_SECRET?.trim() ||
    process.env.STRIPE_SECRET_KEY?.trim() ||
    process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new Error('AUDIT_DOWNLOAD_TOKEN_SECRET or STRIPE_SECRET_KEY is required.');
  }
  return secret;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createPackCheckoutSession(
  input: CreatePackCheckoutInput,
): Promise<CheckoutSessionResult> {
  const product = PACK_PRODUCTS[input.scope.packKind];
  const fetchImpl = input.fetchImpl ?? fetch;

  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('customer_email', input.customerEmail);
  form.set('success_url', input.successUrl);
  form.set('cancel_url', input.cancelUrl);
  form.set('tax_id_collection[enabled]', 'true');
  form.set('invoice_creation[enabled]', 'true');
  form.set('consent_collection[terms_of_service]', 'required');
  form.set('custom_text[terms_of_service_acceptance][message]', CHECKOUT_TERMS_MESSAGE);
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', 'aud');
  form.set('line_items[0][price_data][unit_amount]', String(product.amountCentsAud));
  form.set('line_items[0][price_data][product_data][name]', product.name);
  form.set('line_items[0][price_data][product_data][description]', product.description);
  form.set('metadata[pack_kind]', input.scope.packKind);
  form.set('metadata[audiences]', input.scope.audiences.join(','));
  form.set('metadata[jurisdictions]', input.scope.jurisdictions.join(','));
  form.set('metadata[policy_ids]', input.scope.policyIds.join(','));
  if (input.scope.themes && input.scope.themes.length > 0) {
    form.set('metadata[themes]', input.scope.themes.join(','));
  }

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
    console.error(`Stripe Checkout error (${response.status}): ${detail}`);
    throw new Error('Unable to start Stripe Checkout right now.');
  }

  const payload = (await response.json()) as { id?: string; url?: string };
  if (!payload.id || !payload.url) {
    throw new Error('Stripe Checkout response missing session id or url');
  }

  return { id: payload.id, url: payload.url };
}

export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): boolean {
  if (!signatureHeader) return false;
  const parts = signatureHeader.split(',').map((segment) => segment.trim());
  const timestampPart = parts.find((segment) => segment.startsWith('t='));
  const signatures = parts
    .filter((segment) => segment.startsWith('v1='))
    .map((segment) => segment.slice(3));

  if (!timestampPart || signatures.length === 0) return false;
  const timestamp = Number(timestampPart.slice(2));
  if (!Number.isFinite(timestamp)) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;

  const expected = createHmac('sha256', webhookSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');

  return signatures.some((sig) => {
    if (sig.length !== expected.length) return false;
    try {
      return timingSafeEqual(expectedBuf, Buffer.from(sig, 'hex'));
    } catch {
      return false;
    }
  });
}
