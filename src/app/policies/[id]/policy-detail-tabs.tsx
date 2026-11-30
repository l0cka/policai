'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Link2,
} from 'lucide-react';
import {
  getJurisdictionName,
  getPolicyDateTypeName,
  getPolicyTypeName,
  getPrimaryPolicyDate,
  isDeadlineDateType,
  type Policy,
  type ShownCourtRequirement,
} from '@/types';
import { jurisdictionAccent } from '@/lib/jurisdiction-accent';
import { parseSourceUrl } from '@/lib/source-url';
import { reuseLabel, type SiteReuse } from '@/lib/watch-coverage/site-reuse';
import { EmptyState } from '@/components/ui/empty-state';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { precisionDateTime } from '@/lib/this-week';
import { FollowControl } from '@/components/follow-control';
import { CourtRequirementsList } from "@/components/court-requirements-list";
import { StatusPill } from "@/components/policy-indicators";
import { policyPriorBodies } from '../../../../data/policy-prior-bodies';
import { diffPolicyText, retainedPriorBody } from '@/lib/policy-diff';
import { summaryRepeatsDescription } from '@/lib/policy-summary';
import { splitSummaryBlocks } from '@/lib/summary-blocks';
import { cn } from '@/lib/utils';
import { sydneyShortDate } from '@/lib/au-date';

type TabId = 'overview' | 'requirements' | 'content';

const tabs: Array<{ id: TabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'requirements', label: 'Key requirements' },
  { id: 'content', label: 'Full text' },
];

function getRequirements(policy: Policy): string[] {
  const contentRequirements = (policy.content ?? '')
    .split(/\n{2,}|\n(?=[A-Z0-9])/)
    .map((item) => item.replace(/^[-•\d.)\s]+/, '').trim())
    .filter((item) => item.length >= 35);

  if (contentRequirements.length > 0) return contentRequirements.slice(0, 6);
  if (policy.aiSummary) return [policy.aiSummary];
  return [policy.description];
}

function StatusBadge({ policy }: { policy: Policy }) {
  return <StatusPill status={policy.status} dates={policy.dates} />;
}

function WhatChanged({ before, after }: { before: string; after: string }) {
  const diff = useMemo(() => diffPolicyText(before, after), [before, after]);
  const unchanged = diff.added.length === 0 && diff.removed.length === 0;

  return (
    <section className="mt-6 min-w-0 max-w-4xl border border-[var(--rule-hair)] border-t-2 border-t-[var(--rule-heavy)] bg-card p-4 sm:p-5" aria-labelledby="what-changed-heading">
      <h2 id="what-changed-heading" className="section-title">What changed</h2>
      {unchanged ? (
        <p className="mt-3 text-sm leading-6">The text is unchanged.</p>
      ) : (
        <ul className="mt-3 min-w-0 space-y-2">
          {diff.removed.map((line, index) => (
            <li
              key={`removed-${index}`}
              className="min-w-0 bg-[var(--status-repealed-bg)] px-3 py-2 text-sm leading-6 text-[var(--status-repealed)]"
            >
              <span className="label">Removed</span>
              <del className="mt-1 block whitespace-pre-wrap break-words">{line.length > 0 ? line : ' '}</del>
            </li>
          ))}
          {diff.added.map((line, index) => (
            <li
              key={`added-${index}`}
              className="min-w-0 bg-[var(--status-active-bg)] px-3 py-2 text-sm leading-6 text-[var(--status-active)]"
            >
              <span className="label">Added</span>
              <span className="mt-1 block whitespace-pre-wrap break-words">{line.length > 0 ? line : ' '}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SummaryText({ text }: { text: string }) {
  return (
    <div className="min-w-0 flex-1 break-words font-display text-[1.03125rem] leading-[1.75] text-foreground [overflow-wrap:anywhere]">
      {splitSummaryBlocks(text).map((block, blockIndex) => (
        <div key={blockIndex} className="max-w-[68ch] space-y-3 [&:not(:first-child)]:mt-4">
          {block.paragraphs.map((paragraph, index) => (
            <p key={index}>
              {index === 0 && block.label ? <strong className="font-semibold text-foreground">{block.label} </strong> : null}
              {paragraph}
            </p>
          ))}
        </div>
      ))}
    </div>
  );
}

function CopyLinkButton() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }}
      className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] px-3 text-sm font-medium hover:bg-[var(--row-hover)] hover:text-primary"
    >
      {copied ? <Check className="h-4 w-4 text-[var(--trust)]" /> : <Link2 className="h-4 w-4" />}
      {copied ? 'Copied' : 'Copy link'}
    </button>
  );
}

export function PolicyDetailTabs({
  policy,
  progress,
  related,
  courtRequirements = [],
  sourceReuse,
}: {
  policy: Policy;
  progress?: ReactNode;
  related?: ReactNode;
  courtRequirements?: ShownCourtRequirement[];
  sourceReuse?: Extract<SiteReuse, { status: 'stated' }>;
}) {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const requirements = useMemo(() => getRequirements(policy), [policy]);
  const primaryDate = getPrimaryPolicyDate(policy);
  const instrumentDates = policy.dates.filter((date) => !isDeadlineDateType(date.type));
  const deadlineDates = policy.dates.filter((date) => isDeadlineDateType(date.type));
  const sourceHost = policy.sourceUrl
    ? parseSourceUrl(policy.sourceUrl).hostname.replace(/^www\./, '')
    : null;
  const priorBody = retainedPriorBody(policyPriorBodies, policy.id);

  const downloadPolicy = () => {
    const blob = new Blob([JSON.stringify(policy, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${policy.id}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      {(policy.status === 'superseded' || policy.status === 'closed') ? (
        <div className="mb-5 border border-[var(--rule-hair)] border-l-[3px] border-l-[var(--caution)] bg-[var(--status-proposed-bg)] px-4 py-3 text-sm">
          {policy.status === 'superseded'
            ? 'This instrument has been superseded and is retained for the historical record.'
            : 'This consultation or proposal is closed and no longer active.'}
        </div>
      ) : null}

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-[var(--space-10)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3 label-caps">
            <span
              className="inline-flex items-center gap-1.5"
              style={{ color: jurisdictionAccent(policy.jurisdiction) }}
            >
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
              {getJurisdictionName(policy.jurisdiction)}
            </span>
            <span className="h-4 w-px bg-[var(--rule-hair)]" />
            <span>{getPolicyTypeName(policy.type)}</span>
            <span className="h-4 w-px bg-[var(--rule-hair)]" />
            <span className="font-sans normal-case tracking-normal">
              <StatusBadge policy={policy} />
            </span>
          </div>

          <h1 className="article-title mt-4 max-w-4xl">
            {policy.title}
          </h1>
          <p className="mt-3.5 max-w-4xl font-display text-base leading-7 text-muted-foreground sm:text-[1.0625rem]">
            {policy.description}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {policy.sourceUrl ? (
              <a
                href={policy.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                <ExternalLink className="h-4 w-4" />
                View official source
              </a>
            ) : null}
            <FollowControl follow={{ kind: 'policy', id: policy.id }} label={policy.title} short />
            <details
              className="relative"
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }}
            >
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-[var(--radius-control)] border border-border bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:border-[var(--rule)] hover:text-primary [&::-webkit-details-marker]:hidden">
                More
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </summary>
              <div className="absolute left-0 top-full z-20 mt-1.5 flex min-w-56 flex-col rounded-[var(--radius-control)] border border-border border-t-2 border-t-primary bg-popover p-1 shadow-[var(--shadow-lift)] sm:left-auto sm:right-0">
                <CopyLinkButton />
                <button type="button" onClick={downloadPolicy} className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] px-3 text-sm font-medium hover:bg-[var(--row-hover)] hover:text-primary">
                  <Download className="h-4 w-4" />
                  Download data
                </button>
                <a
                  href={`/api/policies/${encodeURIComponent(policy.id)}/markdown`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] px-3 text-sm font-medium hover:bg-[var(--row-hover)] hover:text-primary"
                >
                  <FileText className="h-4 w-4" />
                  Markdown with sources
                </a>
              </div>
            </details>
          </div>

          {priorBody !== null ? <WhatChanged before={priorBody} after={policy.content} /> : null}

          {progress}

          <div className="no-scrollbar mt-6 overflow-x-auto border-b border-[var(--rule)]">
            <div className="flex min-w-max gap-8" role="tablist" aria-label="Policy sections">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    '-mb-px min-h-12 border-b-2 px-1 text-sm font-medium transition-colors',
                    activeTab === tab.id
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {activeTab === 'overview' ? (
            <div className="py-6">
              {policy.aiSummary && !summaryRepeatsDescription(policy) ? (
                <section className="max-w-4xl border border-[var(--rule-hair)] border-l-[3px] border-l-primary bg-card p-4 sm:p-5">
                  <p className="label-caps text-muted-foreground">Machine-assisted editorial summary</p>
                  <h2 className="section-title mt-1.5">What this means</h2>
                  <p className="mt-2 font-display text-[0.9875rem] leading-7 text-foreground/90">{policy.aiSummary}</p>
                </section>
              ) : null}

              <div className={cn('min-w-0', policy.aiSummary && !summaryRepeatsDescription(policy) ? 'mt-8' : 'mt-1')}>
                <h2 className="section-title">Editorial summary</h2>
                <ol className="mt-3 divide-y divide-[var(--rule-hair)] border-y border-[var(--rule)]">
                  {requirements.slice(0, 3).map((requirement, index) => (
                    <li key={`${requirement.slice(0, 30)}-${index}`} className="flex gap-3.5 py-4 sm:gap-4 sm:py-5">
                      <span className="w-6 shrink-0 pt-1 font-mono text-xs font-medium text-primary tabular">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <SummaryText text={requirement} />
                    </li>
                  ))}
                </ol>
                {courtRequirements.length > 0 || requirements.length > 3 ? (
                  <button type="button" onClick={() => setActiveTab('requirements')} className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline">
                    View all requirements <ArrowRight className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {activeTab === 'requirements' ? (
            <div className="py-6">
              <CourtRequirementsList title={policy.title} requirements={courtRequirements} />
              <h2 className="section-title">Editorial summary</h2>
              <ol className="mt-4 max-w-4xl divide-y divide-[var(--rule-hair)] border-y border-[var(--rule)]">
                {requirements.map((requirement, index) => (
                  <li key={`${requirement.slice(0, 30)}-${index}`} className="flex gap-3.5 py-4 sm:gap-4 sm:py-5">
                    <span className="w-6 shrink-0 pt-1 font-mono text-xs font-medium text-primary tabular">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <SummaryText text={requirement} />
                  </li>
                ))}
              </ol>
            </div>
          ) : null}

          {activeTab === 'content' ? (
            <div className="py-6">
              {policy.content ? (
                <div className="relative max-w-4xl">
                  <CopyContentButton text={policy.content} />
                  <div className="whitespace-pre-wrap break-words font-display text-[1.0625rem] leading-8 text-foreground/90 [overflow-wrap:anywhere]">{policy.content}</div>
                </div>
              ) : (
                <EmptyState icon={FileText} title="No full text available" description="Detailed policy content has not been added yet." />
              )}
            </div>
          ) : null}

          {related}
        </div>

        <aside className="space-y-5 xl:pt-0">
          <section className="border border-border border-t-2 border-t-primary bg-card p-5 shadow-[var(--shadow-raise)] xl:sticky xl:top-20">
            <h2 className="section-title">At a glance</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3"><dt className="label text-muted-foreground">Jurisdiction</dt><dd className="min-w-0 break-words">{getJurisdictionName(policy.jurisdiction)}</dd></div>
              <div className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3"><dt className="label text-muted-foreground">Policy type</dt><dd className="min-w-0 break-words">{getPolicyTypeName(policy.type)}</dd></div>
              <div className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3"><dt className="label text-muted-foreground">Agency</dt><dd className="min-w-0 break-words">{policy.agencies.join(', ') || 'Not specified'}</dd></div>
            </dl>
            <dl className="mt-5 space-y-3 border-t border-[var(--rule-hair)] pt-4 text-sm">
              {instrumentDates.map((date) => (
                <div key={`${date.type}-${String(date.date)}`} className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3">
                  <dt className="label text-muted-foreground">{getPolicyDateTypeName(date.type)}</dt>
                  <dd className="min-w-0 tabular">{formatPolicyDate(date, { short: true })}</dd>
                </div>
              ))}
              <div className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3"><dt className="label text-muted-foreground">Key date</dt><dd className="min-w-0 tabular">{formatPolicyDate(primaryDate, { short: true })}</dd></div>
            </dl>
            {deadlineDates.length > 0 ? (
              <div className="mt-5 border-t border-[var(--rule-hair)] pt-4">
                <h3 className="label-caps text-muted-foreground">Deadlines</h3>
                <dl className="mt-3 space-y-3 text-sm">
                  {deadlineDates.map((date) => (
                    <div key={`${date.type}-${String(date.date)}`} className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3">
                      <dt className="label text-muted-foreground">{getPolicyDateTypeName(date.type)}</dt>
                      <dd className="min-w-0 tabular">
                        <time dateTime={precisionDateTime(date.date, date.precision)}>
                          {formatPolicyDate(date, { short: true })}
                        </time>
                        {date.precision !== 'day' ? (
                          <span className="block text-xs text-muted-foreground">Exact day not recorded</span>
                        ) : null}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
            <p className="mt-5 flex items-center gap-2 border-t border-[var(--rule-hair)] pt-4 text-sm font-medium text-foreground">
              <CheckCircle2
                className={policy.verification.status === 'verified' ? 'h-4 w-4 shrink-0 text-[var(--trust)]' : 'h-4 w-4 shrink-0 text-[var(--caution)]'}
                fill="currentColor"
              />
              {policy.verification.status === 'verified'
                ? 'Verified against the official source'
                : policy.verification.status === 'stale'
                  ? 'Verified earlier; editorial re-check due'
                  : 'Editorial verification required'}
            </p>
            <dl className="mt-4 space-y-3 text-sm">
              {sourceHost ? <div className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3"><dt className="label text-muted-foreground">Official source</dt><dd className="min-w-0 break-words">{sourceHost}</dd></div> : null}
              {sourceReuse ? (
                <div className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3">
                  <dt className="label text-muted-foreground">Site reuse terms</dt>
                  <dd className="min-w-0">
                    <a href={sourceReuse.termsUrl} className="text-primary underline underline-offset-4 hover:no-underline">
                      {reuseLabel(sourceReuse)}
                    </a>
                  </dd>
                </div>
              ) : null}
              {policy.verification.checkedAt ? <div className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3"><dt className="label text-muted-foreground">Checked</dt><dd className="min-w-0 tabular">{sydneyShortDate(policy.verification.checkedAt)}</dd></div> : null}
              {policy.verification.source.retrievedAt ? <div className="grid grid-cols-[7.25rem_minmax(0,1fr)] items-baseline gap-3"><dt className="label text-muted-foreground">Retrieved</dt><dd className="min-w-0 tabular">{sydneyShortDate(policy.verification.source.retrievedAt)}</dd></div> : null}
            </dl>
            <p className="mt-4 border-t border-[var(--rule-hair)] pt-3 text-xs leading-5 text-muted-foreground">
              Always check the official source before relying on this record.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function CopyContentButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }}
      className="float-right ml-4 inline-flex min-h-10 items-center gap-2 rounded-[var(--radius-control)] border border-border bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-[var(--rule)] hover:text-foreground"
    >
      {copied ? <Check className="h-4 w-4 text-[var(--trust)]" /> : <Copy className="h-4 w-4" />}
      {copied ? 'Copied' : 'Copy text'}
    </button>
  );
}
