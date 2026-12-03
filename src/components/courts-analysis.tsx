import Link from 'next/link';
import { ArticleDate } from '@/components/analysis';
import type { CourtAnalysisLink } from '@/lib/court-cross-links';
import { ARTICLE_TIER_LABEL } from '@/lib/articles';
import { ARTICLE_TYPE_NAMES } from '@/types';

export function CourtsAnalysis({ articles }: { articles: CourtAnalysisLink[] }) {
  if (articles.length === 0) return null;

  return (
    <section aria-labelledby="court-analysis" className="mt-8">
      <h2
        id="court-analysis"
        className="flex h-9 items-center gap-2 border-y border-[var(--rule-hair)] bg-muted/40 px-4 text-[0.8125rem] font-medium text-foreground sm:px-5"
      >
        Court-focused analysis
      </h2>
      <ul>
        {articles.map((article) => (
          <li
            key={article.slug}
            className="grid min-h-11 gap-x-4 gap-y-0.5 border-b border-[var(--rule-hair)] px-4 py-2 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5 md:grid-cols-[minmax(0,1fr)_auto_7.5rem] md:items-center"
          >
            <span className="min-w-0">
              <Link
                href={`/analysis/${article.slug}`}
                className="block text-[0.8125rem] font-medium leading-5 text-foreground hover:text-primary md:truncate"
              >
                {article.title}
              </Link>
              <span className="block text-xs leading-5 text-muted-foreground md:truncate">{article.summary}</span>
            </span>
            <span className="inline-flex h-[22px] w-fit items-center rounded-full border border-border px-2 text-xs text-muted-foreground">
              {ARTICLE_TIER_LABEL} · {ARTICLE_TYPE_NAMES[article.type]}
            </span>
            <span className="text-xs tabular-nums text-muted-foreground md:text-right">
              <ArticleDate label="Published" date={article.publishedAt} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
