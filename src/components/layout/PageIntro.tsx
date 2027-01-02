import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PageIntro({
  title,
  meta,
  description,
  actions,
  children,
}: {
  title: string;
  meta?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="border-b border-border">
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 max-md:pt-4 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5 max-md:gap-y-1">
          <h1 className="text-[0.9375rem] font-semibold leading-6 tracking-[-0.01em] text-foreground max-md:text-[1.375rem] max-md:leading-7 max-md:tracking-[-0.015em]">{title}</h1>
          {meta ? <div className="text-compact text-muted-foreground max-md:text-sm">{meta}</div> : null}
        </div>
        {actions ? <div className="flex min-w-0 flex-wrap items-center gap-2 max-md:basis-full">{actions}</div> : null}
      </div>
      {description ? (
        <div className="-mt-1.5 max-w-[140ch] max-md:mt-0 max-md:text-[0.875rem] px-4 pb-3 text-compact leading-5 text-muted-foreground sm:px-5">
          {description}
        </div>
      ) : null}
      {children}
    </header>
  );
}

export function MetricStrip({
  metrics,
  className,
}: {
  metrics: Array<{ label: string; value: number | string }>;
  className?: string;
}) {
  return (
    <dl className={cn('flex flex-wrap gap-x-3 gap-y-0.5 text-compact text-muted-foreground', className)}>
      {metrics.map((metric) => (
        <div key={metric.label} className="flex items-baseline gap-1">
          <dd className="font-medium text-foreground tabular-nums">{metric.value}</dd>
          <dt>{metric.label}</dt>
        </div>
      ))}
    </dl>
  );
}

export function PageSection({
  title,
  id,
  label,
  children,
}: {
  title?: ReactNode;
  id?: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        'space-y-2.5 border-b border-[var(--rule-hair)] px-4 pb-4 text-compact leading-5 sm:px-5',
        !title && 'pt-4',
      )}
    >
      {title ? (
        <h2
          id={id}
          className="-mx-4 flex min-h-9 scroll-mt-20 items-center border-b border-[var(--rule-hair)] bg-muted/40 px-4 py-2 text-compact font-medium text-foreground sm:-mx-5 sm:px-5"
        >
          {title}
        </h2>
      ) : null}
      {children}
    </section>
  );
}

export const TABLE_HEAD_ROW = 'border-y border-[var(--rule-hair)] bg-muted/35';
export const TABLE_HEADER_CELL = 'py-2 pr-3 text-left text-xs font-medium text-muted-foreground first:pl-2.5';
