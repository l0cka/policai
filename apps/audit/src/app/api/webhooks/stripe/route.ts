import { NextResponse } from 'next/server';
import {
  applySubscriptionWebhookEvent,
  createPackCreditPromoCode,
  formatPackCreditExpiry,
  rollOverUnusedPackCredit,
  voidPackCreditForRefundedCharge,
  type PackCreditPromoCode,
} from '@/lib/billing';
import { fetchAuditCatalog } from '@/lib/catalog';
import { withDb, withDbTransaction } from '@/lib/db';
import { createPostmarkTransportFromEnv } from '@/lib/email';
import { fulfillPaidCheckoutSession, parseSessionScope } from '@/lib/pack-fulfillment';
import { isPackKind } from '@/lib/pricing';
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

async function lookupPackRow(
  packCheckoutSessionId: string,
): Promise<{ pack_kind: string; credit_promo_code: string | null } | null> {
  return withDb(async (query) => {
    const result = await query<{ pack_kind: string; credit_promo_code: string | null }>(
      `SELECT pack_kind, credit_promo_code FROM paid_audit_packs WHERE stripe_checkout_session_id = $1`,
      [packCheckoutSessionId],
    );
    return result.rows[0] ?? null;
  });
}

async function lookupPackKindBySession(packCheckoutSessionId: string) {
  const row = await lookupPackRow(packCheckoutSessionId);
  return row && isPackKind(row.pack_kind) ? row.pack_kind : null;
}

async function lookupCreditPromoCodeBySession(packCheckoutSessionId: string) {
  return (await lookupPackRow(packCheckoutSessionId))?.credit_promo_code ?? null;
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

  let mintedCredit: PackCreditPromoCode | null = null;
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (stripeSecretKey) {
    try {
      if (isPaidPackEvent && checkoutSessionId && !prior.creditAlreadyIssued) {
        const scope = parseSessionScope(
          (event.data.object.metadata ?? {}) as Record<string, unknown>,
        );
        mintedCredit = await createPackCreditPromoCode({
          secretKey: stripeSecretKey,
          packKind: scope.packKind,
          checkoutSessionId,
        });
      } else if (
        event.type === 'checkout.session.completed' &&
        event.data.object.mode === 'subscription'
      ) {
        await rollOverUnusedPackCredit({
          secretKey: stripeSecretKey,
          session: event.data.object,
          lookupPackKind: lookupPackKindBySession,
        });
      } else if (event.type === 'charge.refunded') {
        await voidPackCreditForRefundedCharge({
          secretKey: stripeSecretKey,
          charge: event.data.object,
          lookupCreditPromoCode: lookupCreditPromoCodeBySession,
        });
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          scope: 'stripe-webhook',
          step: 'pack-credit',
          eventId: event.id,
          eventType: event.type,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return NextResponse.json(
        { error: 'Pack credit step failed; retry this event.' },
        { status: 500 },
      );
    }
  }
  const mintedPromoCode = mintedCredit?.code ?? null;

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
        if (creditPromoCode && mintedCredit) {
          bodyLines.push(
            '',
            `Included 30-day credit entitlement: Your purchase includes a 100% upgrade credit code (${creditPromoCode}, valid until ${formatPackCreditExpiry(mintedCredit.expiresAt)}) if you choose to apply it toward a Policai Audit workspace subscription.`,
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
