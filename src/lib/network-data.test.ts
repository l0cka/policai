import { describe, expect, it } from 'vitest';
import { buildPolicy } from '@/test/factories';
import {
  buildNetworkData,
  getNetworkConnections,
} from './network-data';

describe('buildNetworkData', () => {
  it('connects records by shared themes and labels them for display', () => {
    const federalCourt = buildPolicy({
      id: 'federal-court',
      title: 'Federal Court AI guidance',
      jurisdiction: 'federal',
      themes: ['courts-tribunals', 'generative-ai', 'transparency-disclosure'],
    });
    const nswCourt = buildPolicy({
      id: 'nsw-court',
      title: 'NSW Court AI guidance',
      jurisdiction: 'nsw',
      themes: [
        'courts-tribunals',
        'generative-ai',
        'transparency-disclosure',
        'legal-practice',
      ],
    });
    const isolated = buildPolicy({
      id: 'isolated',
      title: 'Unconnected policy',
      jurisdiction: 'tas',
      themes: ['infrastructure'],
    });

    const { edges } = buildNetworkData([
      federalCourt,
      nswCourt,
      isolated,
    ]);

    expect(edges).toContainEqual(
      expect.objectContaining({
        source: 'federal-court',
        target: 'nsw-court',
        kind: 'thematic',
        crossJurisdiction: true,
        sharedThemes: [
          'Courts and tribunals',
          'Generative AI',
          'Transparency and disclosure',
        ],
      }),
    );
  });

  it('separates directed formal supersession from inferred thematic proximity', () => {
    const replacement = buildPolicy({
      id: 'replacement',
      title: 'Replacement guidance',
      themes: ['risk-assurance'],
    });
    const superseded = buildPolicy({
      id: 'superseded',
      title: 'Superseded guidance',
      status: 'superseded',
      supersededBy: 'replacement',
      themes: ['responsible-ai'],
    });

    const { nodes, edges } = buildNetworkData([
      superseded,
      replacement,
    ]);
    const formalEdge = edges.find((edge) => edge.kind === 'formal');

    expect(formalEdge).toMatchObject({
      source: 'superseded',
      target: 'replacement',
      formalRelationship: 'superseded_by',
      sharedThemes: [],
    });
    expect(getNetworkConnections('superseded', nodes, edges)).toEqual([
      expect.objectContaining({
        formalLabel: 'Superseded by',
        kinds: ['formal'],
        node: expect.objectContaining({ id: 'replacement' }),
      }),
    ]);
    expect(getNetworkConnections('replacement', nodes, edges)[0]).toMatchObject({
      formalLabel: 'Supersedes',
    });
  });
});
