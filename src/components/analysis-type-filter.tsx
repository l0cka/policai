'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ARTICLE_TYPES, ARTICLE_TYPE_NAMES, isArticleType, type ArticleType } from '@/types';
import { cn } from '@/lib/utils';

export type AnalysisTypeCounts = Partial<Record<ArticleType, number>>;

export function AnalysisTypeNav({
  active,
  typeCounts,
}: {
  active?: ArticleType;
  typeCounts?: AnalysisTypeCounts;
}) {
  const filters = [
    { href: '/analysis', label: 'All', type: undefined as ArticleType | undefined },
    ...ARTICLE_TYPES.map((type) => ({
      href: `/analysis?type=${type}`,
      label: ARTICLE_TYPE_NAMES[type],
      type,
    })),
  ];
  return (
    <nav aria-label="Filter by format" className="flex gap-1.5 overflow-x-auto no-scrollbar border-b border-[var(--rule-hair)] px-4 py-2 *:shrink-0 sm:px-5 md:flex-wrap">
      {filters.map((filter) => (
        <Link
          key={filter.href}
          href={filter.href}
          aria-current={filter.type === active ? 'page' : undefined}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-compact font-medium transition-colors duration-[var(--dur-fast)] pointer-coarse:h-11',
            filter.type === active
              ? 'border-primary/40 bg-secondary text-primary'
              : 'border-border bg-card text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground',
          )}
        >
          {filter.label}
          {filter.type !== undefined && typeCounts?.[filter.type] ? (
            <span aria-hidden="true" className="text-xs tabular-nums">
              {typeCounts[filter.type]}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}

export function AnalysisTypeFilter({
  typeCounts,
  totalCount,
}: {
  typeCounts: AnalysisTypeCounts;
  totalCount: number;
}) {
  const requested = useSearchParams().get('type');
  const type = requested && isArticleType(requested) ? requested : undefined;
  const published = type ? (typeCounts[type] ?? 0) : totalCount;
  return (
    <>
      <AnalysisTypeNav active={type} typeCounts={typeCounts} />
      <p aria-live="polite" className="px-4 py-1.5 text-xs tabular-nums text-muted-foreground sm:px-5">
        Showing {published} of {totalCount} {totalCount === 1 ? 'piece' : 'pieces'} ·{' '}
        {type ? ARTICLE_TYPE_NAMES[type].toLowerCase() : 'all formats'}
      </p>
      {type ? (
        <style>{`[data-article-type]:not([data-article-type="${type}"]){display:none}`}</style>
      ) : null}
      {type && !typeCounts[type] ? (
        <p className="border-b border-[var(--rule-hair)] px-4 py-10 text-center text-compact font-medium sm:px-5">
          No published {ARTICLE_TYPE_NAMES[type].toLowerCase()} yet
        </p>
      ) : null}
    </>
  );
}