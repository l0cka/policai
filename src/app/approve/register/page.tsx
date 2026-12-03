import type { Metadata } from 'next';
import { PageIntro } from '@/components/layout';
import { RegisterPasskey } from '@/components/approve/register-passkey';

export const metadata: Metadata = {
  title: 'Set up approval passkey',
  robots: { index: false, follow: false },
};

export default function RegisterPasskeyPage() {
  return (
    <div>
      <PageIntro
        title="Set up your approval passkey"
        description="Creates the passkey that signs your publishing decisions. Copy the result into the Policai project chat; it goes into the register of editor keys once, and that register then cannot change."
      />
      <div className="max-w-2xl px-4 py-6 sm:px-5">
        <RegisterPasskey />
      </div>
    </div>
  );
}
