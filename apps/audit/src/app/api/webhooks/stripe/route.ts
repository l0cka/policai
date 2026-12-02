import { NextResponse } from 'next/server';
import {
  applySubscriptionWebhookEvent,
  createPackCreditPromoCode,
} from '@/lib/billing';
import { fetchAuditCatalog } from '@/lib/catalog';
import { withDb, withDbTransaction } from '@/lib/db';
import { createPostmarkTransportFromEnv } from '@/lib/email';
import { fulfillPaidCheckoutSession, parseSessionScope } from '@/lib/pack-fulfillment';
import { resolvePackTokenSecret, verifyStripeWebhookSignature } from '@/lib/stripe';

interface StripeEvent {
  id: string;
  type: string;
  data: {
    object: Record<string, unknown>;
  };
}

function isPaidPackCheckoutEvent(event: StripeEvent): boolean {
  if (event.data.object.mode !== 'payment') return false;
  if (event.type === 'checkout.session.async_payment_succeeded') return true;
  return (
    event.type === 'checkout.session.completed' &&
    event.data.object.payment_status === 'paid'
  );
}

export async function POST(request: Request) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    return NextResponse.json({ error: 'Webhook secret not configured.' }, { status: 503 });
  }

  const rawBody = await request.text();
  const signature = request.headers.get('stripe-signature');
  if (!verifyStripeWebhookSignature(rawBody, signature, webhookSecret)) {
    return NextResponse.json({ error: 'Invalid Stripe webhook signature.' }, { status: 400 });
  }

  const event = JSON.parse(rawBody) as StripeEvent;
  const isPaidPackEvent = isPaidPackCheckoutEvent(event);
  const checkoutSessionId = isPaidPackEvent ? String(event.data.object.id ?? '') : '';

  const prior = await withDb(async (query) => {
    const processed = await query<{ event_id: string }>(
      `SELECT event_id FROM stripe_webhook_events WHERE event_id = $1`,
      [event.id],
    );
    const pack = checkoutSessionId
      ? await query<{ credit_promo_code: string | null }>(
          `SELECT credit_promo_code FROM paid_audit_packs WHERE stripe_checkout_session_id = $1`,
          [checkoutSessionId],
        )
      : null;
    return {
      eventProcessed: processed.rows.length > 0,
      creditAlreadyIssued: Boolean(pack?.rows[0]?.credit_promo_code),
    };
  });
  if (prior.eventProcessed) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const tokenSecret = isPaidPackEvent ? resolvePackTokenSecret() : null;
  const catalog = isPaidPackEvent ? await fetchAuditCatalog() : null;

  let mintedPromoCode: string | null = null;
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (isPaidPackEvent && stripeSecretKey && checkoutSessionId && !prior.creditAlreadyIssued) {
    const scope = parseSessionScope(
      (event.data.object.metadata ?? {}) as Record<string, unknown>,
    );
    mintedPromoCode = await createPackCreditPromoCode({
      secretKey: stripeSecretKey,
      packKind: scope.packKind,
      checkoutSessionId,
    }).catch(() => null);
  }

  const outcome = await withDbTransaction(async (query) => {
    const inserted = await query<{ event_id: string }>(
      `INSERT INTO stripe_webhook_events (event_id, event_type)
       VALUES ($1, $2)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [event.id, event.type],
    );

    if ((inserted.rowCount ?? 0) === 0) {
      return { duplicate: true as const };
    }

    if (isPaidPackEvent && catalog && tokenSecret) {
      const session = event.data.object;
      const sessionId = checkoutSessionId;
      const metadata = (session.metadata ?? {}) as Record<string, unknown>;
      const customerDetails = (session.customer_details ?? {}) as Record<string, unknown>;
      const purchaserEmail = String(
        customerDetails.email ?? session.customer_email ?? '',
      ).trim();

      const fulfilled = await fulfillPaidCheckoutSession({
        query,
        session: { sessionId, purchaserEmail, metadata },
        catalog,
        tokenSecret,
      });

      const claimed = mintedPromoCode
        ? await query<{ credit_promo_code: string }>(
            `UPDATE paid_audit_packs
             SET credit_promo_code = $2
             WHERE stripe_checkout_session_id = $1 AND credit_promo_code IS NULL
             RETURNING credit_promo_code`,
            [sessionId, mintedPromoCode],
          )
        : null;
      const creditPromoCode = claimed?.rows[0]?.credit_promo_code ?? null;
      const receiptDue = creditPromoCode !== null || (!mintedPromoCode && !prior.creditAlreadyIssued);

      const transport = createPostmarkTransportFromEnv();
      const origin = process.env.AUDIT_APP_ORIGIN ?? 'https://audit.policai.org';

      if (transport && receiptDue && fulfilled.token && purchaserEmail) {
        const baseDownload = `${origin}/api/packs/${fulfilled.token}`;
        const bodyLines = [
          'Thank you for purchasing a Policai Audit Pack.',
          '',
          `Interactive Pack Explorer: ${origin}/packs/${fulfilled.token}`,
          `Print-ready HTML/PDF: ${baseDownload}?format=html`,
          `Structured CSV: ${baseDownload}?format=csv`,
          `Markdown: ${baseDownload}?format=md`,
          `JSON: ${baseDownload}?format=json`,
          '',
          'This download link remains active for 90 days and is pinned to the verified SHA-256 Policai catalog snapshot at purchase time.',
        ];
        if (creditPromoCode) {
          bodyLines.push(
            '',
            `Upgrade credit (valid 30 days): apply code ${creditPromoCode} at checkout to credit 100% of this pack toward a Practitioner or Team workspace subscription (${origin}/workspaces).`,
          );
        }
        await transport.send({
          to: purchaserEmail,
          subject: 'Your Policai Audit Pack is ready to download',
          tag: 'audit-pack-receipt',
          textBody: bodyLines.join('\n'),
        });
      }
    } else {
      await applySubscriptionWebhookEvent(query, event);
    }

    return { duplicate: false as const };
  });

  return NextResponse.json({ received: true, duplicate: outcome.duplicate });
}
