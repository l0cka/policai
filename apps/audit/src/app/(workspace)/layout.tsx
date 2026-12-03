import type { ReactNode } from 'react';
import { LEGAL_BOUNDARY_NOTE } from '@/components/layout/site-copy';
import { WorkspaceNav } from '@/components/layout/WorkspaceNav';

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <WorkspaceNav />
      <div className="app-panel">
        <main id="main-content" className="app-main">
          {children}
        </main>
        <footer className="app-footer">
          <p>{LEGAL_BOUNDARY_NOTE}</p>
        </footer>
      </div>
    </div>
  );
}
