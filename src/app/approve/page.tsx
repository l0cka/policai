import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageIntro } from '@/components/layout';
import { ApproveWithPasskey } from '@/components/approve/approve-with-passkey';

export const metadata: Metadata = {
  title: 'Approve',
  robots: { index: false, follow: false },
};

export default function ApprovePage() {
  return (
    <div>
      <PageIntro
        title="Approve"
        description="Sign this decision with your passkey. Publishing checks the signature, so nothing publishes without it."
      />
      <div className="max-w-2xl px-4 py-6 sm:px-5">
        <Suspense>
          <ApproveWithPasskey />
        </Suspense>
      </div>
    </div>
  );
}
