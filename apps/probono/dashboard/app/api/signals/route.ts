import { NextResponse } from 'next/server';
import { formatSignalsPayload, parseSignalsParams } from '../../../lib/a2j-api';
import { querySignals } from '../../../lib/radar-data';
import { RATE_LIMITS, checkRateLimit } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const limited = await checkRateLimit(request, RATE_LIMITS.publicApi);
  if (limited) return limited;
  const search = new URL(request.url).searchParams;
  const parsed = parseSignalsParams({
    q: search.get('q') ?? undefined,
    stream: search.get('stream') ?? undefined,
    opportunity: search.get('opportunity') ?? search.get('opp') ?? undefined,
    days: search.get('days') ?? undefined,
    limit: search.get('limit') ?? undefined,
    page: search.get('page') ?? undefined,
  });
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const result = await querySignals({ ...parsed.params, filtered: false });
    return NextResponse.json(formatSignalsPayload(result, parsed.params), {
      headers: { 'Cache-Control': 'public, max-age=300' },
    });
  } catch {
    return NextResponse.json({ error: 'Signals are temporarily unavailable.' }, { status: 503 });
  }
}
