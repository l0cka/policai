'use client';

import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
} from 'lucide-react';
import {
  getJurisdictionName,
  getPolicyDateTypeName,
  getPolicyTypeName,
  getPrimaryPolicyDate,
} from '@/types';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { jurisdictionRailStyle } from '@/lib/jurisdiction-accent';
import { cn } from '@/lib/utils';

import {
  REGISTER_PAGE_SIZE,
  type FilterRelaxation,
  type PolicySortField,
  type PolicySortDirection,
  type PolicyViewMode,
  type RegisterPolicy,
  type RegisterState,
} from '@/lib/policy-register';

import { SourceState, StatusDot, StatusException, StatusPill } from './policy-indicators';


const PREVIEW_MEDIA = '(min-width: 80rem)';

function PolicyCard({
  policy,
  previewed = false,
  onPreview,
}: {
  policy: RegisterPolicy;
  previewed?: boolean;
  onPreview?: (id: string) => void;
}) {
  const primaryDate = getPrimaryPolicyDate(policy);
  const date = formatPolicyDate(primaryDate, { short: true });

  return (
    <article
      onClick={(event) => {
        if (!onPreview || (event.target as HTMLElement).closest('a, button')) return;
        if (!window.matchMedia(PREVIEW_MEDIA).matches) return;
        onPreview(policy.id);
      }}
      className={cn(
        'grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-[var(--rule-hair)] px-4 py-2 max-md:relative max-md:grid-cols-[auto_minmax(0,1fr)] max-md:items-start max-md:gap-x-2.5 max-md:py-3.5 transition-colors duration-[var(--dur-fast)] sm:px-5 md:grid-cols-[auto_minmax(0,1fr)_auto_auto_5.5rem_auto]',
        onPreview && 'xl:cursor-pointer',
        previewed ? 'bg-secondary shadow-[inset_2px_0_0_var(--primary)]' : 'hover:bg-[var(--row-hover)]',
      )}
    >
      <span className="max-md:mt-1.5">
        <StatusDot status={policy.status} dates={policy.dates} />
      </span>
      <div className="min-w-0">
        <h3 className="record-title md:-my-1 md:flex md:h-[calc(1lh+0.5rem)] md:flex-wrap md:items-baseline md:gap-y-4 md:overflow-hidden md:whitespace-nowrap md:py-1">
          <span className="min-w-0 md:flex md:items-baseline">
            <Link
              href={`/policies/${policy.id}`}
              className="text-foreground underline-offset-4 hover:text-primary hover:underline max-md:after:absolute max-md:after:inset-0 max-md:after:content-[''] md:min-w-0 md:truncate"
            >
              {policy.title}
            </Link>
            {policy.verification.status === 'verified' ? null : (
              <span className="ml-2.5 shrink-0 text-xs font-medium text-[var(--caution)]">
                {policy.verification.status === 'stale' ? 'Review due' : 'Needs review'}
              </span>
            )}
          </span>
          {policy.agencies[0] ? (
            <span
              data-row-agency
              className="ml-2.5 hidden min-w-0 flex-[1_0_14ch] truncate text-compact font-normal text-muted-foreground lg:block"
            >
              {policy.agencies[0]}
            </span>
          ) : null}
        </h3>
        <p className="mt-1 flex flex-wrap gap-x-2.5 text-xs leading-5 text-muted-foreground md:hidden">
          <span>{getJurisdictionName(policy.jurisdiction)}</span>
          <span>{getPolicyTypeName(policy.type)}</span>
          <span className="tabular">{date}</span>
          <StatusException status={policy.status} dates={policy.dates} />
        </p>
      </div>
      <span className="row-chip hidden md:inline-flex">{getPolicyTypeName(policy.type)}</span>
      <span className="row-chip hidden md:inline-flex">{getJurisdictionName(policy.jurisdiction)}</span>
      <span
        className="hidden whitespace-nowrap text-right text-xs text-muted-foreground tabular md:block"
        title={getPolicyDateTypeName(primaryDate.type)}
      >
        {date}
      </span>
      <span className="flex items-center gap-1 max-md:hidden">
        {onPreview ? (
          <button
            type="button"
            aria-pressed={previewed}
            aria-label={`Preview ${policy.title}`}
            data-preview-for={policy.id}
            onClick={() => onPreview(policy.id)}
            className="hidden h-8 items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground xl:sr-only xl:inline-flex xl:focus-visible:not-sr-only"
          >
            Preview
          </button>
        ) : null}
        <a
          href={policy.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Official source for ${policy.title}`}
          title="Official source"
          className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-primary pointer-coarse:h-11 pointer-coarse:w-11"
        >
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </a>
      </span>
    </article>
  );
}

export function PolicyTable({
  policies,
  viewMode,
  sortField,
  sortDirection,
  onSort,
  page,
  onPageChange,
  onReset,
  previewId,
  onPreview,
  searchQuery = '',
  relaxations,
  onRelax,
}: {
  policies: RegisterPolicy[];
  viewMode: PolicyViewMode;
  sortField: PolicySortField;
  sortDirection: PolicySortDirection;
  onSort: (field: PolicySortField) => void;
  page: number;
  onPageChange: (page: number) => void;
  onReset: () => void;
  previewId: string | null;
  onPreview: (id: string) => void;
  searchQuery?: string;
  relaxations: FilterRelaxation[];
  onRelax: (patch: Partial<RegisterState>) => void;
}) {
  const totalPages = Math.ceil(policies.length / REGISTER_PAGE_SIZE);
  const safePage = Math.max(1, Math.min(page, totalPages));
  const paged = policies.slice((safePage - 1) * REGISTER_PAGE_SIZE, safePage * REGISTER_PAGE_SIZE);
  const changePage = (next: number) => {
    onPageChange(next);
    document.getElementById('register-results')?.focus();
    document.getElementById('register-results')?.scrollIntoView?.({ block: 'start' });
  };

  if (paged.length === 0) {
    return (
      <div className="border-b border-[var(--rule-hair)] px-4 py-14 text-center">
        <p className="section-title">Nothing matches those filters</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {searchQuery
            ? `Register search checks titles, descriptions, tags and agencies. Try searching inside indexed clause text for “${searchQuery}”, or reset the register.`
            : 'Remove a filter or search for a broader term.'}
        </p>
        {relaxations.length > 0 ? (
          <div
            role="group"
            aria-label="Recover records by removing a filter"
            className="mt-4 flex flex-wrap items-center justify-center gap-2"
          >
            {relaxations.map(({ dimension, label, count, patch }) => (
              <button
                key={dimension}
                type="button"
                onClick={() => {
                  onRelax(patch);
                  document.getElementById('register-results')?.focus({ preventScroll: true });
                }}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary/35 bg-secondary px-3 text-xs font-medium text-primary transition-colors duration-[var(--dur-fast)] hover:border-primary pointer-coarse:min-h-11"
              >
                {label}{' '}
                <span className="text-muted-foreground tabular">
                  ({count} {count === 1 ? 'record' : 'records'})
                </span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {searchQuery ? (
            <Link
              href={`/search?q=${encodeURIComponent(searchQuery)}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-control)] bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              Search inside clause text
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : null}
          <button
            type="button"
            onClick={onReset}
            className="min-h-11 rounded-[var(--radius-control)] border border-[var(--rule)] bg-card px-4 text-sm font-medium text-primary transition-colors hover:border-primary hover:bg-secondary"
          >
            Reset the register
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {viewMode === 'list' ? (
        <div>
          {paged.map((policy) => (
            <PolicyCard
              key={policy.id}
              policy={policy}
              previewed={policy.id === previewId}
              onPreview={onPreview}
            />
          ))}
        </div>
      ) : (
        <>
        <div className="md:hidden">
          {paged.map((policy) => (
            <PolicyCard key={policy.id} policy={policy} />
          ))}
        </div>
        <div className="hidden overflow-x-auto px-2 md:block">
          <table className="w-full table-fixed">
            <thead>
              <tr className="border-y border-[var(--rule-heavy)] bg-muted/35">
                {(
                  [
                    ['title', 'Policy', 'w-[42%] pl-3'],
                    ['jurisdiction', 'Jurisdiction', 'w-[13%]'],
                    ['type', 'Type', 'w-[10%]'],
                    ['status', 'Status', 'w-[10%]'],
                    ['effectiveDate', 'Key date', 'w-[11%]'],
                  ] as const
                ).map(([field, label, width]) => {
                  const isSorted = sortField === field;
                  const SortIcon = !isSorted
                    ? ChevronsUpDown
                    : sortDirection === 'asc'
                      ? ChevronUp
                      : ChevronDown;
                  return (
                    <th
                      key={field}
                      className={cn('py-2.5 pr-3 text-left', width)}
                      aria-sort={
                        isSorted
                          ? sortDirection === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => onSort(field)}
                        className={cn(
                          'group inline-flex items-center gap-1 whitespace-nowrap label-caps font-medium transition-colors duration-[var(--dur-fast)]',
                          isSorted
                            ? 'text-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {label}
                        <SortIcon
                          className={cn(
                            'h-3 w-3 transition-opacity duration-[var(--dur-fast)]',
                            isSorted
                              ? 'opacity-100'
                              : 'opacity-0 group-hover:opacity-60',
                          )}
                          strokeWidth={2.2}
                        />
                      </button>
                    </th>
                  );
                })}
                <th className="w-[14%] whitespace-nowrap py-2.5 text-left label-caps font-medium text-muted-foreground">
                  Source
                </th>
                <th className="w-6">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {paged.map((policy) => {
                const primaryDate = getPrimaryPolicyDate(policy);
                return (
                  <tr
                    key={policy.id}
                    style={jurisdictionRailStyle(policy.jurisdiction)}
                    className="group/row content-auto border-b border-[var(--rule-hair)] transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)]"
                  >
                    <td className="ink-rail py-2.5 pl-3 pr-5 align-top">
                      <Link
                        href={`/policies/${policy.id}`}
                        className="text-sm font-medium leading-5 text-foreground underline-offset-4 transition-colors duration-[var(--dur-fast)] group-hover/row:text-primary hover:underline"
                      >
                        {policy.title}
                      </Link>
                      <p className="mt-0.5 line-clamp-1 max-w-xl text-xs leading-5 text-muted-foreground">
                        {policy.description}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 align-top text-xs leading-5 text-muted-foreground">
                      {getJurisdictionName(policy.jurisdiction)}
                    </td>
                    <td className="py-2.5 pr-3 align-top text-xs leading-5 text-muted-foreground">
                      {getPolicyTypeName(policy.type)}
                    </td>
                    <td className="py-2.5 pr-3 align-top">
                      <StatusPill status={policy.status} dates={policy.dates} />
                    </td>
                    <td className="py-2.5 pr-3 align-top text-[length:var(--type-label)] font-medium leading-4 text-muted-foreground tabular">
                      {formatPolicyDate(primaryDate, { short: true })}
                      <span className="mt-0.5 block opacity-85">
                        {getPolicyDateTypeName(primaryDate.type)}
                      </span>
                    </td>
                    <td className="py-2.5 align-top">
                      <SourceState verification={policy.verification} />
                    </td>
                    <td className="py-2.5 align-top">
                      <Link
                        href={`/policies/${policy.id}`}
                        aria-label={`View ${policy.title}`}
                        className="text-muted-foreground transition-colors group-hover/row:text-primary"
                      >
                        <ArrowRight className="h-4 w-4 transition-transform duration-[var(--dur-base)] ease-[var(--ease-out-quint)] group-hover/row:translate-x-1" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-between px-4 py-3 sm:px-5">
          <span className="label text-muted-foreground tabular">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => changePage(safePage - 1)}
              disabled={safePage === 1}
              className="min-h-8 rounded-md border border-border bg-background px-3 text-xs font-medium pointer-coarse:min-h-11 text-foreground transition-colors duration-[var(--dur-fast)] hover:border-[var(--rule)] hover:bg-muted disabled:opacity-35 disabled:hover:border-[var(--rule-hair)] disabled:hover:bg-card"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => changePage(safePage + 1)}
              disabled={safePage >= totalPages}
              className="min-h-8 rounded-md border border-border bg-background px-3 text-xs font-medium pointer-coarse:min-h-11 text-foreground transition-colors duration-[var(--dur-fast)] hover:border-[var(--rule)] hover:bg-muted disabled:opacity-35 disabled:hover:border-[var(--rule-hair)] disabled:hover:bg-card"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
