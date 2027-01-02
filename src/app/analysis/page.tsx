import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import {
  AnalysisTypeFilter,
  AnalysisTypeNav,
  type AnalysisTypeCounts,
} from '@/components/analysis-type-filter';
import { PageIntro } from '@/components/layout';
import {
  ArticleDate,
  ArticleThumbnail,
  Byline,
} from '@/components/analysis';
import { ARTICLE_TYPE_NAMES, ARTICLE_TYPES } from '@/types';
import { getArticles } from '@/lib/data-service';
import { pageAlternates, pageSocialMeta } from '@/lib/site-seo';

export const revalidate = 3600;

const ANALYSIS_TITLE = 'Analysis of Australian AI policy';
const ANALYSIS_DESCRIPTION =
  "Policai's own analysis for practitioners: weekly briefings, instrument notes and explainers, each citing the verified register and official sources.";

export const metadata: Metadata = {
  title: ANALYSIS_TITLE,
  description: ANALYSIS_DESCRIPTION,
  alternates: pageAlternates('/analysis'),
  ...pageSocialMeta({
    title: ANALYSIS_TITLE,
    description: ANALYSIS_DESCRIPTION,
    path: '/analysis',
  }),
};

export default async function AnalysisPage() {
  const articles = await getArticles();
  const typeCounts = ARTICLE_TYPES.reduce<AnalysisTypeCounts>((counts, type) => {
    counts[type] = articles.filter((article) => article.type === type).length;
    return counts;
  }, {});

  return (
    <div>
      <PageIntro
        title="Analysis"
        meta={`${articles.length} ${articles.length === 1 ? 'piece' : 'pieces'}`}
        description="Written pieces signed by Policai. They are Policai's analysis, separate from the verified register and from automated developments. Every factual claim cites a verified register record or an official source."
      />

      <Suspense fallback={<AnalysisTypeNav />}>
        <AnalysisTypeFilter typeCounts={typeCounts} totalCount={articles.length} />
      </Suspense>

      {articles.length > 0 ? (
        <div>
          {articles.map((article, index) => (
            <article
              key={article.slug}
              data-article-type={article.type}
              className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-[var(--rule-hair)] px-4 py-2 max-md:flex max-md:flex-wrap max-md:gap-x-2 max-md:py-4 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5 md:grid-cols-[minmax(0,1fr)_auto_7.5rem_4.5rem]"
            >
              <div className="min-w-0 max-md:basis-full">
                <h2 className="max-md:text-pretty max-md:leading-snug">
                  <Link
                    href={`/analysis/${article.slug}`}
                    className="text-compact font-medium leading-5 text-foreground max-md:text-[1.0625rem] max-md:leading-snug transition-colors hover:text-primary"
                  >
                    {article.title}
                  </Link>
                </h2>
                <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs leading-5 text-muted-foreground xl:flex-nowrap xl:whitespace-nowrap">
                  <span className="shrink-0 max-md:hidden"><Byline /></span>
                  {article.updatedAt ? (
                    <>
                      <span aria-hidden="true" className="max-md:hidden">·</span>
                      <span className="shrink-0"><ArticleDate label="Updated" date={article.updatedAt} /></span>
                    </>
                  ) : null}
                  {article.sourceUnderReview ? (
                    <>
                      <span aria-hidden="true" className="max-md:hidden">·</span>
                      <span className="shrink-0 text-[var(--caution)]">Source under review</span>
                    </>
                  ) : null}
                  <span aria-hidden="true" className="hidden xl:inline">·</span>
                  <span className="line-clamp-2 basis-full whitespace-normal max-md:mt-1 max-md:text-sm max-md:leading-[1.45] lg:line-clamp-1 xl:block xl:min-w-0 xl:flex-1 xl:basis-auto xl:truncate">
                    {article.summary}
                  </span>
                </p>
              </div>
              <span className="col-start-1 row-start-2 inline-flex h-[22px] w-fit items-center rounded-full border border-border px-2 text-xs text-muted-foreground md:col-start-auto md:row-start-auto">
                {ARTICLE_TYPE_NAMES[article.type]}
              </span>
              <p className="col-start-2 row-start-1 self-center text-right text-xs tabular-nums text-muted-foreground md:col-start-auto md:row-start-auto md:self-center md:pt-0">
                <ArticleDate date={article.publishedAt} />
              </p>
              {article.image ? (
                <Link href={`/analysis/${article.slug}`} tabIndex={-1} aria-hidden="true" className="hidden w-[4.5rem] md:block">
                  <ArticleThumbnail
                    image={article.image}
                    sizes="72px"
                    priority={index === articles.findIndex((candidate) => candidate.image)}
                  />
                </Link>
              ) : (
                <span aria-hidden="true" className="hidden md:block" />
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="border-b border-[var(--rule-hair)] px-4 py-10 text-center sm:px-5">
          <p className="text-compact font-medium">No published analysis yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            The <Link href="/" className="text-primary underline underline-offset-4">register</Link> and{' '}
            <Link href="/this-week" className="text-primary underline underline-offset-4">this week</Link> stay current in the meantime.
          </p>
        </div>
      )}

      <p className="px-4 py-3 text-xs text-muted-foreground sm:px-5">
        Subscribe with the <a href="/analysis/feed.xml" className="text-primary underline underline-offset-4">analysis feed</a>.
      </p>
    </div>
  );
}
