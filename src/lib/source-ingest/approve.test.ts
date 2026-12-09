import { describe, expect, it } from 'vitest'
import { policyRevisionHash, timelineRevisionHash } from '@/lib/policy-revision'
import { buildPolicy, buildTimelineEvent } from '@/test/factories'
import type { Policy, SourceReview, TimelineEvent } from '@/types'
import {
  assertTargetRevisionApprovable,
  collisionUrlsForPolicyOwner,
  publishedPolicyReviewOwner,
  sourceIdentityMatches,
  sourceIdentityUrlsNotOwnedBy,
  timelineRelatedPolicy,
  wasPublishedFromReview,
  withProspectiveTimelineEvent,
} from './approve'

const PRIMARY_URL = 'https://example.gov.au/policies/national-ai-ethics-framework'

function buildReview(overrides: Partial<SourceReview> = {}): SourceReview {
  return {
    id: 'source-review-1',
    sourceUrl: 'https://example.gov.au/updates/national-ai-ethics-framework',
    title: 'National AI Ethics Framework update',
    entryKind: 'policy',
    status: 'pending_review',
    discoveredAt: '2026-11-01T00:00:00.000Z',
    createdBy: 'policai-collect',
    analysis: {
      isRelevant: true,
      relevanceScore: 0.9,
      suggestedType: null,
      suggestedJurisdiction: null,
      summary: 'A new official version of the framework.',
    },
    sourceEvidence: {
      url: 'https://example.gov.au/updates/national-ai-ethics-framework',
      retrievedAt: '2026-11-01T00:00:00.000Z',
    },
    proposedRecord: buildPolicy({ id: 'policy-1' }),
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('sourceIdentityMatches', () => {
  it('matches a candidate equal to the primary source URL', () => {
    expect(sourceIdentityMatches([PRIMARY_URL], PRIMARY_URL)).toBe(true)
  })

  it('matches candidates that differ only by tracking parameters or fragments', () => {
    expect(
      sourceIdentityMatches(
        [`${PRIMARY_URL}?utm_source=news`, `${PRIMARY_URL}#summary`],
        PRIMARY_URL,
      ),
    ).toBe(true)
  })

  it('matches a candidate equal to the evidence final URL after a redirect', () => {
    const evidence = {
      url: PRIMARY_URL,
      finalUrl: 'https://cdn.example.gov/framework/final',
    }
    expect(
      sourceIdentityMatches(['https://cdn.example.gov/framework/final'], PRIMARY_URL, evidence),
    ).toBe(true)
  })

  it('matches a candidate against the evidence URL when no primary URL exists', () => {
    const evidence = { url: 'https://example.gov.au/notice' }
    expect(sourceIdentityMatches(['https://example.gov.au/notice#top'], undefined, evidence)).toBe(
      true,
    )
  })

  it('returns false when no candidate shares an identity URL', () => {
    expect(
      sourceIdentityMatches(
        ['https://example.gov.au/other'],
        PRIMARY_URL,
        { url: PRIMARY_URL, finalUrl: 'https://cdn.example.gov/final' },
      ),
    ).toBe(false)
  })

  it('returns false for an empty candidate list', () => {
    expect(sourceIdentityMatches([], PRIMARY_URL, { url: PRIMARY_URL })).toBe(false)
  })

  it('returns false when neither a primary URL nor evidence exists', () => {
    expect(sourceIdentityMatches([PRIMARY_URL], undefined)).toBe(false)
  })
})

describe('sourceIdentityUrlsNotOwnedBy', () => {
  it('keeps only candidates not owned by any identity URL', () => {
    const owned = `${PRIMARY_URL}?utm_medium=email`
    const unowned = 'https://example.gov.au/press-release'
    expect(
      sourceIdentityUrlsNotOwnedBy([PRIMARY_URL, unowned, owned], PRIMARY_URL),
    ).toEqual([unowned])
  })

  it('returns an empty list when every candidate is owned', () => {
    expect(
      sourceIdentityUrlsNotOwnedBy([PRIMARY_URL, `${PRIMARY_URL}#section`], PRIMARY_URL),
    ).toEqual([])
  })

  it('returns every candidate in order when none are owned', () => {
    const candidates = [
      'https://example.gov.au/one',
      'https://example.gov.au/two',
      'https://example.gov.au/three',
    ]
    expect(sourceIdentityUrlsNotOwnedBy(candidates, PRIMARY_URL)).toEqual(candidates)
  })

  it('treats normalised variants of the evidence final URL as owned', () => {
    const evidence = {
      url: PRIMARY_URL,
      finalUrl: 'https://cdn.example.gov/framework/final',
    }
    expect(
      sourceIdentityUrlsNotOwnedBy(
        ['https://cdn.example.gov/framework/final/', 'https://example.gov.au/other'],
        PRIMARY_URL,
        evidence,
      ),
    ).toEqual(['https://example.gov.au/other'])
  })
})

describe('withProspectiveTimelineEvent', () => {
  it('appends an event with a new id without mutating the input list', () => {
    const first = buildTimelineEvent({ id: 'timeline-1' })
    const second = buildTimelineEvent({ id: 'timeline-2' })
    const prospective = buildTimelineEvent({ id: 'timeline-3', title: 'New milestone' })
    const events = [first, second]

    expect(withProspectiveTimelineEvent(events, prospective)).toEqual([
      first,
      second,
      prospective,
    ])
    expect(events).toEqual([first, second])
  })

  it('replaces an existing event in place and keeps its index', () => {
    const first = buildTimelineEvent({ id: 'timeline-1' })
    const second = buildTimelineEvent({ id: 'timeline-2', title: 'Original' })
    const replacement = buildTimelineEvent({ id: 'timeline-2', title: 'Corrected' })

    expect(withProspectiveTimelineEvent([first, second], replacement)).toEqual([
      first,
      replacement,
    ])
  })

  it('returns only the event for an empty list', () => {
    const event = buildTimelineEvent()
    expect(withProspectiveTimelineEvent([], event)).toEqual([event])
  })
})

describe('timelineRelatedPolicy', () => {
  const relatedPolicy = buildPolicy({
    id: 'policy-related',
    sourceUrl: 'https://example.gov.au/policies/ai-safety-code',
  })

  it('resolves the related policy for a new event without a collision', () => {
    const proposed = buildTimelineEvent({ id: 'timeline-2', relatedPolicyId: 'policy-related' })
    expect(
      timelineRelatedPolicy(undefined, proposed, relatedPolicy.sourceUrl, false, [relatedPolicy]),
    ).toBe(relatedPolicy)
  })

  it('returns undefined when the related policy id has no matching source URL', () => {
    const proposed = buildTimelineEvent({ id: 'timeline-2', relatedPolicyId: 'policy-related' })
    expect(
      timelineRelatedPolicy(
        undefined,
        proposed,
        'https://example.gov.au/policies/some-other-code',
        false,
        [relatedPolicy],
      ),
    ).toBeUndefined()
  })

  it('matches the related policy source URL ignoring tracking parameters', () => {
    const proposed = buildTimelineEvent({ id: 'timeline-2', relatedPolicyId: 'policy-related' })
    expect(
      timelineRelatedPolicy(
        undefined,
        proposed,
        `${relatedPolicy.sourceUrl}?utm_campaign=launch`,
        false,
        [relatedPolicy],
      ),
    ).toBe(relatedPolicy)
  })

  it('returns undefined when a tracked target already exists', () => {
    const target = buildTimelineEvent({ id: 'timeline-3', relatedPolicyId: 'policy-related' })
    const proposed = buildTimelineEvent({ id: 'timeline-4', relatedPolicyId: 'policy-related' })
    expect(
      timelineRelatedPolicy(
        target,
        proposed,
        relatedPolicy.sourceUrl,
        false,
        [relatedPolicy],
      ),
    ).toBeUndefined()
  })

  it('returns undefined when the proposal carries no related policy', () => {
    const proposed = buildTimelineEvent({ id: 'timeline-2' })
    expect(
      timelineRelatedPolicy(undefined, proposed, relatedPolicy.sourceUrl, false, [relatedPolicy]),
    ).toBeUndefined()
  })

  it('resolves when replacing a source keeps the same related policy', () => {
    const target = buildTimelineEvent({ id: 'timeline-3', relatedPolicyId: 'policy-related' })
    const proposed = buildTimelineEvent({ id: 'timeline-3', relatedPolicyId: 'policy-related' })
    expect(
      timelineRelatedPolicy(
        target,
        proposed,
        relatedPolicy.sourceUrl,
        true,
        [relatedPolicy],
      ),
    ).toBe(relatedPolicy)
  })

  it('returns undefined when a source replacement changes the related policy id', () => {
    const target = buildTimelineEvent({ id: 'timeline-3', relatedPolicyId: 'policy-related' })
    const proposed = buildTimelineEvent({ id: 'timeline-3', relatedPolicyId: 'policy-other' })
    expect(
      timelineRelatedPolicy(target, proposed, relatedPolicy.sourceUrl, true, [
        relatedPolicy,
        buildPolicy({ id: 'policy-other', sourceUrl: 'https://example.gov.au/policies/other' }),
      ]),
    ).toBeUndefined()
  })

  it('returns undefined when a source replacement drops the related policy', () => {
    const target = buildTimelineEvent({ id: 'timeline-3', relatedPolicyId: 'policy-related' })
    const proposed = buildTimelineEvent({ id: 'timeline-3' })
    expect(
      timelineRelatedPolicy(target, proposed, relatedPolicy.sourceUrl, true, [relatedPolicy]),
    ).toBeUndefined()
  })

  it('returns undefined when replacing a source without a tracked target', () => {
    const proposed = buildTimelineEvent({ id: 'timeline-2', relatedPolicyId: 'policy-related' })
    expect(
      timelineRelatedPolicy(undefined, proposed, relatedPolicy.sourceUrl, true, [relatedPolicy]),
    ).toBeUndefined()
  })

  it('returns undefined when the related policy id is unknown', () => {
    const proposed = buildTimelineEvent({ id: 'timeline-2', relatedPolicyId: 'policy-missing' })
    expect(
      timelineRelatedPolicy(undefined, proposed, relatedPolicy.sourceUrl, false, [relatedPolicy]),
    ).toBeUndefined()
  })
})

describe('collisionUrlsForPolicyOwner', () => {
  const ownerPolicy = buildPolicy({
    id: 'policy-owner',
    sourceUrl: 'https://example.gov.au/policies/owned-policy',
  })

  it('returns every collision URL when no related policy is known', () => {
    const urls = ['https://example.gov.au/policies/owned-policy', 'https://example.gov.au/other']
    expect(collisionUrlsForPolicyOwner(urls, undefined, 'policy-owner')).toEqual(urls)
  })

  it('returns every collision URL when the owner is a different policy', () => {
    const urls = ['https://example.gov.au/policies/owned-policy']
    expect(collisionUrlsForPolicyOwner(urls, ownerPolicy, 'policy-other')).toEqual(urls)
  })

  it('removes the owner policy source URL when the owner is the related policy', () => {
    const urls = [
      'https://example.gov.au/policies/owned-policy',
      'https://example.gov.au/policies/another',
    ]
    expect(collisionUrlsForPolicyOwner(urls, ownerPolicy, 'policy-owner')).toEqual([
      'https://example.gov.au/policies/another',
    ])
  })

  it('removes normalised variants of the owner source URL', () => {
    const urls = [
      'https://example.gov.au/policies/owned-policy#detail',
      'https://example.gov.au/policies/another',
    ]
    expect(collisionUrlsForPolicyOwner(urls, ownerPolicy, 'policy-owner')).toEqual([
      'https://example.gov.au/policies/another',
    ])
  })

  it('returns the input list unchanged when the owner matches but no related policy exists', () => {
    const urls = ['https://example.gov.au/policies/owned-policy']
    expect(collisionUrlsForPolicyOwner(urls, undefined, undefined)).toEqual(urls)
  })
})

describe('publishedPolicyReviewOwner', () => {
  it('returns the proposed record id for a published policy review', () => {
    const review = buildReview({
      entryKind: 'policy',
      status: 'published',
      proposedRecord: buildPolicy({ id: 'policy-published' }),
    })
    expect(publishedPolicyReviewOwner(review)).toBe('policy-published')
  })

  it('returns undefined for a policy review that is not published', () => {
    expect(publishedPolicyReviewOwner(buildReview({ status: 'approved' }))).toBeUndefined()
    expect(publishedPolicyReviewOwner(buildReview({ status: 'pending_review' }))).toBeUndefined()
    expect(publishedPolicyReviewOwner(buildReview({ status: 'rejected' }))).toBeUndefined()
  })

  it('returns undefined for a published timeline event review', () => {
    const review = buildReview({
      entryKind: 'timeline_event',
      status: 'published',
      proposedRecord: buildTimelineEvent({ id: 'timeline-published' }),
    })
    expect(publishedPolicyReviewOwner(review)).toBeUndefined()
  })
})

describe('assertTargetRevisionApprovable', () => {
  const targetPolicy = buildPolicy({ id: 'policy-target' })
  const currentHash = policyRevisionHash(targetPolicy)

  it('passes when the staged base hash matches the current policy', () => {
    const review = buildReview({ targetPolicyBaseRevisionHash: currentHash })
    expect(() => assertTargetRevisionApprovable(review, targetPolicy, {})).not.toThrow()
  })

  it('throws when the target drifted and no reviewed proposal was provided', () => {
    const review = buildReview({ targetPolicyBaseRevisionHash: 'stale-base-hash' })
    expect(() => assertTargetRevisionApprovable(review, targetPolicy, {})).toThrow(
      /Target policy changed after this update was staged/,
    )
  })

  it('throws when the target drifted and the proposal carries no expected hash', () => {
    const review = buildReview({ targetPolicyBaseRevisionHash: 'stale-base-hash' })
    expect(() =>
      assertTargetRevisionApprovable(review, targetPolicy, { proposedRecord: buildPolicy() }),
    ).toThrow(/Target policy changed after this update was staged/)
  })

  it('passes when a drifted target is rebased with a reviewed proposal and the current expected hash', () => {
    const review = buildReview({ targetPolicyBaseRevisionHash: 'stale-base-hash' })
    expect(() =>
      assertTargetRevisionApprovable(review, targetPolicy, {
        proposedRecord: buildPolicy(),
        expectedTargetRevisionHash: currentHash,
      }),
    ).not.toThrow()
  })

  it('throws when the expected hash does not match the current policy', () => {
    const review = buildReview({ targetPolicyBaseRevisionHash: currentHash })
    expect(() =>
      assertTargetRevisionApprovable(review, targetPolicy, {
        expectedTargetRevisionHash: 'stale-expected-hash',
      }),
    ).toThrow(/Expected target revision does not match the current policy/)
  })

  it('reports the stale expected hash before the staged-base drift message', () => {
    const review = buildReview({ targetPolicyBaseRevisionHash: 'stale-base-hash' })
    expect(() =>
      assertTargetRevisionApprovable(review, targetPolicy, {
        proposedRecord: buildPolicy(),
        expectedTargetRevisionHash: 'stale-expected-hash',
      }),
    ).toThrow(/^Expected target revision does not match the current policy/)
  })
})

describe('wasPublishedFromReview', () => {
  it('reports a policy as already published when revisions are identical', () => {
    const existing = buildPolicy({ id: 'policy-1' })
    expect(wasPublishedFromReview(existing, buildPolicy({ id: 'policy-1' }))).toBe(true)
  })

  it('reports a policy as changed when its content differs', () => {
    const existing = buildPolicy({ id: 'policy-1' })
    expect(
      wasPublishedFromReview(existing, buildPolicy({ id: 'policy-1', title: 'Renamed framework' })),
    ).toBe(false)
  })

  it('reports mixed record kinds as never published', () => {
    const policy: Policy = buildPolicy()
    const event: TimelineEvent = buildTimelineEvent()
    expect(wasPublishedFromReview(policy, event)).toBe(false)
    expect(wasPublishedFromReview(event, policy)).toBe(false)
  })

  it('reports a timeline event as already published when revisions are identical', () => {
    const existing = buildTimelineEvent({ id: 'timeline-1' })
    expect(wasPublishedFromReview(existing, buildTimelineEvent({ id: 'timeline-1' }))).toBe(true)
  })

  it('reports a timeline event as changed when its content differs', () => {
    const existing = buildTimelineEvent({ id: 'timeline-1' })
    expect(
      wasPublishedFromReview(
        existing,
        buildTimelineEvent({ id: 'timeline-1', title: 'Renamed milestone' }),
      ),
    ).toBe(false)
  })

  it('compares policies with the policy revision hash and events with the timeline hash', () => {
    const policy = buildPolicy({ id: 'shared-content' })
    const event = buildTimelineEvent({ id: 'shared-content' })
    expect(policyRevisionHash(policy)).not.toBe(timelineRevisionHash(event))
    expect(wasPublishedFromReview(policy, buildPolicy({ id: 'shared-content' }))).toBe(true)
    expect(wasPublishedFromReview(event, buildTimelineEvent({ id: 'shared-content' }))).toBe(true)
  })
})