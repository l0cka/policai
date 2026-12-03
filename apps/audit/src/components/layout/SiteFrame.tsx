import type { ReactNode } from 'react';
import { AuditFooter } from '@/components/layout/AuditFooter';
import { AuditHeader } from '@/components/layout/AuditHeader';

export function SiteFrame({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <AuditHeader />
      <div className="app-panel">
        <main id="main-content" className="app-main site-main">
          <div className="container">{children}</div>
        </main>
        <AuditFooter />
      </div>
    </div>
  );
}
