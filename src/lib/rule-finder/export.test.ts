import { describe, expect, it } from 'vitest';
import { formatFoundRulesMarkdown } from './export';
import type { FinderAnswers, FinderPolicy, FoundRule, LegalForce } from './scope';

describe('formatFoundRulesMarkdown', () => {
  it('formats grouped rules with links, quotes, pinpoints, and disclaimer', () => {
    const groups: { force: LegalForce; rules: FoundRule<FinderPolicy>[] }[] = [
      {
        force: 'binding',
        rules: [
          {
            policy: {
              id: 'sample-act',
              title: 'Sample AI Act 2026',
              jurisdiction: 'federal',
              status: 'active',
            },
            rule: {
              policyId: 'sample-act',
              kind: 'rule',
              legalForce: 'binding',
              appliesTo: ['privacy_act_entity'],
              scope: {
                quote: 'Applies to APP entities.',
                pinpoint: 's 5',
                url: 'https://www.legislation.gov.au/example',
              },
              review: {
                status: 'reviewed',
                draftedBy: 'agent',
                draftedAt: '2026-11-01',
                reviewedBy: 'Daniel Alkurdi',
                reviewedAt: '2026-11-01',
              },
            },
          },
        ],
      },
    ];
    const answers: FinderAnswers = {
      audiences: new Set(['privacy_act_entity']),
      jurisdictions: new Set(['nsw']),
    };

    const markdown = formatFoundRulesMarkdown(groups, answers);
    expect(markdown).toContain('# Policai AI Rule Finder (1 rule)');
    expect(markdown).toContain('Commonwealth rules and New South Wales');
    expect(markdown).toContain('## Binding (1)');
    expect(markdown).toContain('[Sample AI Act 2026](https://policai.org/policies/sample-act)');
    expect(markdown).toContain('> "Applies to APP entities."');
    expect(markdown).toContain('[s 5](https://www.legislation.gov.au/example)');
    expect(markdown).toContain('not legal advice');
  });

  it('includes the AI use case and matched clause citations when provided', () => {
    const groups: { force: LegalForce; rules: FoundRule<FinderPolicy>[] }[] = [
      {
        force: 'binding',
        rules: [
          {
            policy: {
              id: 'sample-act',
              title: 'Sample AI Act 2026',
              jurisdiction: 'federal',
              status: 'active',
            },
            rule: {
              policyId: 'sample-act',
              kind: 'rule',
              legalForce: 'binding',
              appliesTo: ['privacy_act_entity'],
              scope: {
                quote: 'Applies to APP entities.',
                pinpoint: 's 5',
                url: 'https://www.legislation.gov.au/example',
              },
              review: {
                status: 'reviewed',
                draftedBy: 'agent',
                draftedAt: '2026-11-01',
                reviewedBy: 'Daniel Alkurdi',
                reviewedAt: '2026-11-01',
              },
            },
          },
        ],
      },
    ];
    const answers: FinderAnswers = {
      audiences: new Set(['privacy_act_entity']),
      jurisdictions: new Set([]),
      useCase: 'automated decision-making privacy notice',
    };
    const matched = new Map([
      [
        'sample-act',
        [
          {
            chunkId: 'sample-act::app-1-7',
            policyId: 'sample-act',
            policyTitle: 'Sample AI Act 2026',
            jurisdiction: 'federal',
            policyType: 'legislation',
            legalForce: 'binding',
            locator: 'APP 1.7',
            anchorSlug: 'app-1-7',
            headingPath: ['APP 1.7'],
            clauseKind: 'obligation' as const,
            reproductionTier: 'verbatim_full' as const,
            licenceLabel: 'CC-BY-4.0',
            excerpt: 'Privacy policy must include information about automated decision-making.',
            citation: 'Sample AI Act 2026, APP 1.7',
            sourceUrl: 'https://www.legislation.gov.au/example',
            sourceContentHash: 'a'.repeat(64),
            chunkHash: 'b'.repeat(64),
            score: 0.9,
          },
        ],
      ],
    ]);

    const markdown = formatFoundRulesMarkdown(groups, answers, 'https://policai.org', matched);
    expect(markdown).toContain('AI use case: automated decision-making privacy notice');
    expect(markdown).toContain(
      'Matched obligation ([APP 1.7](https://policai.org/policies/sample-act#clause-app-1-7))',
    );
    expect(markdown).toContain('automated decision-making.');
  });
});
