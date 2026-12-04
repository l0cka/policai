import { NextResponse } from 'next/server';
import {
  assertSameOrigin,
  errorResponse,
  isJsonRequest,
  readFormBody,
  readJsonBody,
} from '@/lib/api';
import { assertOrgRole, normalizeEmail } from '@/lib/auth';
import { withDb } from '@/lib/db';
import { validateDriftWebhookUrl } from '@/lib/drift-sync';
import { getCurrentSession } from '@/lib/session';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'owner');

    const json = isJsonRequest(request);
    let rawEmail = '';
    let rawWebhook = '';
    if (json) {
      const body = await readJsonBody(request);
      rawEmail = String(body.driftAlertEmail ?? '');
      rawWebhook = String(body.driftWebhookUrl ?? '');
    } else {
      const form = await readFormBody(request);
      rawEmail = String(form.get('driftAlertEmail') ?? '');
      rawWebhook = String(form.get('driftWebhookUrl') ?? '');
    }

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

    if (json) {
      return NextResponse.json({ saved: true, driftAlertEmail: email, driftWebhookUrl: webhookUrl });
    }
    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    return NextResponse.redirect(new URL('/workspaces?alerts_saved=1', origin), 303);
  } catch (error) {
    return errorResponse(error);
  }
}
