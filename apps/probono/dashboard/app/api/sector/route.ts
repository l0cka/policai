import { NextResponse } from 'next/server';
import { parseSectorParams, searchSectorDirectory } from '../../../lib/a2j-api';
import { databaseConfigured, getPool } from '../../../lib/db';
import { RATE_LIMITS, checkRateLimit } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const limited = await checkRateLimit(request, RATE_LIMITS.publicApi);
  if (limited) return limited;
  const search = new URL(request.url).searchParams;
  const parsed = parseSectorParams({
    q: search.get('q') ?? undefined,
    jurisdiction: search.get('jurisdiction') ?? undefined,
    tier: search.get('tier') ?? undefined,
    category: search.get('category') ?? undefined,
    monitored: search.get('monitored') ?? undefined,
    limit: search.get('limit') ?? undefined,
    offset: search.get('offset') ?? undefined,
  });
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (parsed.params.monitored === undefined) {
    return NextResponse.json(searchSectorDirectory(parsed.params), {
      headers: { 'Cache-Control': 'public, max-age=3600' },
    });
  }
  if (!databaseConfigured()) {
    return NextResponse.json(
      { error: 'Live source monitoring filter is unavailable without a database connection.' },
      { status: 503 },
    );
  }
  try {
    const { rows } = await getPool().query<{ name: string; url: string }>(
      `SELECT name, url FROM sources WHERE active`,
    );
    return NextResponse.json(searchSectorDirectory(parsed.params, rows), {
      headers: { 'Cache-Control': 'public, max-age=300' },
    });
  } catch {
    return NextResponse.json({ error: 'Sector monitoring data is temporarily unavailable.' }, { status: 503 });
  }
}
