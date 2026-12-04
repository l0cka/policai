import { ValidationError } from './errors';

export const TERMS_NOT_ACCEPTED_MESSAGE =
  'Agree to the Commercial Terms, Website Terms and Non-Legal-Advice Disclaimer to continue.';

export function assertTermsAccepted(value: unknown): void {
  if (value === true || value === 'yes') return;
  throw new ValidationError(TERMS_NOT_ACCEPTED_MESSAGE);
}

export const CHECKOUT_TERMS_MESSAGE =
  'I agree to the Policai Audit [Commercial Terms and Website Terms](https://audit.policai.org/terms) and [Non-Legal-Advice Disclaimer](https://audit.policai.org/disclaimer), and acknowledge the [Privacy Policy](https://audit.policai.org/privacy).';
