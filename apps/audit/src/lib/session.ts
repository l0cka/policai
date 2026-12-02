import { cookies } from 'next/headers';
import { getSessionContext, SESSION_COOKIE_NAME, type SessionContext } from './auth';
import { withDb } from './db';

export async function getCurrentSession(): Promise<SessionContext | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
  if (!rawToken) return null;
  return withDb((query) => getSessionContext(query, rawToken));
}
