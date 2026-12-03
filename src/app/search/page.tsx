import type { Metadata } from 'next';
import { ClauseSearch } from '@/components/clause-search';
import { PageIntro } from '@/components/layout';
import { getChunksManifest } from '@/lib/chunks/store';
import { getPolicies } from '@/lib/data-service';
import { pageAlternates, pageSocialMeta } from '@/lib/site-seo';

export const revalidate = 3600;

const SEARCH_TITLE = 'Clause search';
const SEARCH_DESCRIPTION =
  'Search verified Australian AI laws, court practice notes, frameworks and guidance at the clause and section level, with AGLC4 pinpoint citations and official source provenance.';

export const metadata: Metadata = {
  title: SEARCH_TITLE,
  description: SEARCH_DESCRIPTION,
  alternates: pageAlternates('/search'),
  ...pageSocialMeta({
    title: SEARCH_TITLE,
    description: SEARCH_DESCRIPTION,
    path: '/search',
  }),
};

export default async function ClauseSearchPage() {
  const [policies, manifest] = await Promise.all([getPolicies(), getChunksManifest()]);
  const publicIds = new Set(policies.map((policy) => policy.id));
  const manifestPolicyCount = manifest.entries.filter((entry) => publicIds.has(entry.policyId)).length;

  return (
    <div>
      <PageIntro
        title={SEARCH_TITLE}
        description="Find specific obligations, prohibitions, definitions and section headings across verified Australian AI instruments. Results include AGLC4 pinpoint citations and licence-respecting excerpts."
      />
      <ClauseSearch
        indexedPolicyCount={policies.length}
        manifestPolicyCount={manifestPolicyCount}
      />
    </div>
  );
}
