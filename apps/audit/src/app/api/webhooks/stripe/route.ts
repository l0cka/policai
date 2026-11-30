import { NextResponse } from 'next/server';
import { fetchAuditCatalog } from '@/lib/catalog';
import { withDb } from '@/lib/db';
import { createPostmarkTransport } from '@/lib/email';
import { isPackKind } from '@/lib/pricing';
import {
  generateDownloadToken,
  hashToken,
  verifyStripeWebhookSignature,
} from '@/lib/stripe';

interface StripeEvent {
  id: string;
  type: string;
  data: {
    object: Record<string, unknown>;
  };
}

function splitMetadata(value: unknown): string[] {
  if (typeof value !== 'string' || !value.trim()) return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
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

  const outcome = await withDb(async (query) => {
    const inserted = await query<{ event_id: string }>(
      `INSERT INTO stripe_webhook_events (event_id, event_type)
       VALUES ($1, $2)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [event.id, event.type],
    );

    if (inserted.rowCount === 0) {
      return { duplicate: true as const };
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      if (session.mode === 'payment') {
        const sessionId = String(session.id ?? '');
        const metadata = (session.metadata ?? {}) as Record<string, unknown>;
        const packKind = isPackKind(metadata.pack_kind)
          ? metadata.pack_kind
          : 'organisation_pack';
        const customerDetails = (session.customer_details ?? {}) as Record<string, unknown>;
        const purchaserEmail = String(
          customerDetails.email ?? session.customer_email ?? '',
        ).trim();

        const catalog = await fetchAuditCatalog();
        await query(
          `INSERT INTO catalog_snapshots (catalog_version, generated_at, policy_count, obligation_count, payload)
           VALUES ($1, $2, $3, $4, $5::jsonb)
           ON CONFLICT (catalog_version) DO NOTHING`,
          [
            catalog.catalogVersion,
            catalog.generatedAt,
            catalog.policies.length,
            catalog.obligations.length,
            JSON.stringify(catalog),
          ],
        );

        const token = generateDownloadToken();
        const tokenHash = hashToken(token);
        const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
        const scopeParams = {
          packKind,
          audiences: splitMetadata(metadata.audiences),
          jurisdictions: splitMetadata(metadata.jurisdictions),
          policyIds: splitMetadata(metadata.policy_ids),
        };

        await query(
          `INSERT INTO paid_audit_packs (
             purchaser_email,
             stripe_checkout_session_id,
             pack_kind,
             scope_params,
             catalog_version,
             download_token_hash,
             expires_at
           )
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
           ON CONFLICT (stripe_checkout_session_id) DO NOTHING`,
          [
            purchaserEmail,
            sessionId,
            packKind,
            JSON.stringify(scopeParams),
            catalog.catalogVersion,
            tokenHash,
            expiresAt,
          ],
        );

        return { duplicate: false as const, purchaserEmail, token, packKind };
      }
    }

    return { duplicate: false as const };
  });

  if (!outcome.duplicate && 'token' in outcome && outcome.token && outcome.purchaserEmail) {
    const postmarkToken = process.env.POSTMARK_SERVER_TOKEN?.trim();
    const fromEmail = process.env.AUDIT_FROM_EMAIL?.trim() ?? 'Policai Audit <audit@policai.org>';
    const origin = process.env.AUDIT_APP_ORIGIN ?? 'https://audit.policai.org';
    if (postmarkToken) {
      const transport = createPostmarkTransport({
        serverToken: postmarkToken,
        from: fromEmail,
      });
      const baseDownload = `${origin}/api/packs/${outcome.token}`;
      await transport.send({
        to: outcome.purchaserEmail,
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

  return NextResponse.json({ received: true, duplicate: outcome.duplicate });
}
