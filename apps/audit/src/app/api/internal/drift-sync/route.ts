import { NextResponse } from 'next/server';
import { fetchAuditCatalog } from '@/lib/catalog';
import { withDbTransaction } from '@/lib/db';
import { runDriftSync, verifyDriftSyncSecret } from '@/lib/drift-sync';
import { createPostmarkTransport } from '@/lib/email';

export async function POST(request: Request) {
  const expectedSecret = process.env.AUDIT_DRIFT_SYNC_SECRET?.trim();
  if (!expectedSecret) {
    return NextResponse.json(
      { error: 'AUDIT_DRIFT_SYNC_SECRET is not configured.' },
      { status: 503 },
    );
  }

  const providedSecret = request.headers.get('x-policai-drift-secret');
  if (!verifyDriftSyncSecret(providedSecret, expectedSecret)) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const catalog = await fetchAuditCatalog();
  const postmarkToken = process.env.POSTMARK_SERVER_TOKEN?.trim();
  const fromEmail =
    process.env.AUDIT_FROM_EMAIL?.trim() ?? 'Policai Audit <audit@policai.org>';
  const appOrigin = process.env.AUDIT_APP_ORIGIN ?? 'https://audit.policai.org';

  const emailTransport = postmarkToken
    ? createPostmarkTransport({ serverToken: postmarkToken, from: fromEmail })
    : null;

  const summary = await withDbTransaction((query) =>
    runDriftSync({
      query,
      catalog,
      emailTransport,
      appOrigin,
    }),
  );

  return NextResponse.json(summary);
}
