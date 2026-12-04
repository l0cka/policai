import Link from 'next/link';
import { PageIntro } from '@/components/layout/PageIntro';

export function NotFoundContent() {
  return (
    <PageIntro
      title="Page not found"
      lead="This page does not exist, or the link has expired. Audit Pack explorer links stay active for 90 days from purchase."
      actions={
        <>
          <Link href="/" className="btn">
            Policai Audit home
          </Link>
          <Link href="/pack" className="btn btn-secondary">
            Audit packs
          </Link>
        </>
      }
    />
  );
}
