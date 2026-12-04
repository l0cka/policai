import { getUpcomingDeadlines } from '../../lib/deadline-data';
import { ICS_CONTENT_TYPE, renderDeadlinesIcs } from '../../lib/feeds';
import { RATE_LIMITS, checkRateLimit } from '../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const limited = await checkRateLimit(request, RATE_LIMITS.publicApi);
  if (limited) return limited;
  try {
    const cards = await getUpcomingDeadlines();
    return new Response(renderDeadlinesIcs(cards), {
      status: 200,
      headers: {
        'Content-Type': ICS_CONTENT_TYPE,
        'Content-Disposition': 'inline; filename="policai-a2j-deadlines.ics"',
        'Cache-Control': 'public, max-age=900',
      },
    });
  } catch {
    return new Response('Deadlines calendar is temporarily unavailable.\n', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}
