import type { ReactNode } from 'react';
import { CountUp } from '@/components/ui/count-up';
import { cn } from '@/lib/utils';

export function PageIntro({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: ReactNode;
  eyebrow?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="pb-5">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="reveal">
          {eyebrow ? <p className="page-eyebrow mb-2.5">{eyebrow}</p> : null}
          <h1 className="page-title">{title}</h1>
          {description ? (
            <div className="mt-2.5 max-w-[66ch] text-sm leading-6 text-muted-foreground">
              {description}
            </div>
          ) : null}
        </div>
        {actions ? <div className="reveal reveal-1 shrink-0">{actions}</div> : null}
      </div>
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
    <dl
      className={cn(
        'reveal reveal-1 flex flex-wrap gap-y-4 border-t-2 border-t-[var(--rule-heavy)] border-b border-b-[var(--rule-hair)] py-4 sm:divide-x sm:divide-[var(--rule-hair)]',
        className,
      )}
    >
      {metrics.map((metric, index) => (
        <div
          key={metric.label}
          className={cn(
            'flex flex-col pr-6 sm:px-6',
            index === 0 && 'sm:pl-0',
          )}
        >
          <dd className="font-display text-2xl leading-none tracking-tight text-foreground tabular sm:text-[1.75rem]">
            {typeof metric.value === 'number' ? (
              <CountUp value={metric.value} />
            ) : (
              metric.value
            )}
          </dd>
          <dt className="page-eyebrow mt-1.5">{metric.label}</dt>
        </div>
      ))}
    </dl>
  );
}
