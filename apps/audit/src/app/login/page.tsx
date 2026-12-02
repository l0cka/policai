export const dynamic = 'force-dynamic';

const ERROR_MESSAGES: Record<string, string> = {
  missing_token: 'Sign-in link was missing a token. Request a fresh link below.',
  invalid_or_expired: 'That sign-in link has already been used or expired. Request a new one below.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const sent = params.sent === '1';
  const email = typeof params.email === 'string' ? params.email : '';
  const errorKey = typeof params.error === 'string' ? params.error : '';
  const errorMessage = errorKey ? ERROR_MESSAGES[errorKey] ?? 'Unable to complete sign-in.' : null;

  return (
    <section style={{ maxWidth: '520px' }}>
      <p className="audit-eyebrow">Passwordless workspace access</p>
      <h1 className="audit-title">Sign in to Policai Audit</h1>
      <p style={{ fontSize: '0.92rem' }}>
        Enter your work email and we will send a single-use sign-in link valid for 15 minutes. New
        accounts automatically provision a private Australian workspace.
      </p>

      {sent ? (
        <div className="audit-banner" role="status">
          Sign-in link sent to <strong>{email || 'your email'}</strong>. Check your inbox and open
          the link within 15 minutes.
        </div>
      ) : null}

      {errorMessage ? (
        <div className="audit-banner" style={{ borderLeftColor: '#9e2a2b' }} role="alert">
          {errorMessage}
        </div>
      ) : null}

      <article className="audit-card" style={{ marginTop: '1.5rem' }}>
        <form
          action="/api/auth/request-link"
          method="POST"
          style={{ display: 'grid', gap: '1rem' }}
        >
          <label className="audit-label">
            <span>Work email</span>
            <input
              className="audit-input"
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="name@organisation.com.au"
            />
          </label>
          <label className="audit-label">
            <span>Organisation name (optional, for first-time sign-in)</span>
            <input
              className="audit-input"
              type="text"
              name="orgName"
              maxLength={120}
              placeholder="e.g. Harbour Legal Partners"
            />
          </label>
          <button type="submit" className="audit-btn">
            Email me a sign-in link →
          </button>
        </form>
      </article>
    </section>
  );
}
