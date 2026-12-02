import { NextResponse } from 'next/server';
import { assertOrgRole, AuthError, normalizeEmail } from '@/lib/auth';
import { withDb } from '@/lib/db';
import { validateDriftWebhookUrl } from '@/lib/drift-sync';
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

  const contentType = request.headers.get('content-type') ?? '';
  let rawEmail = '';
  let rawWebhook = '';
  if (contentType.includes('application/json')) {
    const body = (await request.json()) as Record<string, unknown>;
    rawEmail = String(body.driftAlertEmail ?? '');
    rawWebhook = String(body.driftWebhookUrl ?? '');
  } else {
    const form = await request.formData();
    rawEmail = String(form.get('driftAlertEmail') ?? '');
    rawWebhook = String(form.get('driftWebhookUrl') ?? '');
  }

  try {
    const email = rawEmail.trim() ? normalizeEmail(rawEmail) : null;
    const webhookUrl = validateDriftWebhookUrl(rawWebhook);

    await withDb((query) =>
      query(
        `UPDATE organisations
         SET drift_alert_email = $2,
             drift_webhook_url = $3
         WHERE id = $1`,
        [session.activeOrg.id, email, webhookUrl],
      ),
    );

    if (contentType.includes('application/json')) {
      return NextResponse.json({ saved: true, driftAlertEmail: email, driftWebhookUrl: webhookUrl });
    }
    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    return NextResponse.redirect(new URL('/workspaces?alerts_saved=1', origin), 303);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to save alert settings.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
