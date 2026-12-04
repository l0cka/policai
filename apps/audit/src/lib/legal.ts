import { ValidationError } from './errors';

export const TERMS_NOT_ACCEPTED_MESSAGE =
  'Agree to the Commercial Terms, Website Terms and Non-Legal-Advice Disclaimer to continue.';

export function assertTermsAccepted(value: unknown): void {
  if (value === true || value === 'yes') return;
  throw new ValidationError(TERMS_NOT_ACCEPTED_MESSAGE);
}
