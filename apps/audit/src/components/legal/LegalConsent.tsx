import Link from 'next/link';

export function TermsConsentField() {
  return (
    <label className="consent-field">
      <input type="checkbox" name="acceptTerms" value="yes" required />
      <span>
        I agree to the Policai Audit{' '}
        <Link href="/terms#commercial-terms">Commercial Terms</Link>,{' '}
        <Link href="/terms">Website Terms</Link> and{' '}
        <Link href="/disclaimer">Non-Legal-Advice Disclaimer</Link>, and acknowledge the{' '}
        <Link href="/privacy">Privacy Policy</Link>.
      </span>
    </label>
  );
}

export function CollectionNotice({ purpose }: { purpose: string }) {
  return (
    <p className="field-hint collection-notice">
      Tideflow Pty Ltd collects this email address to {purpose}. It is processed by Stripe,
      Postmark and Cloudflare, which may handle it outside Australia. Workspace data is stored in
      AWS Sydney. See the <Link href="/privacy">Privacy Policy</Link>.
    </p>
  );
}
