'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { IconRefreshCw } from '@/components/icons';
import type { OrgRole } from '@/lib/roles';
import type { AssessmentDetail } from '@/lib/workspace';
import { AssessmentWorkbench } from './AssessmentWorkbench';
import type { WorkbenchTab } from './workbench-tabs';

export interface DemoWorkspaceShellProps {
  orgName: string;
  actorRole: OrgRole;
  actorEmail: string;
  initialDetail: AssessmentDetail;
  initialTab?: WorkbenchTab;
}

export function DemoWorkspaceShell({
  orgName,
  actorRole,
  actorEmail,
  initialDetail,
  initialTab = 'overview',
}: DemoWorkspaceShellProps) {
  const [resetVersion, setResetVersion] = useState(0);

  const handleReset = useCallback(() => {
    setResetVersion((prev) => prev + 1);
  }, []);

  return (
    <div>
      <aside className="sample-banner" role="region" aria-label="Sample workspace notice">
        <div className="sample-banner-copy">
          <span className="sample-banner-eyebrow">
            Sample workspace · Read-only enterprise preview
          </span>
          <p className="sample-banner-text">
            Fictional Australian organisation mapped to real Policai primary-sourced instruments.
            Edits, bulk assignments, and drift acknowledgements run locally in your browser and are
            not persisted.
          </p>
        </div>
        <div className="sample-banner-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleReset}>
            <IconRefreshCw size={14} />
            <span>Reset sample</span>
          </button>
          <Link href="/login" className="btn btn-sm">
            Start Free Workspace
          </Link>
          <Link href="/pack" className="btn btn-secondary btn-sm">
            Buy One-Off Pack
          </Link>
        </div>
      </aside>

      <AssessmentWorkbench
        key={resetVersion}
        mode="demo"
        orgName={orgName}
        actorRole={actorRole}
        actorEmail={actorEmail}
        detail={initialDetail}
        initialTab={initialTab}
        onResetDemo={handleReset}
      />
    </div>
  );
}
