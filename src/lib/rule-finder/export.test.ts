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
});
