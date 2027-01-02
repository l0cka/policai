import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { ArrowUpRight, X } from 'lucide-react';
import { formatPolicyDate } from '@/lib/format-policy-date';
import type { RegisterPolicy } from '@/lib/policy-register';
import { getThemeLabel } from '@/lib/themes';
import { getJurisdictionName, getPolicyDateTypeName, getPolicyTypeName } from '@/types';
import { SourceState, StatusPill } from './policy-indicators';

export function PolicyPreview({ policy, onClose }: { policy: RegisterPolicy; onClose: () => void }) {
  const facts: Array<[string, string]> = [
    ...policy.dates.map((date): [string, string] => [getPolicyDateTypeName(date.type), formatPolicyDate(date, { short: true })]),
    ['Jurisdiction', getJurisdictionName(policy.jurisdiction)],
    ['Type', getPolicyTypeName(policy.type)],
    ['Agency', policy.agencies.join(', ')],
    ['Themes', policy.themes.map(getThemeLabel).join(', ')],
  ];

  const pane = useRef<HTMLElement>(null);
  useEffect(() => pane.current?.focus(), [policy.id]);

  return (
    <section
      ref={pane}
      tabIndex={-1}
      aria-label="Record preview"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onClose();
      }}
      className="sticky top-14 flex max-h-[calc(100vh-4.5rem)] flex-col gap-4 overflow-y-auto p-5 outline-none"
    >
      <div className="flex items-center justify-between gap-3">
        <StatusPill status={policy.status} dates={policy.dates} />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close preview"
          className="-mr-2 flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <h2 className="text-lg font-semibold leading-snug tracking-[-0.015em]">{policy.title}</h2>
      <p className="text-sm leading-6 text-muted-foreground">{policy.description}</p>
      <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-border pt-4 text-xs leading-5">
        {facts
          .filter(([, value]) => value)
          .map(([label, value], index) => (
            <div key={`${label}-${index}`} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="tabular">{value}</dd>
            </div>
          ))}
        <div className="contents">
          <dt className="text-muted-foreground">Source</dt>
          <dd>
            <SourceState verification={policy.verification} />
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Link
          href={`/policies/${policy.id}`}
          className="inline-flex min-h-9 items-center rounded-md bg-primary px-3 text-compact font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          Open record
        </Link>
        <a
          href={policy.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border bg-background px-3 text-compact font-medium text-foreground transition-colors hover:bg-[var(--row-hover)]"
        >
          Official source
          <ArrowUpRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
