'use client';

import { useState } from 'react';
import { TermsConsentField } from '@/components/legal/LegalConsent';

export interface WorkspaceBillingFormProps {
  initialPlan?: 'practitioner' | 'team' | null;
  initialInterval?: 'month' | 'year';
}

export function WorkspaceBillingForm({
  initialPlan = null,
  initialInterval = 'month',
}: WorkspaceBillingFormProps) {
  const [interval, setInterval] = useState<'month' | 'year'>(initialInterval);

  const practitionerClass =
    initialPlan === 'team' ? 'btn btn-secondary btn-sm' : 'btn btn-sm';
  const teamClass =
    initialPlan === 'team' ? 'btn btn-sm' : 'btn btn-secondary btn-sm';

  return (
    <form action="/api/billing/checkout" method="POST" className="ws-upgrade-form">
      <input type="hidden" name="interval" value={interval} />

      <div className="ws-billing-toggle-row">
        <div className="segmented" role="group" aria-label="Billing interval">
          <button
            type="button"
            className="segmented-item"
            aria-pressed={interval === 'month'}
            onClick={() => setInterval('month')}
          >
            Monthly
          </button>
          <button
            type="button"
            className="segmented-item"
            aria-pressed={interval === 'year'}
            onClick={() => setInterval('year')}
          >
            Annual (2 months free)
          </button>
        </div>
        {initialPlan ? (
          <span className="wb-cell-sub">
            Pre-selected from Pricing:{' '}
            <strong>{initialPlan === 'team' ? 'Team' : 'Practitioner'}</strong> (
            {interval === 'year' ? 'Annual' : 'Monthly'})
          </span>
        ) : null}
      </div>

      <TermsConsentField />

      <div className="ws-setting-actions">
        <button type="submit" name="plan" value="practitioner" className={practitionerClass}>
          {interval === 'year' ? 'Practitioner $1,490/yr' : 'Practitioner $149/mo'}
        </button>
        <button type="submit" name="plan" value="team" className={teamClass}>
          {interval === 'year' ? 'Team $4,490/yr' : 'Team $449/mo'}
        </button>
      </div>
    </form>
  );
}
