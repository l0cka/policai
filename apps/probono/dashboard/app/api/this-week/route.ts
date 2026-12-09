import { NextResponse } from 'next/server';
import { formatThisWeekPayload, parseThisWeekParams } from '../../../lib/a2j-api';
import { sydneyCalendarDate } from '../../../lib/au-date';
import { RATE_LIMITS, checkRateLimit } from '../../../lib/rate-limit';
import { getWeeklyBrief } from '../../../lib/this-week-data';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const limited = await checkRateLimit(request, RATE_LIMITS.publicApi);
  if (limited) return limited;
  const search = new URL(request.url).searchParams;
  const parsed = parseThisWeekParams({
    deadlineLimit: search.get('deadlineLimit') ?? search.get('deadline_limit') ?? undefined,
    signalLimit: search.get('signalLimit') ?? search.get('signal_limit') ?? undefined,
  });
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const now = new Date();
    const brief = await getWeeklyBrief(now, parsed.params);
    return NextResponse.json(formatThisWeekPayload(brief, now, sydneyCalendarDate(now)), {
      headers: { 'Cache-Control': 'public, max-age=300' },
    });
  } catch {
    return NextResponse.json({ error: 'Weekly brief is temporarily unavailable.' }, { status: 503 });
  }
}
