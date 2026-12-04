'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { IconRefreshCw } from '@/components/icons';
import type { AiSystemRecord } from '@/lib/ai-systems-types';
import type { DocumentReviewRecord, OrgCustomRule } from '@/lib/review-types';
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
  initialReviews?: readonly DocumentReviewRecord[];
  initialCustomRules?: readonly OrgCustomRule[];
  initialAiSystems?: readonly AiSystemRecord[];
}

export function DemoWorkspaceShell({
  orgName,
  actorRole,
  actorEmail,
  initialDetail,
  initialTab = 'overview',
  initialReviews = [],
  initialCustomRules = [],
  initialAiSystems = [],
}: DemoWorkspaceShellProps) {
  const [resetVersion, setResetVersion] = useState(0);

  const handleReset = useCallback(() => {
    setResetVersion((prev) => prev + 1);
  }, []);

  return (
    <div>
      <aside className="sample-banner" aria-label="Sample workspace notice">
        <p className="sample-banner-text">
          <strong>Sample workspace.</strong> A fictional organisation mapped to real instruments.
          Edits stay in your browser and are not saved.
        </p>
        <div className="sample-banner-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleReset}>
            <IconRefreshCw size={14} />
            <span>Reset sample</span>
          </button>
          <Link href="/login" className="btn btn-sm">
            Start a free workspace
          </Link>
          <Link href="/pack" className="btn btn-secondary btn-sm">
            Buy a one-off pack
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
        initialReviews={initialReviews}
        initialCustomRules={initialCustomRules}
        initialAiSystems={initialAiSystems}
      />
    </div>
  );
}
