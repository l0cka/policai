import type { Metadata } from 'next';
import { LegalDocument } from '@/components/legal/LegalDocument';
import { LEGAL_CONTENT } from '@/lib/legal-content.generated';

export const metadata: Metadata = { title: 'Terms' };

export default function Page() {
  return <LegalDocument title="Terms" sections={[LEGAL_CONTENT.websiteTerms, { id: 'commercial-terms', ...LEGAL_CONTENT.commercialTerms }]} />;
}
