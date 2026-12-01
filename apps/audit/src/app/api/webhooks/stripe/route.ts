import { NextResponse } from 'next/server';
import { fetchAuditCatalog } from '@/lib/catalog';
import { withDbTransaction } from '@/lib/db';
import { createPostmarkTransport } from '@/lib/email';
import { fulfillPaidCheckoutSession } from '@/lib/pack-fulfillment';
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
  const tokenSecret = isPaidPackEvent ? resolvePackTokenSecret() : null;
  const catalog = isPaidPackEvent ? await fetchAuditCatalog() : null;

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
        await transport.send({
          to: purchaserEmail,
          subject: 'Your Policai Audit Pack is ready to download',
          tag: 'audit-pack-receipt',
          textBody: [
            'Thank you for purchasing a Policai Audit Pack.',
            '',
            `Print-ready HTML/PDF: ${baseDownload}?format=html`,
            `Structured CSV: ${baseDownload}?format=csv`,
            `Markdown: ${baseDownload}?format=md`,
            `JSON: ${baseDownload}?format=json`,
            '',
            'This download link remains active for 90 days and is pinned to the verified SHA-256 Policai catalog snapshot at purchase time.',
          ].join('\n'),
        });
      }
    }

    return { duplicate: false as const };
  });

  return NextResponse.json({ received: true, duplicate: outcome.duplicate });
}
