import Image from 'next/image';
import Link from 'next/link';
import { articleLicenceTerms } from '@/lib/article-licences';
import {
  ARTICLE_BYLINE,
  ARTICLE_DISCLOSURE,
  ARTICLE_NOTICE,
  ARTICLE_TIER_LABEL,
} from '@/lib/articles';
import { formatPolicyDate } from '@/lib/format-policy-date';
import type { ArticleCitation } from '@/lib/data-service';
import { ARTICLE_TYPE_NAMES, type ArticleImage, type ArticleType } from '@/types';

export function formatArticleDate(date: string): string {
  return formatPolicyDate({ type: 'published', date, precision: 'day' });
}

export function ArticleDate({ date, label }: { date: string; label?: string }) {
  return (
    <span>
      {label ? `${label} ` : null}
      <time dateTime={date}>{formatArticleDate(date)}</time>
    </span>
  );
}

export function ArticleTypeLabel({ type }: { type: ArticleType }) {
  return (
    <p className="label text-muted-foreground">
      {ARTICLE_TYPE_NAMES[type]}
    </p>
  );
}

export function AnalysisTierLabel({ type }: { type: ArticleType }) {
  return (
    <p className="flex flex-wrap items-center gap-2 label">
      <span className="inline-flex h-5 items-center rounded-full border border-primary/25 bg-secondary px-2 font-medium text-primary">
        {ARTICLE_TIER_LABEL}
      </span>
      <span className="text-muted-foreground">{ARTICLE_TYPE_NAMES[type]}</span>
    </p>
  );
}

export function ArticleBreadcrumb({ type }: { type: ArticleType }) {
  return (
    <nav
      aria-label="Breadcrumb"
      className="flex min-h-14 items-center gap-2 border-b border-border px-4 py-3 text-[0.8125rem] sm:px-5"
    >
      <Link href="/analysis" className="font-medium text-muted-foreground hover:text-foreground">
        {ARTICLE_TIER_LABEL}
      </Link>
      <span aria-hidden="true" className="text-muted-foreground">/</span>
      <span className="text-foreground">{ARTICLE_TYPE_NAMES[type]}</span>
    </nav>
  );
}

export function Byline() {
  return <span>By {ARTICLE_BYLINE}</span>;
}

export function SourceUnderReviewBanner() {
  return (
    <div
      role="status"
      className="rounded-md border border-[var(--caution)]/30 bg-[var(--status-proposed-bg)] px-4 py-3 text-sm"
    >
      <p className="font-medium text-[var(--caution)]">Source under review</p>
      <p className="mt-1 leading-6">
        A register record this piece cites is being re-checked, or is past its
        review date. An editor will re-read the record and this piece. Until
        then, check the official source before relying on what follows.
      </p>
    </div>
  );
}

export function StandardNotices() {
  return (
    <aside
      aria-label="About this piece"
      className="mt-8 space-y-2 rounded-md border border-[var(--rule-hair)] bg-muted/30 px-4 py-3 text-xs leading-5 text-muted-foreground"
    >
      <p>{ARTICLE_DISCLOSURE}</p>
      <p>{ARTICLE_NOTICE}</p>
    </aside>
  );
}

export function CitedRecords({ citations }: { citations: ArticleCitation[] }) {
  return (
    <ul className="divide-y divide-[var(--rule-hair)] text-sm">
      {citations.map((citation) => (
        <li key={citation.policyId} className="py-2.5 first:pt-0 last:pb-0">
          {citation.state === 'not_public' ? (
            <span className="text-muted-foreground">
              Register record under review
            </span>
          ) : (
            <Link
              href={`/policies/${citation.policyId}`}
              className="text-primary underline underline-offset-4 hover:no-underline"
            >
              {citation.title ?? citation.policyId}
            </Link>
          )}
          {citation.state === 'review_due' ? (
            <span className="ml-2 text-xs text-[var(--caution)]">Review due</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

const EXTERNAL_LINK = 'text-primary underline underline-offset-4 hover:no-underline';

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={EXTERNAL_LINK}>
      {children}
    </a>
  );
}

export function ArticleImageAttribution({ image }: { image: ArticleImage }) {
  const terms = articleLicenceTerms(image.licence);
  return (
    <>
      <ExternalLink href={image.sourceUrl}>{image.title}</ExternalLink> by{' '}
      {image.creatorUrl ? (
        <ExternalLink href={image.creatorUrl}>{image.creator}</ExternalLink>
      ) : (
        image.creator
      )}
      , {terms?.grant ?? 'licensed under'}{' '}
      <ExternalLink href={image.licenceUrl}>{terms?.label ?? image.licence}</ExternalLink>
      {image.modifications ? <>. Modified: {image.modifications}</> : null}.
    </>
  );
}

export function ArticleLeadImage({ image }: { image: ArticleImage }) {
  return (
    <figure className="mt-4 sm:mt-5">
      <div className="aspect-[16/9] max-h-[12.5rem] w-full overflow-hidden rounded-[var(--radius-surface)] border border-[var(--rule-hair)] sm:aspect-[21/9] sm:max-h-[16rem]">
        <Image
          src={image.src}
          alt={image.alt}
          width={image.width}
          height={image.height}
          sizes="(min-width: 768px) 768px, 100vw"
          priority
          className="h-full w-full object-cover object-center"
        />
      </div>
      <figcaption className="mt-2 text-xs leading-5 text-muted-foreground">
        <ArticleImageAttribution image={image} />
      </figcaption>
    </figure>
  );
}

export function ArticleThumbnail({
  image,
  sizes,
  priority = false,
}: {
  image: ArticleImage;
  sizes: string;
  priority?: boolean;
}) {
  return (
    <div className="aspect-[3/2] w-full overflow-hidden rounded-[var(--radius-surface)] border border-[var(--rule-hair)]">
      <Image
        src={image.src}
        alt={image.alt}
        width={image.width}
        height={image.height}
        sizes={sizes}
        priority={priority}
        className="h-full w-full object-cover"
      />
    </div>
  );
}
