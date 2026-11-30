import Link from 'next/link';
import { AnalysisTierLabel, ArticleDate } from '@/components/analysis';
import type { ArticleType } from '@/types';

export type CitingArticle = {
  slug: string;
  title: string;
  type: ArticleType;
  publishedAt: string;
};

export function CitedInAnalysis({ articles }: { articles: CitingArticle[] }) {
  return (
    <section aria-labelledby="cited-in-analysis" className="mt-10 max-w-[44rem] border-t-2 border-[var(--rule-heavy)] pt-4">
      <h2 id="cited-in-analysis" className="section-title mb-3">
        Analysis citing this record
      </h2>
      {articles.length === 0 ? (
        <p className="text-sm leading-6 text-muted-foreground">
          No published analysis cites this record yet.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--rule-hair)] border-y border-[var(--rule-hair)]">
          {articles.map((article) => (
            <li key={article.slug} className="py-4">
              <AnalysisTierLabel type={article.type} />
              <Link
                href={`/analysis/${article.slug}`}
                className="mt-1.5 inline-block font-display text-base leading-snug text-foreground hover:text-primary"
              >
                {article.title}
              </Link>
              <p className="mt-1 label text-muted-foreground">
                <ArticleDate label="Published" date={article.publishedAt} />
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
