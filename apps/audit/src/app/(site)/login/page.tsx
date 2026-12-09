import type { Metadata } from 'next';
import Link from 'next/link';
import { IconArrowRight, IconLock, IconMail } from '@/components/icons';
import { CollectionNotice, TermsConsentField } from '@/components/legal/LegalConsent';
import { PageIntro } from '@/components/layout/PageIntro';
import { sanitizeRedirectPath } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Sign in',
};

export const dynamic = 'force-dynamic';

const ERROR_MESSAGES: Record<string, string> = {
  missing_token: 'Sign-in link was missing a token. Request a fresh link below.',
  invalid_or_expired:
    'That sign-in link has already been used or expired. Request a fresh link below.',
  rate_limited: 'Too many sign-in requests for this address. Wait a while, then request a new link.',
  email_unavailable:
    'Email sign-in delivery is temporarily unavailable. Contact audit@policai.org for immediate workspace access or explore the Sample workspace.',
  beta_not_invited:
    'This email address is not on the private beta invite list yet. Contact audit@policai.org to request beta access.',
};

function resolveLoginRedirect(params: Record<string, string | string[] | undefined>): string {
  const rawRedirect = typeof params.redirectTo === 'string' ? params.redirectTo : '';
  const basePath = sanitizeRedirectPath(rawRedirect || '/workspaces');
  const rawPlan = typeof params.plan === 'string' ? params.plan.trim().toLowerCase() : '';
  const rawInterval = typeof params.interval === 'string' ? params.interval.trim().toLowerCase() : '';
  if (!rawPlan && !rawInterval) return basePath;
  const parsed = new URL(basePath, 'https://audit.policai.org');
  if (rawPlan && !parsed.searchParams.has('plan')) {
    parsed.searchParams.set('plan', rawPlan);
  }
  if (rawInterval && !parsed.searchParams.has('interval')) {
    parsed.searchParams.set('interval', rawInterval);
  }
  return `${parsed.pathname}${parsed.search}`;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const sent = params.sent === '1';
  const email = typeof params.email === 'string' ? params.email : '';
  const errorKey = typeof params.error === 'string' ? params.error : '';
  const redirectTo = resolveLoginRedirect(params);
  const errorMessage = errorKey
    ? (ERROR_MESSAGES[errorKey] ?? 'Unable to complete sign-in. Request a new link below.')
    : null;

  return (
    <div className="login-shell">
      <PageIntro
        eyebrow="Passwordless workspace access"
        title="Sign in to Policai Audit"
        lead="Enter your work email and we will send a single-use sign-in link valid for 15 minutes. First-time sign-ins automatically provision a private Australian workspace."
      />

      {sent ? (
        <div className="audit-banner" role="status">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
            <IconMail size={18} style={{ flexShrink: 0, marginTop: '0.15rem', color: 'var(--primary)' }} />
            <div>
              <strong>Sign-in link sent</strong> to <strong>{email || 'your email'}</strong>. Check
              your inbox and open the link within 15 minutes to enter your workspace.
            </div>
          </div>
        </div>
      ) : null}

      {errorMessage ? (
        <div className="audit-banner audit-banner--alarm" role="alert">
          {errorMessage}
        </div>
      ) : null}

      <section className="login-card" aria-label="Email sign-in form">
        <form action="/api/auth/request-link" method="POST" className="login-form">
          <input type="hidden" name="redirectTo" value={redirectTo} />

          <label className="field">
            <span>Work email</span>
            <input
              className="input"
              type="email"
              name="email"
              required
              autoComplete="email"
              defaultValue={email}
              placeholder="name@organisation.com.au"
            />
          </label>
          <CollectionNotice purpose="send your sign-in link and authenticate you" />

          <label className="field">
            <span>Organisation name (optional, for first-time sign-in)</span>
            <input
              className="input"
              type="text"
              name="orgName"
              maxLength={120}
              placeholder="e.g. Harbour Legal Partners"
            />
            <span className="field-hint">
              Leave blank if you are signing in to an existing workspace or accepting a team invite.
            </span>
          </label>

          <TermsConsentField />

          <button type="submit" className="btn">
            <span>Email me a sign-in link</span>
            <IconArrowRight size={16} />
          </button>
        </form>

        <div className="login-footnote">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <IconLock size={14} style={{ flexShrink: 0 }} />
            <span>Single-use token · 15-minute expiry · Hosted in AWS Sydney (ap-southeast-2)</span>
          </div>
          <p>
            Want to inspect the workbench first?{' '}
            <Link href="/demo">
              Open the Sample workspace
            </Link>{' '}
            or{' '}
            <Link href="/pack">
              preview a one-off Audit Pack
            </Link>
            .
          </p>
        </div>
      </section>
    </div>
  );
}
