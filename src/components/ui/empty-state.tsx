'use client';

import { type LucideIcon, SearchX, FileQuestion } from 'lucide-react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon: Icon = FileQuestion,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center border-y border-[var(--rule-hair)] bg-card/50 px-6 py-12 text-center',
        className,
      )}
    >
      <div className="mb-4 rounded-[var(--radius-control)] border border-[var(--rule-hair)] bg-muted/60 p-3">
        <Icon className="h-5 w-5 text-muted-foreground" />
      </div>
      <p className="font-display text-lg font-normal text-foreground">{title}</p>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm leading-6 text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function NoResultsState({ query, className }: { query?: string; className?: string }) {
  return (
    <EmptyState
      icon={SearchX}
      title="No results found"
      description={
        query
          ? `No items match "${query}". Try adjusting your search or filters.`
          : 'Try adjusting your filters to see results.'
      }
      className={className}
    />
  );
}
