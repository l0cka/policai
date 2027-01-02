'use client';

import type { FilterGroup } from '@/components/filter-sidebar';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { cn } from '@/lib/utils';

/** The register's four filter groups on one phone panel, applied as they are tapped. */
export function RegisterFilterSheet({
  groups,
  resultCount,
  hasActiveFilters,
  onClear,
  onClose,
}: {
  groups: FilterGroup[];
  resultCount: number;
  hasActiveFilters: boolean;
  onClear: () => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      title="Filters"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            disabled={!hasActiveFilters}
            onClick={onClear}
            className="min-h-12 rounded-md border border-border px-4 text-sm font-medium disabled:opacity-50"
          >
            Clear filters
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 flex-1 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            <span aria-live="polite">
              Show {resultCount} {resultCount === 1 ? 'policy' : 'policies'}
            </span>
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {groups.map((group) => (
          <fieldset key={group.id}>
            <legend className="mb-2 text-sm font-medium">{group.label}</legend>
            <div className="flex flex-wrap gap-2">
              {group.options.map((option) => {
                const selected = group.selectedValues.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => group.onToggle(option.value)}
                    className={cn(
                      'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors duration-[var(--dur-fast)]',
                      selected
                        ? 'border-[var(--selected-border)] bg-[var(--selected-bg)] font-medium text-[var(--selected-fg)]'
                        : 'border-border bg-card text-foreground',
                    )}
                  >
                    {option.label}{' '}
                    <span className={cn('text-xs tabular-nums', selected ? 'opacity-80' : 'text-muted-foreground')}>
                      {option.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
    </BottomSheet>
  );
}
