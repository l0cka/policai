import { NextResponse } from 'next/server';
import { formatDeadlinesPayload, parseDeadlinesParams } from '../../../lib/a2j-api';
import { getDeadlineView, sydneyToday } from '../../../lib/deadline-data';
import { RATE_LIMITS, checkRateLimit } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const limited = await checkRateLimit(request, RATE_LIMITS.publicApi);
  if (limited) return limited;
  const search = new URL(request.url).searchParams;
  const parsed = parseDeadlinesParams({
    status: search.get('status') ?? undefined,
    withinDays: search.get('withinDays') ?? search.get('within_days') ?? undefined,
    closedDays: search.get('closedDays') ?? search.get('closed_days') ?? undefined,
    limit: search.get('limit') ?? undefined,
  });
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const view = await getDeadlineView(parsed.params.closedDays);
    return NextResponse.json(formatDeadlinesPayload(view, parsed.params, sydneyToday()), {
      headers: { 'Cache-Control': 'public, max-age=300' },
    });
  } catch {
    return NextResponse.json({ error: 'Deadlines are temporarily unavailable.' }, { status: 503 });
  }
}
