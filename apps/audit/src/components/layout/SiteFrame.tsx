import type { ReactNode } from 'react';
import { AuditFooter } from '@/components/layout/AuditFooter';
import { AuditHeader } from '@/components/layout/AuditHeader';

export function SiteFrame({
  children,
  isSignedIn = false,
  betaMode = false,
  betaLocked = false,
}: {
  children: ReactNode;
  isSignedIn?: boolean;
  betaMode?: boolean;
  betaLocked?: boolean;
}) {
  return (
    <div className="app-shell">
      <AuditHeader isSignedIn={isSignedIn} betaMode={betaMode} betaLocked={betaLocked} />
      <div className="app-panel">
        <main id="main-content" className="app-main site-main">
          <div className="container">{children}</div>
        </main>
        <AuditFooter betaLocked={betaLocked} />
      </div>
    </div>
  );
}
