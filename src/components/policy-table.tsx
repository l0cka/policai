'use client';

import Link from 'next/link';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
} from 'lucide-react';
import {
  getPolicyDateTypeName,
  getPolicyTypeName,
  getPrimaryPolicyDate,
} from '@/types';
import { formatPolicyDate } from '@/lib/format-policy-date';
import { jurisdictionRailStyle } from '@/lib/jurisdiction-accent';
import { cn } from '@/lib/utils';

import { REGISTER_PAGE_SIZE, type RegisterPolicy, type PolicySortField, type PolicySortDirection, type PolicyViewMode } from '@/lib/policy-register';

import { JurisdictionMark, SourceState, StatusPill } from './policy-indicators';


function PolicyCard({
  policy,
  compact = false,
  previewed = false,
  onPreview,
}: {
  policy: RegisterPolicy;
  compact?: boolean;
  previewed?: boolean;
  onPreview?: (id: string) => void;
}) {
  const primaryDate = getPrimaryPolicyDate(policy);

  return (
    <article
      className={cn(
        'group/row -mx-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-[var(--rule-hair)] px-3 py-2.5 transition-colors duration-[var(--dur-fast)]',
        previewed ? 'bg-secondary shadow-[inset_2px_0_0_var(--primary)]' : 'hover:bg-[var(--row-hover)]',
      )}
    >
      <div className="min-w-0">
        <h3 className="record-title">
          <Link
            href={`/policies/${policy.id}`}
            className="text-foreground underline-offset-4 transition-colors duration-[var(--dur-fast)] hover:text-primary hover:underline"
          >
            {policy.title}
          </Link>
        </h3>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
          <JurisdictionMark jurisdiction={policy.jurisdiction} />
          <span>{getPolicyTypeName(policy.type)}</span>
          {!compact && <SourceState verification={policy.verification} />}
          <a
            href={policy.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Official source for ${policy.title}`}
            className="inline-flex min-h-7 items-center font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
          >
            Official source ↗
          </a>
        </div>
      </div>
      <div className="flex items-center gap-3">
        {onPreview ? (
          <button
            type="button"
            aria-pressed={previewed}
            data-preview-for={policy.id}
            aria-label={`Preview ${policy.title}`}
            onClick={() => onPreview(policy.id)}
            className="hidden h-8 items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground opacity-0 transition-opacity duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] focus-visible:opacity-100 group-hover/row:opacity-100 aria-pressed:opacity-100 xl:inline-flex"
          >
            Preview
          </button>
        ) : null}
        <div className="flex flex-col items-end gap-1 text-right">
          <StatusPill status={policy.status} dates={policy.dates} />
          <span className="whitespace-nowrap text-xs text-muted-foreground tabular">
            {formatPolicyDate(primaryDate, { short: true })}{' '}
            <span>{getPolicyDateTypeName(primaryDate.type)}</span>
          </span>
        </div>
      </div>
    </article>
  );
}

export function PolicyTable({
  policies,
  viewMode,
  mobileViewMode,
  sortField,
  sortDirection,
  onSort,
  page,
  onPageChange,
  onReset,
  previewId,
  onPreview,
}: {
  policies: RegisterPolicy[];
  viewMode: PolicyViewMode;
  mobileViewMode: PolicyViewMode;
  sortField: PolicySortField;
  sortDirection: PolicySortDirection;
  onSort: (field: PolicySortField) => void;
  page: number;
  onPageChange: (page: number) => void;
  onReset: () => void;
  previewId: string | null;
  onPreview: (id: string) => void;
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
      <div className="border-y border-[var(--rule-hair)] py-14 text-center">
        <p className="section-title">Nothing matches those filters</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Remove a filter or search for a broader term.
        </p>
        <button
          type="button"
          onClick={onReset}
          className="mt-4 min-h-11 rounded-[var(--radius-control)] border border-[var(--rule)] bg-card px-4 text-sm font-medium text-primary transition-colors hover:border-primary hover:bg-secondary"
        >
          Reset the register
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="md:hidden">
        {paged.map((policy) => (
          <PolicyCard
            key={policy.id}
            policy={policy}
            compact={mobileViewMode === 'table'}
          />
        ))}
      </div>
      {viewMode === 'list' ? (
        <div className="hidden md:block">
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
        <div className="hidden overflow-x-auto md:block">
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
                      <JurisdictionMark jurisdiction={policy.jurisdiction} />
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
      )}

      {totalPages > 1 ? (
        <div className="mt-5 flex items-center justify-between border-t border-[var(--rule-hair)] pt-4">
          <span className="label text-muted-foreground tabular">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => changePage(safePage - 1)}
              disabled={safePage === 1}
              className="min-h-11 rounded-[var(--radius-control)] border border-[var(--rule-hair)] bg-card px-4 text-xs font-medium text-foreground transition-colors duration-[var(--dur-fast)] hover:border-[var(--rule)] hover:bg-muted disabled:opacity-35 disabled:hover:border-[var(--rule-hair)] disabled:hover:bg-card"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => changePage(safePage + 1)}
              disabled={safePage >= totalPages}
              className="min-h-11 rounded-[var(--radius-control)] border border-[var(--rule-hair)] bg-card px-4 text-xs font-medium text-foreground transition-colors duration-[var(--dur-fast)] hover:border-[var(--rule)] hover:bg-muted disabled:opacity-35 disabled:hover:border-[var(--rule-hair)] disabled:hover:bg-card"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
