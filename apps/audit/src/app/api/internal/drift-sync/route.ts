import { NextResponse } from 'next/server';
import { fetchAuditCatalog } from '@/lib/catalog';
import { withDbTransaction } from '@/lib/db';
import { deliverDriftAlerts, recordDriftEvents, verifyDriftSyncSecret } from '@/lib/drift-sync';
import { createPostmarkTransportFromEnv } from '@/lib/email';
import { purgeExpiredRecords } from '@/lib/retention';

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

  const recorded = await withDbTransaction((query) => recordDriftEvents({ query, catalog }));
  const alerts = await deliverDriftAlerts({
    runInTransaction: withDbTransaction,
    catalog,
    emailTransport: createPostmarkTransportFromEnv(),
    appOrigin,
  });

  const purged = await withDbTransaction(purgeExpiredRecords);

  return NextResponse.json({ ...recorded, ...alerts, purged });
}
