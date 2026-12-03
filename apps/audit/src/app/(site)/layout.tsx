import type { ReactNode } from 'react';
import { AuditFooter } from '@/components/layout/AuditFooter';
import { AuditHeader } from '@/components/layout/AuditHeader';

export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AuditHeader />
      <main id="main-content" className="site-main">
        <div className="container">{children}</div>
      </main>
      <AuditFooter />
    </>
  );
}
