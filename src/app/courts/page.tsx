import type { Metadata } from 'next';
import { CourtsAnalysis } from '@/components/courts-analysis';
import { CourtAnswersComparison } from '@/components/court-answers-comparison';
import { CourtsBrowser } from '@/components/courts-browser';
import { datesWithoutSources } from '@/lib/client-records';
import { getCourtAnswers, toComparisonRow } from '@/lib/court-answers';
import { getPublicCourtRequirements } from '@/lib/court-requirements';
import {
  analysesByCourtPolicy,
  courtFocusedAnalyses,
  relatedByCourtPolicy,
} from '@/lib/court-cross-links';
import { getArticles, getPolicies } from '@/lib/data-service';
import { pageAlternates, pageSocialMeta } from '@/lib/site-seo';

export const revalidate = 3600;

const COURTS_TITLE = 'Court and tribunal AI guidance';
const COURTS_DESCRIPTION =
  'Compare what Australian courts and tribunals ask when you use AI: disclosure, affidavits, confidential material and checking, with the wording behind each answer.';

export const metadata: Metadata = {
  title: COURTS_TITLE,
  description: COURTS_DESCRIPTION,
  alternates: pageAlternates('/courts'),
  ...pageSocialMeta({
    title: COURTS_TITLE,
    description: COURTS_DESCRIPTION,
    path: '/courts',
  }),
};

export default async function CourtsPage() {
  const [policies, publicPolicies, requirements, articles, courtAnswers] = await Promise.all([
    getPolicies({ type: 'practice_note' }),
    getPolicies(),
    getPublicCourtRequirements(),
    getArticles(),
    getCourtAnswers(),
  ]);
  const courtIds = new Set(policies.map((policy) => policy.id));
  const courtAnalyses = courtFocusedAnalyses(articles, courtIds);
  const analysesByPolicy = analysesByCourtPolicy(articles, courtIds);
  const relatedByPolicy = relatedByCourtPolicy(policies, publicPolicies);

  return (
    <CourtsBrowser
      policies={policies.map(({ verification, ...policy }) => ({
        ...policy,
        dates: datesWithoutSources(policy.dates),
        verification: { status: verification.status, checkedAt: verification.checkedAt },
      }))}
      requirements={requirements.map(({ id, policyId, actor }) => ({ id, policyId, actor }))}
      analysesByPolicy={analysesByPolicy}
      relatedByPolicy={relatedByPolicy}
      comparison={<CourtAnswersComparison rows={courtAnswers.map(toComparisonRow)} />}
      analysis={<CourtsAnalysis articles={courtAnalyses} />}
    />
  );
}
