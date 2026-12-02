import { NextResponse } from 'next/server';
import { fetchAuditCatalog } from '@/lib/catalog';
import { withDbTransaction } from '@/lib/db';
import { runDriftSync, verifyDriftSyncSecret } from '@/lib/drift-sync';
import { createPostmarkTransportFromEnv } from '@/lib/email';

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
  const appOrigin = process.env.AUDIT_APP_ORIGIN ?? 'https://audit.policai.org';

  const emailTransport = createPostmarkTransportFromEnv();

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
