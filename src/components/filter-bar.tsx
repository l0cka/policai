'use client';

import { useRef, type ReactNode } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { CopyViewLinkButton } from '@/components/copy-view-link-button';
import { useSearchShortcut } from '@/hooks/use-search-shortcut';

const CONTROL =
  'h-8 rounded-md border border-border bg-card text-[0.8125rem] text-foreground transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] focus:border-primary pointer-coarse:h-11';
const ICON = 'pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground';

export function FilterBar({
  label,
  shown,
  total,
  noun,
  active,
  onClear,
  children,
}: {
  label: string;
  shown: number;
  total: number;
  noun: string;
  active: boolean;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="flex flex-wrap items-center gap-2 border-b border-[var(--rule-hair)] px-4 py-2 sm:px-5"
    >
      {children}
      <div className="flex min-h-8 items-center gap-3 text-[0.8125rem] text-muted-foreground sm:ml-auto">
        <p id="filter-results" tabIndex={-1} className="tabular-nums" aria-live="polite">
          {shown} of {total} {noun}
        </p>
        {active ? <CopyViewLinkButton className="h-8 px-2 pointer-coarse:h-11" /> : null}
        {active ? (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 font-medium text-primary hover:bg-[var(--row-hover)] pointer-coarse:h-11"
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" /> Clear filters
          </button>
        ) : null}
      </div>
    </section>
  );
}

export function FilterSearch({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(inputRef);
  return (
    <div className="relative w-full sm:w-64">
      <label>
        <span className="sr-only">{label}</span>
        <Search aria-hidden="true" className={`${ICON} left-2.5`} />
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !value) return;
            event.preventDefault();
            event.stopPropagation();
            onChange('');
          }}
          placeholder={placeholder}
          className={`${CONTROL} w-full pl-8 ${value ? 'pr-9' : 'pr-2.5 sm:pr-8'}`}
        />
      </label>
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
        >
          <X aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      ) : (
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-border px-1 font-sans text-[11px] leading-4 text-muted-foreground sm:block"
        >
          /
        </kbd>
      )}
    </div>
  );
}

export function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="relative min-w-[8.5rem] flex-1 sm:flex-none">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${CONTROL} w-full appearance-none pl-2.5 pr-8 font-medium`}
      >
        {children}
      </select>
      <ChevronDown aria-hidden="true" className={`${ICON} right-2.5`} />
    </label>
  );
}
