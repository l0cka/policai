import type { Metadata } from 'next';
import { LegalDocument } from '@/components/legal/LegalDocument';
import { LEGAL_CONTENT } from '@/lib/legal-content.generated';

export const metadata: Metadata = { title: 'Refunds and pack credit' };

export default function Page() {
  return <LegalDocument title="Refunds and pack credit" sections={[LEGAL_CONTENT.refunds]} />;
}
