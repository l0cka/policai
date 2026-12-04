import type { Metadata } from 'next';
import { LegalDocument } from '@/components/legal/LegalDocument';
import { LEGAL_CONTENT } from '@/lib/legal-content.generated';

export const metadata: Metadata = { title: 'Disclaimer and acceptable use' };

export default function Page() {
  return <LegalDocument title="Disclaimer and acceptable use" sections={[LEGAL_CONTENT.disclaimer]} />;
}
