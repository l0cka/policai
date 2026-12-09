import { ATOM_CONTENT_TYPE, renderSignalsAtom } from '../../lib/feeds';
import { querySignals } from '../../lib/radar-data';
import { RATE_LIMITS, checkRateLimit } from '../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const limited = await checkRateLimit(request, RATE_LIMITS.publicApi);
  if (limited) return limited;
  try {
    const { rows } = await querySignals({ limit: 40, page: 1, filtered: false });
    return new Response(renderSignalsAtom(rows), {
      status: 200,
      headers: {
        'Content-Type': ATOM_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300',
      },
    });
  } catch {
    return new Response('Atom feed is temporarily unavailable.\n', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}
