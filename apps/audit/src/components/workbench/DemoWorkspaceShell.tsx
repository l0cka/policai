'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { IconExternalLink, IconRefreshCw } from '@/components/icons';
import type { AiSystemRecord } from '@/lib/ai-systems-types';
import {
  DEMO_PRESET_SLUGS,
  DEMO_PRESETS,
  type DemoScopeResolution,
} from '@/lib/demo-presets';
import type { DocumentReviewRecord, OrgCustomRule } from '@/lib/review-types';
import type { OrgRole } from '@/lib/roles';
import type { AssessmentDetail } from '@/lib/workspace';
import { AssessmentWorkbench } from './AssessmentWorkbench';
import type { TrackerFilterState } from './WorkbenchTrackerTab';
import type { WorkbenchTab } from './workbench-tabs';

export interface DemoWorkspaceShellProps {
  orgName: string;
  actorRole: OrgRole;
  actorEmail: string;
  initialDetail: AssessmentDetail;
  initialTab?: WorkbenchTab;
  scopeResolution?: DemoScopeResolution | null;
  initialReviews?: readonly DocumentReviewRecord[];
  initialCustomRules?: readonly OrgCustomRule[];
  initialAiSystems?: readonly AiSystemRecord[];
  betaLocked?: boolean;
}

export function DemoWorkspaceShell({
  orgName,
  actorRole,
  actorEmail,
  initialDetail,
  initialTab = 'overview',
  scopeResolution = null,
  initialReviews = [],
  initialCustomRules = [],
  initialAiSystems = [],
  betaLocked = false,
}: DemoWorkspaceShellProps) {
  const [resetVersion, setResetVersion] = useState(0);

  const handleReset = useCallback(() => {
    setResetVersion((prev) => prev + 1);
  }, []);

  const initialTrackerFilters = useMemo<Partial<TrackerFilterState> | undefined>(() => {
    if (!scopeResolution) return undefined;
    const patch: Partial<TrackerFilterState> = {};
    if (scopeResolution.initialTheme) patch.theme = scopeResolution.initialTheme;
    if (scopeResolution.initialSearch) patch.search = scopeResolution.initialSearch;
    return Object.keys(patch).length > 0 ? patch : undefined;
  }, [scopeResolution]);

  const activePreset = scopeResolution?.preset ?? null;
  const requestedPolicyId = scopeResolution?.requestedPolicyId ?? null;
  const matchedPolicyTitle = scopeResolution?.matchedPolicyTitle ?? null;

  return (
    <div>
      <aside className="sample-banner" aria-label="Sample workspace notice">
        <p className="sample-banner-text">
          <strong>{betaLocked ? 'Private beta preview.' : 'Sample workspace.'}</strong> A fictional
          organisation mapped to real instruments. Edits stay in your browser and are not saved.
        </p>
        <div className="sample-banner-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleReset}>
            <IconRefreshCw size={14} />
            <span>Reset sample</span>
          </button>
          {betaLocked ? (
            <>
              <Link href="/#beta-access" className="btn btn-sm">
                Unlock beta access
              </Link>
              <a
                href="mailto:audit@policai.org?subject=Policai%20Audit%20Private%20Beta%20Access"
                className="btn btn-secondary btn-sm"
              >
                Request early access
              </a>
            </>
          ) : (
            <>
              <Link href="/login" className="btn btn-sm">
                Start a free workspace
              </Link>
              <Link href={activePreset?.packHref ?? '/pack'} className="btn btn-secondary btn-sm">
                Buy a one-off pack
              </Link>
            </>
          )}
        </div>
      </aside>

      <div className="sample-scope-bar" role="region" aria-label="Sample scope views" data-print-hidden>
        <div className="sample-scope-presets">
          <Link
            href="/demo"
            className={
              !activePreset && !requestedPolicyId
                ? 'sample-scope-chip sample-scope-chip--active'
                : 'sample-scope-chip'
            }
          >
            All sample instruments
          </Link>
          {DEMO_PRESET_SLUGS.map((slug) => {
            const def = DEMO_PRESETS[slug];
            return (
              <Link
                key={slug}
                href={`/demo?preset=${slug}`}
                className={
                  activePreset?.slug === slug
                    ? 'sample-scope-chip sample-scope-chip--active'
                    : 'sample-scope-chip'
                }
              >
                {def.label}
              </Link>
            );
          })}
        </div>

        {activePreset ? (
          <div className="sample-scope-notice" role="status">
            <span>
              <strong>{activePreset.label}:</strong> {activePreset.description}
            </span>
            <Link href={activePreset.packHref} className="wb-source-inline-link">
              Build matching Audit Pack
            </Link>
          </div>
        ) : null}

        {requestedPolicyId ? (
          <div className="sample-scope-notice" role="status">
            {matchedPolicyTitle ? (
              <>
                <span>
                  <strong>Focused instrument:</strong> {matchedPolicyTitle}
                </span>
                <div className="sample-banner-actions">
                  <a
                    href={`https://policai.org/policies/${encodeURIComponent(requestedPolicyId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="wb-source-inline-link"
                  >
                    <span>Verified record on policai.org</span>
                    <IconExternalLink size={13} />
                  </a>
                  <Link href={`/pack?policies=${encodeURIComponent(requestedPolicyId)}`} className="wb-source-inline-link">
                    Build pack for this instrument
                  </Link>
                </div>
              </>
            ) : (
              <>
                <span>
                  Instrument <code>{requestedPolicyId}</code> is outside the 18-instrument sample
                  subset.
                </span>
                <Link
                  href={`/pack?policies=${encodeURIComponent(requestedPolicyId)}`}
                  className="wb-source-inline-link"
                >
                  Build a tailored Audit Pack for it
                </Link>
              </>
            )}
          </div>
        ) : null}
      </div>

      <AssessmentWorkbench
        key={`${resetVersion}-${activePreset?.slug ?? 'all'}-${requestedPolicyId ?? 'none'}`}
        mode="demo"
        orgName={orgName}
        actorRole={actorRole}
        actorEmail={actorEmail}
        detail={initialDetail}
        initialTab={initialTab}
        initialTrackerFilters={initialTrackerFilters}
        initialReviews={initialReviews}
        initialCustomRules={initialCustomRules}
        initialAiSystems={initialAiSystems}
      />
    </div>
  );
}
