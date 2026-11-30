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
    <nav aria-label="Filter by format" className="flex flex-wrap gap-2 border-b border-[var(--rule-heavy)] pb-3.5">
      {FILTERS.map((filter) => (
        <Link
          key={filter.href}
          href={filter.href}
          aria-current={filter.type === active ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center rounded-[var(--radius-control)] border px-3.5 text-xs font-medium transition-colors duration-[var(--dur-fast)]',
            filter.type === active
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-card text-muted-foreground hover:border-[var(--rule)] hover:text-foreground',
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
        <p className="border-b border-border py-10 text-center text-sm font-medium">
          No published {ARTICLE_TYPE_NAMES[type].toLowerCase()} yet
        </p>
      ) : null}
    </>
  );
}
