'use client';

import { useEffect, useMemo, useRef, useState, useId, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  ChevronDown,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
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
import { CopyTextButton } from '@/components/copy-text-button';
import { TabList, tabPanelId, type TabItem } from '@/components/tab-list';
import { useCopyStatus } from '@/hooks/use-copy-status';
import { useDismissDetailsOnOutsideClick } from '@/hooks/use-dismiss-details-on-outside-click';
import { citeRecord } from '@/lib/cite';
import { getClauseKindLabel, getReproductionTierLabel } from '@/lib/chunks/labels';
import type { PolicyChunkBundle } from '@/lib/chunks/types';
import { smoothScrollBehavior } from '@/lib/scroll';
import { jurisdictionAccent } from '@/lib/jurisdiction-accent';
import { parseSourceUrl } from '@/lib/source-url';
import { AUDIT_CTA_ENABLED, AUDIT_URL } from '@/lib/site-nav';
import { SITE_URL } from '@/lib/site-seo';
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
import { parseStructuredSummary, type StructuredSummarySection } from '@/lib/structured-summary';
import { splitSummaryBlocks } from '@/lib/summary-blocks';
import { cn } from '@/lib/utils';
import { sydneyShortDate } from '@/lib/au-date';

type TabId = 'overview' | 'requirements' | 'clauses' | 'content';

const tabs: Array<TabItem<TabId>> = [
  { id: 'overview', label: 'Overview' },
  { id: 'requirements', label: 'Key requirements' },
  { id: 'clauses', label: 'Clauses & sections' },
  { id: 'content', label: 'Full text' },
];

const POLICY_TAB_STATE_EVENT = 'policy-tabs-state';
const CLAUSE_ARRIVAL_FLASH_MS = 1600;

function parsePolicyTab(params: URLSearchParams): TabId {
  const tab = params.get('tab');
  if (tab === 'requirements' || tab === 'clauses' || tab === 'content') return tab;
  return 'overview';
}

function writePolicyTab(tab: TabId) {
  const url = new URL(window.location.href);
  if (tab === 'overview') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  url.hash = '';
  window.history.replaceState(window.history.state, '', url);
  window.dispatchEvent(new Event(POLICY_TAB_STATE_EVENT));
}

function subscribePolicyTabState(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener('hashchange', onChange);
  window.addEventListener(POLICY_TAB_STATE_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener(POLICY_TAB_STATE_EVENT, onChange);
  };
}

const policyTabStateSnapshot = () => window.location.search + window.location.hash;
const serverPolicyTabStateSnapshot = () => '';

function decodeChunkSlug(hash: string): string | null {
  if (!hash.startsWith('#chunk-')) return null;
  try {
    return decodeURIComponent(hash.slice('#chunk-'.length)) || null;
  } catch {
    return null;
  }
}

function getRequirements(policy: Policy): string[] {
  const contentRequirements = (policy.content ?? '')
    .split(/\n{2,}|\n(?=[A-Z0-9])/)
    .map((item) => item.replace(/^[-•\d.)\s]+/, '').trim())
    .filter((item) => item.length >= 35);

  if (contentRequirements.length > 0) return contentRequirements.slice(0, 6);
  if (policy.aiSummary) return [policy.aiSummary];
  return [policy.description];
}

const INLINE_VERBATIM_CHAR_LIMIT = 8000;

interface VerbatimSection {
  id: string;
  heading: string | null;
  paragraphs: string[];
}

interface VerbatimSourceDocument {
  sections: VerbatimSection[];
  plainText: string;
  charCount: number;
  licenceLabel: string;
}

function assembleVerbatimSource(chunkBundle?: PolicyChunkBundle): VerbatimSourceDocument | null {
  if (!chunkBundle || chunkBundle.reproductionTier !== 'verbatim_full' || chunkBundle.origin !== 'source_document') {
    return null;
  }
  const sections: VerbatimSection[] = [];
  const plainParts: string[] = [];
  let lastHeadingKey = '';

  for (const chunk of chunkBundle.chunks) {
    const rawText = chunk.text?.trim();
    if (!rawText) continue;
    const heading = chunk.headingPath.length > 0 ? chunk.headingPath.join(' › ') : null;
    const showHeading = heading !== null && heading !== lastHeadingKey;
    if (heading !== null) lastHeadingKey = heading;
    const paragraphs = rawText
      .split(/\n{2,}/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (paragraphs.length === 0) continue;
    sections.push({
      id: chunk.id,
      heading: showHeading ? heading : null,
      paragraphs,
    });
    if (showHeading && heading) plainParts.push(heading);
    plainParts.push(...paragraphs);
  }

  if (sections.length === 0) return null;
  const plainText = plainParts.join('\n\n');
  return {
    sections,
    plainText,
    charCount: plainText.length,
    licenceLabel: chunkBundle.licenceLabel,
  };
}

function VerbatimOfficialText({
  document,
  sourceUrl,
  sourceHost,
  reuseTermsUrl,
}: {
  document: VerbatimSourceDocument;
  sourceUrl?: string;
  sourceHost: string | null;
  reuseTermsUrl?: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-[var(--chrome)] px-4 py-3 text-xs text-muted-foreground">
        <p className="min-w-0 leading-5">
          Reproduced verbatim from{' '}
          {sourceUrl ? (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
            >
              {sourceHost ?? 'official source'}
            </a>
          ) : (
            <span className="font-medium text-foreground">{sourceHost ?? 'official source'}</span>
          )}{' '}
          under{' '}
          {reuseTermsUrl ? (
            <a
              href={reuseTermsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary underline underline-offset-4 hover:no-underline"
            >
              {document.licenceLabel}
            </a>
          ) : (
            <span className="font-medium text-foreground">{document.licenceLabel}</span>
          )}
          .
        </p>
        <CopyContentButton text={document.plainText} inline />
      </div>

      <div className="space-y-5 text-[0.9375rem] leading-[1.75] text-foreground">
        {document.sections.map((section) => (
          <div key={section.id} className="space-y-3">
            {section.heading ? (
              <h3 className="pt-1 text-base font-semibold text-foreground">{section.heading}</h3>
            ) : null}
            {section.paragraphs.map((paragraph, idx) => (
              <p key={idx} className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {paragraph}
              </p>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function StatusBadge({ policy }: { policy: Policy }) {
  return <StatusPill status={policy.status} dates={policy.dates} />;
}

function WhatChanged({ before, after }: { before: string; after: string }) {
  const diff = useMemo(() => diffPolicyText(before, after), [before, after]);
  const unchanged = diff.added.length === 0 && diff.removed.length === 0;

  return (
    <section className="mt-6 min-w-0 rounded-lg border border-border p-4 sm:p-5" aria-labelledby="what-changed-heading">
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
    <div className="min-w-0 flex-1 break-words text-[0.9375rem] leading-[1.7] text-foreground [overflow-wrap:anywhere]">
      {splitSummaryBlocks(text).map((block, blockIndex) => (
        <div key={blockIndex} className="space-y-3 [&:not(:first-child)]:mt-4">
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

function SummarySections({ sections }: { sections: StructuredSummarySection[] }) {
  return sections.map((section) => (
    <div key={section.heading} className="mt-6 border-t border-[var(--rule-hair)] pt-5">
      <h3 className="text-sm font-semibold text-foreground">{section.heading}</h3>
      <ul className="mt-3 list-disc space-y-3 pl-5 marker:text-primary">
        {section.items.map((item) => (
          <li key={item.text} className="break-words pl-1 text-[0.9375rem] leading-7 text-foreground">
            {item.label ? <strong className="font-semibold">{item.label} </strong> : null}
            {item.text}
            {item.pinpoint ? (
              <>
                {' '}
                <span className="inline-block max-w-full text-xs text-muted-foreground">{item.pinpoint}</span>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  ));
}

function CopyLinkButton() {
  const { status, copy } = useCopyStatus();
  return (
    <button
      type="button"
      onClick={() => copy(window.location.href)}
      className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] px-3 text-sm font-medium hover:bg-[var(--row-hover)] hover:text-primary"
    >
      {status === 'copied' ? <Check className="h-4 w-4 text-[var(--trust)]" /> : <Link2 className="h-4 w-4" />}
      {status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed' : 'Copy link'}
    </button>
  );
}

export function PolicyDetailTabs({
  policy,
  chunkBundle,
  hasIndexedChunks = false,
  answers,
  progress,
  related,
  courtRequirements = [],
  sourceReuse,
  supersededByPolicy = null,
}: {
  policy: Policy;
  chunkBundle?: PolicyChunkBundle;
  hasIndexedChunks?: boolean;
  answers?: ReactNode;
  progress?: ReactNode;
  related?: ReactNode;
  courtRequirements?: ShownCourtRequirement[];
  sourceReuse?: Extract<SiteReuse, { status: 'stated' }>;
  supersededByPolicy?: { id: string; title: string } | null;
}) {
  const urlState = useSyncExternalStore(
    subscribePolicyTabState,
    policyTabStateSnapshot,
    serverPolicyTabStateSnapshot,
  );
  const activeTab = useMemo(() => {
    const hashIndex = urlState.indexOf('#');
    const slug = hashIndex < 0 ? null : decodeChunkSlug(urlState.slice(hashIndex));
    if (slug !== null) return 'clauses';
    return parsePolicyTab(new URLSearchParams(hashIndex < 0 ? urlState : urlState.slice(0, hashIndex)));
  }, [urlState]);
  const baseId = useId();
  const moreMenuRef = useRef<HTMLDetailsElement>(null);
  const developerMenuRef = useRef<HTMLDetailsElement>(null);
  useDismissDetailsOnOutsideClick(moreMenuRef);
  useDismissDetailsOnOutsideClick(developerMenuRef);
  const [highlightedAnchor, setHighlightedAnchor] = useState<string | null>(null);
  const [pendingDeepLinkSlug, setPendingDeepLinkSlug] = useState<string | null>(null);
  const [flashAnchor, setFlashAnchor] = useState<string | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const [hydratedBundle, setHydratedBundle] = useState<PolicyChunkBundle | null>(null);
  const resolvedChunkBundle =
    hydratedBundle?.policyId === policy.id ? hydratedBundle : chunkBundle;
  const requirements = useMemo(() => getRequirements(policy), [policy]);
  const summarySections = useMemo(() => parseStructuredSummary(policy.content), [policy.content]);
  const verbatimSource = useMemo(() => assembleVerbatimSource(resolvedChunkBundle), [resolvedChunkBundle]);
  const showInlineVerbatim =
    verbatimSource !== null && verbatimSource.charCount <= INLINE_VERBATIM_CHAR_LIMIT;
  const baseCitation = useMemo(() => citeRecord(policy).citation, [policy]);
  const primaryDate = getPrimaryPolicyDate(policy);
  const instrumentDates = policy.dates.filter((date) => !isDeadlineDateType(date.type));
  const deadlineDates = policy.dates.filter((date) => isDeadlineDateType(date.type));
  const sourceHost = policy.sourceUrl
    ? parseSourceUrl(policy.sourceUrl).hostname.replace(/^www\./, '')
    : null;
  const priorBody = retainedPriorBody(policyPriorBodies, policy.id);
  const auditPackHref =
    policy.type === 'practice_note'
      ? `${AUDIT_URL}/pack?pack=court&policies=${encodeURIComponent(policy.id)}`
      : `${AUDIT_URL}/pack?policies=${encodeURIComponent(policy.id)}`;

  useEffect(() => {
    if (!hasIndexedChunks || chunkBundle?.origin === 'source_document') return;
    if (typeof fetch !== 'function') return;
    const controller = new AbortController();
    fetch(`/api/policies/${encodeURIComponent(policy.id)}/chunks?format=json`, {
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { success?: boolean; data?: PolicyChunkBundle } | null) => {
        if (!controller.signal.aborted && payload?.success && payload.data && payload.data.chunkCount > 0) {
          setHydratedBundle(payload.data);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [chunkBundle?.origin, hasIndexedChunks, policy.id]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const activateFromHash = () => {
      const slug = decodeChunkSlug(window.location.hash);
      if (slug === null) return;
      setHighlightedAnchor(slug);
      setPendingDeepLinkSlug(slug);
    };
    activateFromHash();
    window.addEventListener('hashchange', activateFromHash);
    return () => window.removeEventListener('hashchange', activateFromHash);
  }, []);

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    },
    [],
  );

  const deepLinkActivatedSlug = useRef<string | null>(null);
  const deepLinkTargetPresent =
    pendingDeepLinkSlug !== null &&
    highlightedAnchor === pendingDeepLinkSlug &&
    (resolvedChunkBundle?.chunks ?? []).some((chunk) => chunk.anchorSlug === pendingDeepLinkSlug);

  useEffect(() => {
    if (!deepLinkTargetPresent || pendingDeepLinkSlug === null) return;
    if (deepLinkActivatedSlug.current === pendingDeepLinkSlug) return;
    const target = document.getElementById(`chunk-${pendingDeepLinkSlug}`);
    if (!target) return;
    const frame = window.requestAnimationFrame(() => {
      if (deepLinkActivatedSlug.current === pendingDeepLinkSlug) return;
      deepLinkActivatedSlug.current = pendingDeepLinkSlug;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ behavior: smoothScrollBehavior(), block: 'start' });
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      setFlashAnchor(pendingDeepLinkSlug);
      flashTimerRef.current = window.setTimeout(
        () => setFlashAnchor(null),
        CLAUSE_ARRIVAL_FLASH_MS,
      );
    });
    return () => window.cancelAnimationFrame(frame);
  }, [deepLinkTargetPresent, pendingDeepLinkSlug, resolvedChunkBundle]);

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
        <div
          role="status"
          className="border-b border-border bg-[var(--status-proposed-bg)] px-4 py-2.5 text-compact text-[var(--status-proposed)] sm:px-5"
        >
          {policy.status === 'superseded' ? (
            supersededByPolicy ? (
              <>
                This instrument has been superseded by{' '}
                <Link
                  href={`/policies/${encodeURIComponent(supersededByPolicy.id)}`}
                  className="font-medium underline underline-offset-4 hover:no-underline"
                >
                  {supersededByPolicy.title}
                </Link>{' '}
                and is retained for the historical record.
              </>
            ) : (
              'This instrument has been superseded and is retained for the historical record.'
            )
          ) : (
            'This consultation or proposal is closed and no longer active.'
          )}
        </div>
      ) : null}

      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 px-4 py-7 sm:px-5 lg:px-10 lg:py-9">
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

          <h1 className="article-title mt-3">
            {policy.title}
          </h1>
          <p className="mt-3 text-base leading-7 text-muted-foreground">
            {policy.description}
          </p>

          {answers}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {policy.sourceUrl ? (
              <a
                href={policy.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-2 rounded-md bg-primary px-3 text-compact font-medium text-primary-foreground transition-opacity hover:opacity-90 pointer-coarse:min-h-11"
              >
                <ExternalLink className="h-4 w-4" />
                View official source
              </a>
            ) : null}
            <FollowControl follow={{ kind: 'policy', id: policy.id }} label={policy.title} short />
            {AUDIT_CTA_ENABLED ? (
              <a
                href={auditPackHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-compact font-medium text-foreground transition-colors hover:bg-[var(--row-hover)] hover:text-primary pointer-coarse:min-h-11"
              >
                Track in Policai Audit
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            ) : null}
            <details
              ref={moreMenuRef}
              className="relative"
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }}
            >
              <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-md border border-border bg-background px-3 text-compact font-medium text-foreground transition-colors hover:bg-[var(--row-hover)] pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
                More
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </summary>
              <div className="absolute left-0 top-full z-20 mt-1.5 flex min-w-56 flex-col rounded-lg border border-border bg-popover p-1 shadow-[var(--shadow-lift)] sm:left-auto sm:right-0">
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
                <details className="mt-1 border-t border-[var(--rule-hair)] pt-1">
                  <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-[var(--radius-control)] px-3 text-xs font-medium text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground [&::-webkit-details-marker]:hidden">
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Developer &amp; RAG exports
                    </span>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </summary>
                  <div className="flex flex-col pb-1 pl-2">
                    <a
                      href={`/api/policies/${encodeURIComponent(policy.id)}/chunks?format=json`}
                      className="inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] px-3 text-xs font-medium text-muted-foreground hover:bg-[var(--row-hover)] hover:text-primary"
                    >
                      Clauses (JSON)
                    </a>
                    <a
                      href={`/api/policies/${encodeURIComponent(policy.id)}/chunks?format=jsonl`}
                      className="inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] px-3 text-xs font-medium text-muted-foreground hover:bg-[var(--row-hover)] hover:text-primary"
                    >
                      JSONL
                    </a>
                    <a
                      href="/api/chunks/manifest"
                      className="inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] px-3 text-xs font-medium text-muted-foreground hover:bg-[var(--row-hover)] hover:text-primary"
                    >
                      Chunk manifest
                    </a>
                    <a
                      href="/llms.txt"
                      className="inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] px-3 text-xs font-medium text-muted-foreground hover:bg-[var(--row-hover)] hover:text-primary"
                    >
                      /llms.txt
                    </a>
                  </div>
                </details>
              </div>
            </details>
          </div>

          {priorBody !== null ? <WhatChanged before={priorBody} after={policy.content} /> : null}

          {progress}

          <div className="no-scrollbar mt-6 overflow-x-auto border-b border-border">
            <TabList
              baseId={baseId}
              ariaLabel="Policy sections"
              items={tabs}
              activeId={activeTab}
              onSelect={writePolicyTab}
              className="flex min-w-max gap-6"
              itemClassName={(selected) =>
                cn(
                  '-mb-px min-h-12 border-b-2 px-1 text-sm font-medium transition-colors',
                  selected
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )
              }
              renderCount={(item) =>
                item.id === 'clauses' && resolvedChunkBundle && resolvedChunkBundle.chunkCount > 0 ? (
                  <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-micro font-medium text-muted-foreground tabular">
                    {resolvedChunkBundle.chunkCount}
                  </span>
                ) : null
              }
            />
          </div>

          {activeTab === 'overview' ? (
            <div
              className="py-6"
              id={tabPanelId(baseId, activeTab)}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${activeTab}`}
            >
              {showInlineVerbatim ? (
                <section aria-labelledby="official-source-text-heading" className="min-w-0">
                  <h2 id="official-source-text-heading" className="section-title mb-3">
                    Official source text
                  </h2>
                  <VerbatimOfficialText
                    document={verbatimSource}
                    sourceUrl={policy.sourceUrl}
                    sourceHost={sourceHost}
                    reuseTermsUrl={sourceReuse?.termsUrl}
                  />
                </section>
              ) : null}

              {!showInlineVerbatim && verbatimSource ? (
                <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-[var(--chrome)] px-4 py-3 text-sm">
                  <p className="text-foreground">
                    Full official source text is reproduced verbatim under{' '}
                    <span className="font-medium">{verbatimSource.licenceLabel}</span>.
                  </p>
                  <button
                    type="button"
                    onClick={() => writePolicyTab('content')}
                    className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                  >
                    Read full text <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              ) : null}

              {summarySections ? (
                <section className={showInlineVerbatim ? 'mt-8' : undefined} aria-labelledby="editorial-summary-heading">
                  <p className="label-caps text-muted-foreground">Machine-assisted, checked by an editor</p>
                  <h2 id="editorial-summary-heading" className="section-title mt-1.5">Editorial summary</h2>
                  {policy.aiSummary && !summaryRepeatsDescription(policy) ? (
                    <p className="mt-3 text-[1.0625rem] leading-8 text-foreground">{policy.aiSummary}</p>
                  ) : null}
                  <SummarySections sections={summarySections} />
                  {courtRequirements.length > 0 ? (
                    <button type="button" onClick={() => writePolicyTab('requirements')} className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline">
                      View all requirements <ArrowRight className="h-4 w-4" />
                    </button>
                  ) : null}
                </section>
              ) : (
                <>
                  {policy.aiSummary && !summaryRepeatsDescription(policy) ? (
                    <section
                      className={cn(
                        'rounded-lg border border-border bg-[var(--chrome)] p-4 sm:p-5',
                        showInlineVerbatim ? 'mt-8' : undefined,
                      )}
                    >
                      <p className="label-caps text-muted-foreground">Machine-assisted editorial summary</p>
                      <h2 className="section-title mt-1.5">What this means</h2>
                      <p className="mt-2 text-[0.9375rem] leading-7 text-foreground/90">{policy.aiSummary}</p>
                    </section>
                  ) : null}

                  <div
                    className={cn(
                      'min-w-0',
                      showInlineVerbatim || (policy.aiSummary && !summaryRepeatsDescription(policy)) ? 'mt-8' : 'mt-1',
                    )}
                  >
                    <h2 className="section-title">Editorial summary</h2>
                    <ol className="mt-3 divide-y divide-[var(--rule-hair)] border-y border-[var(--rule-hair)]">
                      {requirements.slice(0, 3).map((requirement, index) => (
                        <li key={`${requirement.slice(0, 30)}-${index}`} className="flex gap-3.5 py-4 sm:gap-4 sm:py-5">
                          <span className="w-6 shrink-0 pt-1 text-xs font-medium text-primary tabular">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <SummaryText text={requirement} />
                        </li>
                      ))}
                    </ol>
                    {courtRequirements.length > 0 || requirements.length > 3 ? (
                      <button type="button" onClick={() => writePolicyTab('requirements')} className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline">
                        View all requirements <ArrowRight className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </>
              )}
            </div>
          ) : null}

          {activeTab === 'requirements' ? (
            <div
              className="py-6"
              id={tabPanelId(baseId, activeTab)}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${activeTab}`}
            >
              <CourtRequirementsList title={policy.title} requirements={courtRequirements} />
              <h2 className="section-title">Editorial summary</h2>
              {summarySections ? (
                <SummarySections sections={summarySections} />
              ) : (
                <ol className="mt-4 divide-y divide-[var(--rule-hair)] border-y border-[var(--rule-hair)]">
                  {requirements.map((requirement, index) => (
                    <li key={`${requirement.slice(0, 30)}-${index}`} className="flex gap-3.5 py-4 sm:gap-4 sm:py-5">
                      <span className="w-6 shrink-0 pt-1 text-xs font-medium text-primary tabular">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <SummaryText text={requirement} />
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : null}

          {activeTab === 'clauses' ? (
            <div
              className="py-6"
              id={tabPanelId(baseId, activeTab)}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${activeTab}`}
            >
              {resolvedChunkBundle && resolvedChunkBundle.chunks.length > 0 ? (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-[var(--chrome)] px-4 py-3 text-xs text-muted-foreground">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">
                        {resolvedChunkBundle.chunkCount} {resolvedChunkBundle.chunkCount === 1 ? 'indexed clause' : 'indexed clauses'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="rounded border border-border bg-background px-1.5 py-0.5 font-medium text-foreground">
                        {resolvedChunkBundle.origin === 'verified_clauses'
                          ? 'Verified source clauses'
                          : 'Official source sections'}
                      </span>
                      <span className="rounded border border-border bg-background px-1.5 py-0.5 font-medium text-foreground">
                        {getReproductionTierLabel(resolvedChunkBundle.reproductionTier)}
                      </span>
                      <span>{resolvedChunkBundle.licenceLabel}</span>
                    </div>
                    <details ref={developerMenuRef} className="relative">
                      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded border border-border bg-background px-2 py-1 font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                        <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Developer / RAG
                        <ChevronDown className="h-3 w-3" aria-hidden="true" />
                      </summary>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <a
                          href={`/api/policies/${encodeURIComponent(policy.id)}/chunks?format=json`}
                          className="font-medium text-primary hover:underline"
                        >
                          JSON
                        </a>
                        <span aria-hidden="true">·</span>
                        <a
                          href={`/api/policies/${encodeURIComponent(policy.id)}/chunks?format=jsonl`}
                          className="font-medium text-primary hover:underline"
                        >
                          JSONL
                        </a>
                        <span aria-hidden="true">·</span>
                        <a
                          href={`/api/policies/${encodeURIComponent(policy.id)}/chunks?format=md`}
                          className="font-medium text-primary hover:underline"
                        >
                          Markdown
                        </a>
                        <span aria-hidden="true">·</span>
                        <a
                          href="/api/chunks/manifest"
                          className="font-medium text-primary hover:underline"
                        >
                          Chunk manifest
                        </a>
                        <span aria-hidden="true">·</span>
                        <a
                          href="/llms.txt"
                          className="font-medium text-primary hover:underline"
                        >
                          /llms.txt
                        </a>
                      </div>
                    </details>
                  </div>

                  {resolvedChunkBundle.chunks.length > 1 ? (
                    <nav aria-label="Instrument outline" className="rounded-lg border border-border p-4">
                      <h2 className="label-caps text-muted-foreground">Section outline</h2>
                      <ol className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {resolvedChunkBundle.chunks.map((chunk) => (
                          <li key={chunk.id}>
                            <a
                              href={`#chunk-${encodeURIComponent(chunk.anchorSlug)}`}
                              onClick={() => setHighlightedAnchor(chunk.anchorSlug)}
                              className="inline-flex min-h-8 items-center gap-2 text-xs text-foreground hover:text-primary hover:underline"
                            >
                              <span className="font-mono text-micro text-muted-foreground tabular">
                                {String(chunk.sequence).padStart(2, '0')}
                              </span>
                              <span className="truncate font-medium">{chunk.locator}</span>
                              <span className="shrink-0 text-micro text-muted-foreground">
                                ({getClauseKindLabel(chunk.clauseKind)})
                              </span>
                            </a>
                          </li>
                        ))}
                      </ol>
                    </nav>
                  ) : null}

                  <ol className="divide-y divide-[var(--rule-hair)] border-y border-[var(--rule-hair)]">
                    {resolvedChunkBundle.chunks.map((chunk) => {
                      const pinpointCitation = `${baseCitation}, ${chunk.locator}`;
                      const deepLinkUrl = `${SITE_URL}/policies/${policy.id}#chunk-${encodeURIComponent(chunk.anchorSlug)}`;
                      const isTargeted = highlightedAnchor === chunk.anchorSlug;
                      const bodyText =
                        chunk.reproductionTier === 'verbatim_full' && chunk.text
                          ? chunk.text
                          : chunk.excerpt;
                      return (
                        <li
                          key={chunk.id}
                          id={`chunk-${chunk.anchorSlug}`}
                          tabIndex={-1}
                          className={cn(
                            'scroll-mt-20 border-l-[3px] py-5 transition-colors',
                            isTargeted
                              ? 'rounded-md border-l-primary bg-[var(--row-hover)]/70 px-3'
                              : 'border-l-transparent',
                            flashAnchor === chunk.anchorSlug && 'clause-arrival-flash',
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono text-micro text-muted-foreground tabular">
                                {String(chunk.sequence).padStart(2, '0')}
                              </span>
                              <h3 className="font-semibold text-foreground">{chunk.locator}</h3>
                              <span className="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-micro font-medium text-foreground">
                                {getClauseKindLabel(chunk.clauseKind)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className="font-mono text-micro text-muted-foreground"
                                title={`Chunk SHA-256: ${chunk.chunkHash}`}
                              >
                                sha256:{chunk.chunkHash.slice(0, 10)}
                              </span>
                              <CopyTextButton
                                text={deepLinkUrl}
                                label={`Copy link to ${chunk.locator}`}
                              />
                              <CopyTextButton
                                text={pinpointCitation}
                                label={`Copy AGLC4 citation for ${chunk.locator}`}
                              />
                            </div>
                          </div>

                          {chunk.headingPath.length > 0 ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {chunk.headingPath.join(' › ')}
                            </p>
                          ) : null}

                          <div className="mt-3 whitespace-pre-wrap break-words text-[0.9375rem] leading-7 text-foreground/90 [overflow-wrap:anywhere]">
                            {bodyText}
                          </div>

                          {chunk.reproductionTier === 'pinpoint_excerpt' ? (
                            <p className="mt-2.5 text-xs text-muted-foreground">
                              Bounded pinpoint excerpt ({chunk.licenceLabel}).{' '}
                              {chunk.sourceUrl ? (
                                <a
                                  href={chunk.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-medium text-primary underline underline-offset-4 hover:no-underline"
                                >
                                  Read the full clause at the official source
                                </a>
                              ) : null}
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ) : (
                <EmptyState
                  icon={FileText}
                  title="Clause-level indexing unavailable"
                  description={
                    resolvedChunkBundle?.licenceLabel.toLowerCase().includes('refuses')
                      ? `${sourceHost ?? 'The publisher'} refuses automated retrieval by Policai/1.0, so official source sections are not indexed here. Read Policai's editorial summary under Overview or open the official source directly.`
                      : 'Official source sections have not been indexed for this instrument yet. Read Policai\'s editorial summary under Overview or open the official source directly.'
                  }
                />
              )}
            </div>
          ) : null}

          {activeTab === 'content' ? (
            <div
              className="py-6"
              id={tabPanelId(baseId, activeTab)}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${activeTab}`}
            >
              {verbatimSource ? (
                <VerbatimOfficialText
                  document={verbatimSource}
                  sourceUrl={policy.sourceUrl}
                  sourceHost={sourceHost}
                  reuseTermsUrl={sourceReuse?.termsUrl}
                />
              ) : policy.content ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-[var(--chrome)] px-4 py-3 text-xs text-muted-foreground">
                    <p className="min-w-0 leading-5">
                      Policai editorial summary — full source text is not reproduced under the
                      publisher’s reuse terms.{' '}
                      {policy.sourceUrl ? (
                        <a
                          href={policy.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-primary underline underline-offset-4 hover:no-underline"
                        >
                          Read the official source
                        </a>
                      ) : null}
                    </p>
                    <CopyContentButton text={policy.content} inline />
                  </div>
                  {summarySections ? (
                    <SummarySections sections={summarySections} />
                  ) : (
                    <div className="whitespace-pre-wrap break-words text-[0.9375rem] leading-7 text-foreground/90 [overflow-wrap:anywhere]">{policy.content}</div>
                  )}
                </div>
              ) : (
                <EmptyState icon={FileText} title="No full text available" description="Detailed policy content has not been added yet." />
              )}
            </div>
          ) : null}

          {related}
        </div>

        <aside className="border-t border-border xl:border-l xl:border-t-0">
          <section className="p-5 xl:sticky xl:top-12">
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

function CopyContentButton({ text, inline = false }: { text: string; inline?: boolean }) {
  const { status, copy } = useCopyStatus();
  return (
    <button
      type="button"
      onClick={() => copy(text)}
      className={cn(
        'inline-flex items-center gap-2 rounded-[var(--radius-control)] border border-border bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-[var(--rule)] hover:text-foreground',
        inline ? 'min-h-8 shrink-0' : 'float-right ml-4 min-h-10',
      )}
    >
      {status === 'copied' ? <Check className="h-4 w-4 text-[var(--trust)]" /> : <Copy className="h-4 w-4" />}
      {status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed' : 'Copy text'}
    </button>
  );
}
