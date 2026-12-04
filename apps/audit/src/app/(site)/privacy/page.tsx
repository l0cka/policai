import type { Metadata } from 'next';
import { LegalDocument } from '@/components/legal/LegalDocument';
import { LEGAL_CONTENT } from '@/lib/legal-content.generated';

export const metadata: Metadata = { title: 'Privacy policy' };

export default function Page() {
  return <LegalDocument title="Privacy policy" sections={[LEGAL_CONTENT.privacy]} />;
}
