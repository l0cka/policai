import Link from 'next/link';
import { ArticleDate, ArticleTypeLabel } from '@/components/analysis';
import type { ArticleType } from '@/types';

export type MoreAnalysisItem = {
  slug: string;
  title: string;
  type: ArticleType;
  publishedAt: string;
  sharedCites: number;
};

export function MoreAnalysis({ articles }: { articles: MoreAnalysisItem[] }) {
  if (articles.length === 0) return null;
  return (
    <section aria-labelledby="more-analysis" className="mt-10 border-t-2 border-[var(--rule-heavy)] pt-3">
      <h2 id="more-analysis" className="label-caps font-medium text-foreground">
        More analysis
      </h2>
      <ul className="mt-3 divide-y divide-[var(--rule-hair)]">
        {articles.map((article) => (
          <li key={article.slug} className="py-3.5 first:pt-0 last:pb-0">
            <ArticleTypeLabel type={article.type} />
            <Link
              href={`/analysis/${article.slug}`}
              className="mt-1 inline-block font-display text-base leading-snug text-foreground hover:text-primary"
            >
              {article.title}
            </Link>
            <p className="mt-1 label text-muted-foreground">
              <ArticleDate label="Published" date={article.publishedAt} />
              {article.sharedCites > 0
                ? ` · Shares ${article.sharedCites === 1 ? 'a cited record' : `${article.sharedCites} cited records`}`
                : null}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
