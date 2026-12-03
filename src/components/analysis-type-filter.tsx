'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ARTICLE_TYPES, ARTICLE_TYPE_NAMES, isArticleType, type ArticleType } from '@/types';
import { cn } from '@/lib/utils';

const FILTERS = [
  { href: '/analysis', label: 'All', type: undefined },
  ...ARTICLE_TYPES.map((type) => ({
    href: `/analysis?type=${type}`,
    label: ARTICLE_TYPE_NAMES[type],
    type,
  })),
];

export function AnalysisTypeNav({ active }: { active?: ArticleType }) {
  return (
    <nav aria-label="Filter by format" className="flex flex-wrap gap-1.5 border-b border-[var(--rule-hair)] px-4 py-2 sm:px-5">
      {FILTERS.map((filter) => (
        <Link
          key={filter.href}
          href={filter.href}
          aria-current={filter.type === active ? 'page' : undefined}
          className={cn(
            'inline-flex h-8 items-center rounded-md border px-2.5 text-[0.8125rem] font-medium transition-colors duration-[var(--dur-fast)] pointer-coarse:h-11',
            filter.type === active
              ? 'border-primary/40 bg-secondary text-primary'
              : 'border-border bg-card text-muted-foreground hover:bg-[var(--row-hover)] hover:text-foreground',
          )}
        >
          {filter.label}
        </Link>
      ))}
    </nav>
  );
}

export function AnalysisTypeFilter({ publishedTypes }: { publishedTypes: ArticleType[] }) {
  const requested = useSearchParams().get('type');
  const type = requested && isArticleType(requested) ? requested : undefined;
  return (
    <>
      <AnalysisTypeNav active={type} />
      {type ? <style>{`[data-article-type]:not([data-article-type="${type}"]){display:none}`}</style> : null}
      {type && !publishedTypes.includes(type) ? (
        <p className="border-b border-[var(--rule-hair)] px-4 py-10 text-center text-[0.8125rem] font-medium sm:px-5">
          No published {ARTICLE_TYPE_NAMES[type].toLowerCase()} yet
        </p>
      ) : null}
    </>
  );
}
