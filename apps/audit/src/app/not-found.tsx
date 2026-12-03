import type { Metadata } from 'next';
import Link from 'next/link';
import { PageIntro } from '@/components/layout/PageIntro';
import { SiteFrame } from '@/components/layout/SiteFrame';

export const metadata: Metadata = {
  title: 'Page not found',
};

export default function NotFound() {
  return (
    <SiteFrame>
      <PageIntro
        title="Page not found"
        lead="This page does not exist, or the link has expired. Audit Pack explorer links stay active for 90 days from purchase."
        actions={
          <>
            <Link href="/" className="btn">
              Policai Audit home
            </Link>
            <Link href="/pack" className="btn btn-secondary">
              Audit Packs
            </Link>
          </>
        }
      />
    </SiteFrame>
  );
}
