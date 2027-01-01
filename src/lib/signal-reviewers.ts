/** Default allowlisted reviewers when POLICAI_SIGNAL_REVIEWERS is unset. */
const DEFAULT_SIGNAL_REVIEWERS = ['Daniel Alkurdi', 'Daniel'];

type Env = Readonly<Record<string, string | undefined>>;

const squash = (name: string) => name.replace(/\s+/g, ' ').trim();

export function signalReviewers(env: Env): string[] {
  const names = (env.POLICAI_SIGNAL_REVIEWERS ?? '').split(',').map(squash).filter(Boolean);
  return names.length > 0 ? names : [...DEFAULT_SIGNAL_REVIEWERS];
}

export function isSignalReviewer(reviewer: string, env: Env): boolean {
  const name = squash(reviewer);
  return signalReviewers(env).some(
    (allowed) => allowed.localeCompare(name, 'en-AU', { sensitivity: 'accent' }) === 0,
  );
}
