import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getArticles, getPolicyById, getPolicies, getRuleScopes, getSiteReuse } from '@/lib/data-service';
import { getChunkReuseOverrides, getChunksManifest, getPublicPolicyChunkBundle } from '@/lib/chunks/store';
import { reuseForUrl } from '@/lib/watch-coverage/site-reuse';
import { getCourtAnswers } from '@/lib/court-answers';
import { getPublicCourtRequirements, toShownRequirement } from '@/lib/court-requirements';
import { CourtAnswersPanel } from '@/components/court-answers-panel';
import { CiteThisRecord } from '@/components/related/cite-this-record';
import { CitedInAnalysis } from '@/components/related/cited-in-analysis';
import { KeepTrack } from '@/components/related/keep-track';
import { RelatedInstruments } from '@/components/related/related-instruments';
import { WhoThisAppliesTo } from '@/components/related/who-this-applies-to';
import { citeRecord } from '@/lib/cite';
import { followsForRecord } from '@/lib/next-step';
import { relatedInstruments } from '@/lib/related-policies';
import { LegislativeProgress } from '@/components/legislation/legislative-progress';
import {
  pageAlternates,
  policyJsonLd,
  policyPageDescription,
  policyPageTitle,
  SITE_NAME,
  SITE_SHARE_IMAGE,
  SITE_URL,
} from '@/lib/site-seo';
import { getJurisdictionName, getPolicyTypeName } from '@/types';
import { PolicyDetailTabs } from './policy-detail-tabs';

export const revalidate = 3600;

export async function generateStaticParams() {
  const policies = await getPolicies();
  return policies.map((policy) => ({ id: policy.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const policy = await getPolicyById(id);
  if (!policy) return { title: 'Policy not found' };
  const title = policyPageTitle(policy);
  const description = policyPageDescription(policy);
  const url = `${SITE_URL}/policies/${policy.id}`;
  return {
    title,
    description,
    keywords: [
      ...policy.tags,
      getJurisdictionName(policy.jurisdiction),
      'Australian AI policy',
    ],
    alternates: pageAlternates(`/policies/${policy.id}`),
    openGraph: {
      type: 'article',
      url,
      title,
      description,
      siteName: SITE_NAME,
      locale: 'en_AU',
      images: [SITE_SHARE_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [SITE_SHARE_IMAGE],
    },
  };
}

export default async function PolicyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const policy = await getPolicyById(id);
  if (!policy) notFound();

  const [publicPolicies, analyses, siteReuse, scopes, overrides, chunksManifest] = await Promise.all([
    getPolicies(),
    getArticles({ citing: id }),
    getSiteReuse(),
    getRuleScopes(),
    getChunkReuseOverrides(),
    getChunksManifest(),
  ]);
  const hasIndexedChunks = chunksManifest.entries.some((entry) => entry.policyId === policy.id);
  const supersededByPolicy =
    policy.status === 'superseded' && policy.supersededBy
      ? publicPolicies.find((candidate) => candidate.id === policy.supersededBy) ?? null
      : null;
  const sourceReuse = policy.sourceUrl ? reuseForUrl(siteReuse, policy.sourceUrl) : undefined;
  const courtRequirements = policy.type === "practice_note" ? await getPublicCourtRequirements({ policyId: id }) : [];
  const courtAnswers = policy.type === 'practice_note'
    ? (await getCourtAnswers()).find((answers) => answers.policyId === policy.id)
    : undefined;
  const policyScope = scopes.find((scope) => scope.policyId === policy.id);
  const chunkBundle = await getPublicPolicyChunkBundle({
    policy,
    courtRequirements,
    ruleScope: policyScope,
    siteReuse,
    overrides,
  });

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: policyJsonLd(policy) }}
      />
      <nav aria-label="Breadcrumb" className="z-20 flex min-h-12 flex-wrap items-center gap-1.5 border-b border-border bg-background px-4 text-compact text-muted-foreground sm:px-5 lg:sticky lg:top-0 lg:rounded-t-[10px]">
        <Link href="/" className="hover:text-primary">Register</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/?jurisdiction=${encodeURIComponent(policy.jurisdiction)}`} className="hover:text-primary">
          {getJurisdictionName(policy.jurisdiction)}
        </Link>
        <span aria-hidden="true">/</span>
        <Link href={`/?type=${encodeURIComponent(policy.type)}`} className="text-foreground hover:text-primary">
          {getPolicyTypeName(policy.type)}
        </Link>
      </nav>

      <PolicyDetailTabs
        policy={policy}
        chunkBundle={chunkBundle}
        hasIndexedChunks={hasIndexedChunks}
        courtRequirements={courtRequirements.map(toShownRequirement)}
        sourceReuse={sourceReuse?.status === 'stated' ? sourceReuse : undefined}
        supersededByPolicy={supersededByPolicy ? { id: supersededByPolicy.id, title: supersededByPolicy.title } : null}
        answers={courtAnswers ? <CourtAnswersPanel answers={courtAnswers} citation={citeRecord(policy).permalink} /> : null}
        progress={policy.legislative ? <LegislativeProgress policy={{ ...policy, legislative: policy.legislative }} /> : null}
        related={
          <>
            <WhoThisAppliesTo scope={policyScope} />
            <CitedInAnalysis articles={analyses} />
            <RelatedInstruments items={relatedInstruments(policy, publicPolicies)} />
            <CiteThisRecord {...citeRecord(policy)} />
            <KeepTrack follows={followsForRecord(policy)} feed={{ href: '/feed.xml', label: 'New developments by RSS' }} />
          </>
        }
      />
    </div>
  );
}
