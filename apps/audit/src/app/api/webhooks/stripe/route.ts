import { NextResponse } from 'next/server';
import {
  applySubscriptionWebhookEvent,
  createPackCreditPromoCode,
} from '@/lib/billing';
import { fetchAuditCatalog } from '@/lib/catalog';
import { withDb, withDbTransaction } from '@/lib/db';
import { createPostmarkTransport } from '@/lib/email';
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
  const alreadyProcessed = await withDb(async (query) => {
    const res = await query<{ event_id: string }>(
      `SELECT event_id FROM stripe_webhook_events WHERE event_id = $1`,
      [event.id],
    );
    return res.rows.length > 0;
  });
  if (alreadyProcessed) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const isPaidPackEvent = isPaidPackCheckoutEvent(event);
  const tokenSecret = isPaidPackEvent ? resolvePackTokenSecret() : null;
  const catalog = isPaidPackEvent ? await fetchAuditCatalog() : null;

  let creditPromoCode: string | null = null;
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (isPaidPackEvent && stripeSecretKey) {
    const session = event.data.object;
    const sessionId = String(session.id ?? '');
    const scope = parseSessionScope((session.metadata ?? {}) as Record<string, unknown>);
    if (sessionId) {
      creditPromoCode = await createPackCreditPromoCode({
        secretKey: stripeSecretKey,
        packKind: scope.packKind,
        checkoutSessionId: sessionId,
      }).catch(() => null);
    }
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
      const sessionId = String(session.id ?? '');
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

      if (creditPromoCode && sessionId) {
        await query(
          `UPDATE paid_audit_packs
           SET credit_promo_code = COALESCE(credit_promo_code, $2)
           WHERE stripe_checkout_session_id = $1`,
          [sessionId, creditPromoCode],
        );
      }

      const postmarkToken = process.env.POSTMARK_SERVER_TOKEN?.trim();
      const fromEmail =
        process.env.AUDIT_FROM_EMAIL?.trim() ?? 'Policai Audit <audit@policai.org>';
      const origin = process.env.AUDIT_APP_ORIGIN ?? 'https://audit.policai.org';

      if (postmarkToken && fulfilled.token && purchaserEmail) {
        const transport = createPostmarkTransport({
          serverToken: postmarkToken,
          from: fromEmail,
        });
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
