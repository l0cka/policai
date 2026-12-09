'use client';

import { useState, type FormEvent } from 'react';
import { IconArrowRight } from '@/components/icons';

const ERROR_COPY: Record<string, string> = {
  invalid_code:
    'That beta access code is not recognised. Check your invite email or contact audit@policai.org.',
  rate_limited: 'Too many beta access attempts. Wait a minute, then try again.',
  not_configured:
    'Private beta passcode access is not enabled yet. Contact audit@policai.org for early access.',
};

export function BetaUnlockForm({
  nextPath = '/',
  initialError = null,
}: {
  nextPath?: string;
  initialError?: string | null;
}) {
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    initialError ? (ERROR_COPY[initialError] ?? 'Unable to verify that beta access code.') : null,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setError('Enter your private beta access code.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch('/api/beta/unlock', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: trimmed, next: nextPath }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        unlocked?: boolean;
        redirectTo?: string;
        error?: string;
      };
      if (!response.ok || !payload.unlocked) {
        setError(payload.error ?? ERROR_COPY.invalid_code);
        setSubmitting(false);
        return;
      }
      window.location.assign(payload.redirectTo || nextPath || '/');
    } catch {
      setError('Network error while checking your beta code. Please try again.');
      setSubmitting(false);
    }
  }

  return (
    <form
      action="/api/beta/unlock"
      method="POST"
      onSubmit={handleSubmit}
      className="beta-unlock-form"
      noValidate
    >
      <input type="hidden" name="next" value={nextPath} />

      {error ? (
        <div className="audit-banner audit-banner--alarm" role="alert">
          {error}
        </div>
      ) : null}

      <label className="field">
        <span>Beta access code</span>
        <input
          className="input"
          type="password"
          name="code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          required
          autoComplete="one-time-code"
          placeholder="Enter invite code"
          disabled={submitting}
        />
      </label>

      <button type="submit" className="btn beta-unlock-submit" disabled={submitting}>
        <span>{submitting ? 'Checking code…' : 'Unlock private beta'}</span>
        <IconArrowRight size={16} />
      </button>
    </form>
  );
}
