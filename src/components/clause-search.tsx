'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ExternalLink, FileSearch, RotateCcw, Search } from 'lucide-react';
import { CopyTextButton } from '@/components/copy-text-button';
import { CopyViewLinkButton } from '@/components/copy-view-link-button';
import { EmptyState } from '@/components/ui/empty-state';
import { useSearchShortcut } from '@/hooks/use-search-shortcut';
import { getClauseKindLabel, getReproductionTierLabel } from '@/lib/chunks/labels';
import type { ClauseSearchHit, ClauseSearchResponse } from '@/lib/chunks/search';
import { CLAUSE_KINDS, type ClauseKind } from '@/lib/chunks/types';
import { jurisdictionAccent } from '@/lib/jurisdiction-accent';
import { LEGAL_FORCES } from '@/lib/rule-finder/scope';
import { A2J_URL, AUDIT_CTA_ENABLED, AUDIT_URL } from '@/lib/site-nav';
import { cn } from '@/lib/utils';
import {
  getJurisdictionName,
  getPolicyTypeName,
  JURISDICTIONS,
  POLICY_TYPES,
  type Jurisdiction,
  type PolicyType,
} from '@/types';

const STARTER_QUERIES = [
  'generative AI in affidavits',
  'automated decision making Privacy Act',
  'high-risk AI guardrails',
  'AI transparency statement',
] as const;

interface SearchFilters {
  jurisdiction: string;
  policyType: string;
  legalForce: string;
  clauseKind: string;
}

const EMPTY_FILTERS: SearchFilters = {
  jurisdiction: '',
  policyType: '',
  legalForce: '',
  clauseKind: '',
};

const LEGAL_FORCE_KEYS = new Set<string>(LEGAL_FORCES.map((force) => force.key));

const SEARCH_FILTER_KEYS: (keyof SearchFilters)[] = [
  'jurisdiction',
  'legalForce',
  'clauseKind',
  'policyType',
];

const RECOVERY_LABELS: Record<keyof SearchFilters, string> = {
  jurisdiction: 'Show all jurisdictions',
  legalForce: 'Show all legal force',
  clauseKind: 'Show all clause kinds',
  policyType: 'Show all instrument types',
};

function parseFilters(params: URLSearchParams): SearchFilters {
  const jurisdiction = params.get('jurisdiction') ?? '';
  const policyType = params.get('type') ?? '';
  const legalForce = params.get('legalForce') ?? '';
  const clauseKind = params.get('clauseKind') ?? '';
  return {
    jurisdiction: JURISDICTIONS.some((value) => value === jurisdiction) ? jurisdiction : '',
    policyType: POLICY_TYPES.some((value) => value === policyType) ? policyType : '',
    legalForce: LEGAL_FORCE_KEYS.has(legalForce) ? legalForce : '',
    clauseKind: CLAUSE_KINDS.some((value) => value === clauseKind) ? clauseKind : '',
  };
}

function formatLegalForceLabel(value: string | null): string | null {
  if (!value) return null;
  const matched = LEGAL_FORCES.find((item) => item.key === value);
  return matched ? matched.label : value;
}

function formatClauseKindLabel(value: string): string {
  return CLAUSE_KINDS.includes(value as ClauseKind)
    ? getClauseKindLabel(value as ClauseKind)
    : value;
}

function buildSearchParams(query: string, filters: SearchFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  if (filters.jurisdiction) params.set('jurisdiction', filters.jurisdiction);
  if (filters.policyType) params.set('type', filters.policyType);
  if (filters.legalForce) params.set('legalForce', filters.legalForce);
  if (filters.clauseKind) params.set('clauseKind', filters.clauseKind);
  return params;
}

function writeSearchUrl(query: string, filters: SearchFilters) {
  const params = buildSearchParams(query, filters);
  const search = params.toString();
  window.history.replaceState(
    window.history.state,
    '',
    search ? `/search?${search}` : '/search',
  );
}

export function ClauseSearch({
  indexedPolicyCount,
  manifestPolicyCount,
}: {
  indexedPolicyCount: number;
  manifestPolicyCount: number;
}) {
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<SearchFilters>(EMPTY_FILTERS);
  const [response, setResponse] = useState<ClauseSearchResponse | null>(null);
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(inputRef);

  const runSearch = useCallback(
    async (nextQuery: string, nextFilters: SearchFilters, syncUrl = true) => {
      const trimmed = nextQuery.trim();
      if (!trimmed) {
        abortRef.current?.abort();
        setResponse(null);
        setSubmittedQuery('');
        setError(null);
        setLoading(false);
        if (syncUrl && typeof window !== 'undefined') {
          writeSearchUrl('', nextFilters);
        }
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      setSubmittedQuery(trimmed);

      const params = buildSearchParams(trimmed, nextFilters);
      if (syncUrl && typeof window !== 'undefined') {
        writeSearchUrl(trimmed, nextFilters);
      }

      try {
        const res = await fetch(`/api/search/clauses?${params.toString()}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        const payload = (await res.json()) as {
          success?: boolean;
          mode?: 'hybrid' | 'lexical';
          total?: number;
          data?: ClauseSearchHit[];
          error?: string;
        };
        if (!res.ok || payload.success === false) {
          throw new Error(payload.error || 'Clause search failed.');
        }
        setResponse({
          mode: payload.mode === 'hybrid' ? 'hybrid' : 'lexical',
          total: payload.total ?? payload.data?.length ?? 0,
          results: payload.data ?? [],
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Clause search failed.');
        setResponse(null);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const urlQuery = params.get('q') ?? '';
      const urlFilters = parseFilters(params);
      setQuery(urlQuery);
      setFilters(urlFilters);
      if (urlQuery.trim()) {
        void runSearch(urlQuery, urlFilters, false);
      } else {
        abortRef.current?.abort();
        setResponse(null);
        setSubmittedQuery('');
        setError(null);
        setLoading(false);
        inputRef.current?.focus();
      }
    };
    const params = new URLSearchParams(window.location.search);
    const initialQuery = (params.get('q') ?? '').trim();
    const initialFilters = parseFilters(params);
    const hasInitial = Boolean(
      initialQuery ||
        initialFilters.jurisdiction ||
        initialFilters.policyType ||
        initialFilters.legalForce ||
        initialFilters.clauseKind,
    );
    const frame = hasInitial ? window.requestAnimationFrame(syncFromUrl) : 0;
    window.addEventListener('popstate', syncFromUrl);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('popstate', syncFromUrl);
      abortRef.current?.abort();
    };
  }, [runSearch]);

  const hasActiveFilters = Boolean(
    filters.jurisdiction || filters.policyType || filters.legalForce || filters.clauseKind,
  );
  const stagedFilterLabels = [
    filters.jurisdiction ? `Jurisdiction: ${getJurisdictionName(filters.jurisdiction)}` : null,
    filters.legalForce ? `Legal force: ${formatLegalForceLabel(filters.legalForce)}` : null,
    filters.clauseKind ? `Clause kind: ${formatClauseKindLabel(filters.clauseKind)}` : null,
    filters.policyType ? `Instrument type: ${getPolicyTypeName(filters.policyType)}` : null,
  ].filter((label): label is string => Boolean(label));
  const uniquePolicyIds = response
    ? [...new Set(response.results.map((hit) => hit.policyId))]
    : [];
  const auditPackHref =
    uniquePolicyIds.length > 0
      ? `${AUDIT_URL}/pack?policies=${uniquePolicyIds.map(encodeURIComponent).join(',')}`
      : null;
  const a2jSearchHref = submittedQuery
    ? `${A2J_URL}/?q=${encodeURIComponent(submittedQuery)}#radar-feed`
    : null;

  const handleFilterChange = (key: keyof SearchFilters, value: string) => {
    const nextFilters = { ...filters, [key]: value };
    setFilters(nextFilters);
    if (query.trim()) {
      void runSearch(query, nextFilters);
    } else if (typeof window !== 'undefined') {
      writeSearchUrl('', nextFilters);
    }
  };

  const handleReset = () => {
    setQuery('');
    setFilters(EMPTY_FILTERS);
    void runSearch('', EMPTY_FILTERS);
  };

  const handleRecover = (key: keyof SearchFilters) => {
    const nextFilters = { ...filters, [key]: '' };
    setFilters(nextFilters);
    void runSearch(submittedQuery, nextFilters);
    document.getElementById('clause-results')?.focus({ preventScroll: true });
  };

  return (
    <div className="min-w-0">
      <section className="border-b border-border bg-[var(--chrome)] px-4 py-5 sm:px-5" aria-label="Search clauses">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void runSearch(query, filters);
          }}
          className="flex flex-col gap-3 sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            />
            <label htmlFor="clause-search-input" className="sr-only">
              Search Australian AI clauses and requirements
            </label>
            <input
              id="clause-search-input"
              ref={inputRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search obligations, prohibitions, practice notes, or section headings..."
              maxLength={300}
              className="h-12 w-full rounded-md border border-border bg-background pl-9 pr-3 text-sm text-ellipsis sm:h-11 text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60 max-sm:flex-1"
            >
              {loading ? 'Searching...' : 'Search clauses'}
            </button>
            {(query || hasActiveFilters) ? (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-[var(--row-hover)] hover:text-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset
              </button>
            ) : null}
            {submittedQuery || hasActiveFilters ? (
              <CopyViewLinkButton className="min-h-11 border border-border bg-background px-3 text-sm text-muted-foreground hover:text-foreground" />
            ) : null}
          </div>
        </form>

        <button
          type="button"
          aria-expanded={filtersOpen}
          aria-controls="clause-filters"
          onClick={() => setFiltersOpen((open) => !open)}
          className="mt-3 flex min-h-11 w-full items-center justify-between rounded-md border border-border bg-background px-3 text-sm font-medium sm:hidden"
        >
          <span>
            Filters{stagedFilterLabels.length ? ` (${stagedFilterLabels.length})` : ''}
          </span>
          <ChevronDown aria-hidden="true" className={cn('h-4 w-4 transition-transform', filtersOpen && 'rotate-180')} />
        </button>
        <div
          id="clause-filters"
          className={cn('mt-3 grid grid-cols-1 gap-2 max-sm:gap-3 sm:grid-cols-2 lg:grid-cols-4', !filtersOpen && 'max-sm:hidden')}
        >
          <label className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">Jurisdiction</span>
            <select
              aria-label="Filter by jurisdiction"
              value={filters.jurisdiction}
              onChange={(event) => handleFilterChange('jurisdiction', event.target.value)}
              className="min-h-10 rounded-md max-sm:min-h-11 border border-border bg-background px-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">All jurisdictions</option>
              {JURISDICTIONS.map((jurisdiction) => (
                <option key={jurisdiction} value={jurisdiction}>
                  {getJurisdictionName(jurisdiction as Jurisdiction)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">Legal force</span>
            <select
              aria-label="Filter by legal force"
              value={filters.legalForce}
              onChange={(event) => handleFilterChange('legalForce', event.target.value)}
              className="min-h-10 rounded-md max-sm:min-h-11 border border-border bg-background px-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">All legal force</option>
              {LEGAL_FORCES.map((force) => (
                <option key={force.key} value={force.key}>
                  {force.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">Clause kind</span>
            <select
              aria-label="Filter by clause kind"
              value={filters.clauseKind}
              onChange={(event) => handleFilterChange('clauseKind', event.target.value)}
              className="min-h-10 rounded-md max-sm:min-h-11 border border-border bg-background px-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">All clause kinds</option>
              {CLAUSE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {getClauseKindLabel(kind as ClauseKind)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">Instrument type</span>
            <select
              aria-label="Filter by instrument type"
              value={filters.policyType}
              onChange={(event) => handleFilterChange('policyType', event.target.value)}
              className="min-h-10 rounded-md max-sm:min-h-11 border border-border bg-background px-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">All instrument types</option>
              {POLICY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {getPolicyTypeName(type as PolicyType)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 max-sm:mt-4 text-xs text-muted-foreground">
          <span className="label-caps">Try</span>
          {STARTER_QUERIES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => {
                setQuery(example);
                void runSearch(example, filters);
              }}
              className="inline-flex min-h-8 items-center rounded-full border border-border bg-background px-3 pointer-coarse:min-h-10 text-xs font-medium text-foreground transition-colors hover:border-primary hover:text-primary"
            >
              {example}
            </button>
          ))}
        </div>
      </section>

      {hasActiveFilters && !submittedQuery && !loading ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--rule-hair)] bg-[var(--chrome)]/50 px-4 py-2.5 text-xs text-muted-foreground sm:px-5"
        >
          <span className="font-medium text-foreground">
            Enter a search term to search with the selected filters:
          </span>
          {stagedFilterLabels.map((label) => (
            <span
              key={label}
              className="rounded border border-border bg-background px-1.5 py-0.5 font-medium text-foreground"
            >
              {label}
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule-hair)] px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
        <p id="clause-results" tabIndex={-1} aria-live="polite">
          {loading
            ? `Searching clauses for "${submittedQuery}"...`
            : response
              ? `${response.total} matching ${response.total === 1 ? 'clause' : 'clauses'} for "${submittedQuery}"`
              : `${indexedPolicyCount} public register instruments searchable at clause level${manifestPolicyCount > 0 ? ` (${manifestPolicyCount} with deep full-document chunks)` : ''}.`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {AUDIT_CTA_ENABLED && auditPackHref ? (
            <a
              href={auditPackHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-7 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-primary transition-colors hover:bg-[var(--row-hover)] pointer-coarse:min-h-11"
            >
              {uniquePolicyIds.length === 1
                ? 'Freeze this 1 instrument in an Audit Pack'
                : `Freeze these ${uniquePolicyIds.length} instruments in an Audit Pack`}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : null}
          {response ? (
            <span className="inline-flex items-center rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-micro uppercase tracking-wider text-foreground">
              {response.mode === 'hybrid' ? 'Hybrid semantic + lexical' : 'Pinpoint lexical'}
            </span>
          ) : null}
          <span>Primary-source references only, not legal advice.</span>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="m-4 rounded-md border border-[var(--status-repealed)]/30 bg-[var(--status-repealed-bg)] px-4 py-3 text-sm text-[var(--status-repealed)] sm:m-5"
        >
          {error}
        </div>
      ) : null}

      {!submittedQuery && !loading ? (
        <div className="px-4 py-8 sm:px-5">
          <div className="max-w-3xl space-y-3 text-sm leading-6 text-muted-foreground">
            <h2 className="section-title text-foreground">Pinpoint retrieval across the Australian AI register</h2>
            <p>
              Search verified Australian court practice notes, federal and state frameworks, legislation, and
              guidance at the clause and section level. Every hit carries a copyable AGLC4 pinpoint citation,
              SHA-256 provenance hash, and direct link to the instrument outline and official source.
            </p>
            <p>
              Instruments published under open Creative Commons licences display full verbatim clause text.
              Restricted or unmapped sources return bounded pinpoint excerpts with a link to the official
              publisher.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              <a
                href="/api/chunks/manifest"
                className="font-medium text-primary underline underline-offset-4 hover:no-underline"
              >
                Chunk manifest (JSON)
              </a>
              <span aria-hidden="true">·</span>
              <a
                href="/llms.txt"
                className="font-medium text-primary underline underline-offset-4 hover:no-underline"
              >
                Agent discovery (/llms.txt)
              </a>
            </div>
          </div>
        </div>
      ) : null}

      {submittedQuery && !loading && response && response.results.length === 0 ? (
        <div className="space-y-4 px-4 py-8 sm:px-5">
          <EmptyState
            icon={FileSearch}
            title="No matching clauses"
            description="Try broader wording or clear one of the jurisdiction, legal force, or clause kind filters."
          />
          {hasActiveFilters ? (
            <div
              role="group"
              aria-label="Recover clauses by removing a filter"
              className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-2"
            >
              {SEARCH_FILTER_KEYS.filter((key) => filters[key]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleRecover(key)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary/35 bg-secondary px-3 text-xs font-medium text-primary transition-colors duration-[var(--dur-fast)] hover:border-primary pointer-coarse:min-h-11"
                >
                  {RECOVERY_LABELS[key]}
                </button>
              ))}
            </div>
          ) : null}
          {a2jSearchHref ? (
            <div className="mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-[var(--chrome)]/50 px-4 py-3 text-xs text-muted-foreground">
              <p className="min-w-0 leading-5">
                Looking for legal aid, pro bono, or access-to-justice developments for “{submittedQuery}”?
              </p>
              <a
                href={a2jSearchHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
              >
                Search Policai A2J
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          ) : null}
        </div>
      ) : null}

      {response && response.results.length > 0 ? (
        <ol className="divide-y divide-[var(--rule-hair)] border-b border-[var(--rule-hair)]">
          {response.results.map((hit) => {
            const accent = jurisdictionAccent(hit.jurisdiction as Jurisdiction);
            const forceLabel = formatLegalForceLabel(hit.legalForce);
            const outlineHref = `/policies/${encodeURIComponent(hit.policyId)}#chunk-${encodeURIComponent(hit.anchorSlug)}`;
            const bodyText =
              hit.reproductionTier === 'verbatim_full' && hit.text ? hit.text : hit.excerpt;
            return (
              <li
                key={hit.chunkId}
                className="border-l-[3px] px-4 py-5 transition-colors hover:bg-[var(--row-hover)]/45 sm:px-5"
                style={{ borderLeftColor: accent }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                    <span className="label-caps" style={{ color: accent }}>
                      {getJurisdictionName(hit.jurisdiction as Jurisdiction)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{getPolicyTypeName(hit.policyType as PolicyType)}</span>
                    {forceLabel ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{forceLabel}</span>
                      </>
                    ) : null}
                    <span aria-hidden="true">·</span>
                    <span className="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-micro font-medium text-foreground">
                      {getClauseKindLabel(hit.clauseKind)}
                    </span>
                    <span className="rounded border border-border px-1.5 py-0.5 text-micro text-muted-foreground">
                      {getReproductionTierLabel(hit.reproductionTier)}
                    </span>
                  </div>
                  <span
                    className="font-mono text-micro text-muted-foreground"
                    title={`Chunk SHA-256: ${hit.chunkHash}`}
                  >
                    sha256:{hit.chunkHash.slice(0, 10)}
                  </span>
                </div>

                <h2 className="mt-2 text-base font-semibold leading-6 text-foreground">
                  <Link href={outlineHref} className="hover:text-primary hover:underline">
                    {hit.policyTitle}
                  </Link>
                </h2>

                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{hit.locator}</span>
                  {hit.headingPath.length > 0 ? (
                    <>
                      <span aria-hidden="true">/</span>
                      <span>{hit.headingPath.join(' › ')}</span>
                    </>
                  ) : null}
                </p>

                <blockquote className="mt-3 max-w-[74ch] whitespace-pre-wrap break-words border-l-2 border-[var(--rule)] pl-3.5 text-[0.9375rem] leading-7 text-foreground/90 [overflow-wrap:anywhere]">
                  {bodyText}
                </blockquote>

                {hit.reproductionTier === 'pinpoint_excerpt' ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Bounded pinpoint excerpt ({hit.licenceLabel}). Read the complete clause at the official
                    source.
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Licence: {hit.licenceLabel}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                  <Link
                    href={outlineHref}
                    className="inline-flex min-h-8 items-center font-medium text-primary hover:underline"
                  >
                    Open in instrument outline
                  </Link>
                  {hit.sourceUrl ? (
                    <a
                      href={hit.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-8 items-center gap-1 font-medium text-muted-foreground hover:text-foreground"
                    >
                      Official source
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : null}
                  <CopyTextButton text={hit.citation} label={`Copy AGLC4 citation for ${hit.policyTitle}, ${hit.locator}`} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}

      {submittedQuery && !loading && response && response.results.length > 0 && response.results.length <= 2 && a2jSearchHref ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule-hair)] bg-[var(--chrome)]/45 px-4 py-3 text-xs text-muted-foreground sm:px-5">
          <p className="min-w-0 leading-5">
            Few policy clauses matched “{submittedQuery}”. Looking for pro bono, legal aid, or access-to-justice coverage?
          </p>
          <a
            href={a2jSearchHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
          >
            Search Policai A2J
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      ) : null}
    </div>
  );
}
