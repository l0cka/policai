/* @vitest-environment node */

import { describe, expect, it } from 'vitest'
import { PUBLISHED_RECORDS, isPublicPolicy, isPublicTimelineEvent, isPublishedDevelopment } from './published-records'
import { buildPolicy, buildTimelineEvent } from '@/test/factories'
import type { Development, Policy, PolicyDate, RecordVerification, SourceEvidence, TimelineEvent } from '@/types'

const NOW = new Date('2026-12-05T00:00:00.000Z')
const HASH = 'a'.repeat(64)
const SOURCE_URL = 'https://example.gov.au/policies/national-ai-ethics-framework'
const PDF_URL = 'https://example.gov.au/framework.pdf'
const DEV_URL = 'https://example.gov.au/new-guidance'

function verification(overrides: Partial<RecordVerification> = {}): RecordVerification {
  return {
    status: 'verified',
    checkedAt: '2026-07-10T00:00:00.000Z',
    checkedBy: 'test-reviewer',
    method: 'manual',
    source: { url: SOURCE_URL, contentHash: HASH },
    ...overrides,
  }
}

function policy(overrides: Partial<Policy> = {}): Policy {
  return buildPolicy({ verification: verification(), ...overrides })
}

function timelineEvent(overrides: Partial<TimelineEvent> = {}): TimelineEvent {
  return buildTimelineEvent({ verification: verification(), ...overrides })
}

function development(overrides: Partial<Development> = {}): Development {
  return {
    id: 'dev-guidance-abc123',
    title: 'New AI guidance',
    url: 'https://example.gov.au/new-guidance',
    sourceId: 'example',
    sourceName: 'Example',
    jurisdiction: 'federal',
    detectedAt: '2026-11-05T00:00:00.000Z',
    relevanceScore: 0.6,
    classification: 'heuristic',
    assessment: { method: 'heuristic', assessedAt: '2026-11-05T00:00:00.000Z', promptVersion: 'v1' },
    verification: verification({ source: { url: DEV_URL, contentHash: HASH } }),
    status: 'detected',
    ...overrides,
  }
}

function policyDates(source: SourceEvidence): PolicyDate[] {
  return [{ type: 'effective', date: '2025-01-01', precision: 'day', primary: true, source }]
}

describe('isPublicPolicy', () => {
  it('publishes a policy an attributable editor verified against a fingerprinted source', () => {
    expect(isPublicPolicy(policy(), NOW)).toBe(true)
  })

  it('withholds a trashed policy even though its verification is established', () => {
    expect(isPublicPolicy(policy({ status: 'trashed' }), NOW)).toBe(false)
  })

  it('publishes a superseded policy so replaced instruments stay citable', () => {
    expect(isPublicPolicy(policy({ status: 'superseded', supersededBy: 'policy-2' }), NOW)).toBe(true)
  })

  it('withholds a policy whose review was automated rather than manual', () => {
    expect(isPublicPolicy(policy({ verification: verification({ method: 'automated' }) }), NOW)).toBe(false)
  })

  it('withholds a policy with no attributable reviewer', () => {
    expect(isPublicPolicy(policy({ verification: verification({ checkedBy: '  ' }) }), NOW)).toBe(false)
  })

  it('withholds a policy whose source carries no fingerprint', () => {
    expect(isPublicPolicy(policy({ verification: verification({ source: { url: SOURCE_URL } }) }), NOW)).toBe(false)
  })

  it('keeps an aged review public so readers see Review due rather than a missing record', () => {
    const aged = new Date(NOW.getTime() - 400 * 24 * 60 * 60 * 1000).toISOString()
    expect(isPublicPolicy(policy({ verification: verification({ checkedAt: aged }) }), NOW)).toBe(true)
  })

  it('publishes a check dated just inside the clock-skew tolerance', () => {
    const skewed = new Date(NOW.getTime() + 4 * 60 * 1000).toISOString()
    expect(isPublicPolicy(policy({ verification: verification({ checkedAt: skewed }) }), NOW)).toBe(true)
  })

  it('withholds a check dated beyond the clock-skew tolerance', () => {
    const skewed = new Date(NOW.getTime() + 30 * 60 * 1000).toISOString()
    expect(isPublicPolicy(policy({ verification: verification({ checkedAt: skewed }) }), NOW)).toBe(false)
  })
})

describe('isPublicTimelineEvent', () => {
  it('publishes a timeline event an attributable editor verified', () => {
    expect(isPublicTimelineEvent(timelineEvent(), NOW)).toBe(true)
  })

  it('withholds a timeline event that was never manually verified', () => {
    expect(isPublicTimelineEvent(timelineEvent({ verification: verification({ status: 'needs_review', method: 'automated', checkedBy: undefined, source: { url: SOURCE_URL } }) }), NOW)).toBe(false)
  })

  it('keeps a timeline event public after the review interval lapses', () => {
    const aged = new Date(NOW.getTime() - 400 * 24 * 60 * 60 * 1000).toISOString()
    expect(isPublicTimelineEvent(timelineEvent({ verification: verification({ checkedAt: aged }) }), NOW)).toBe(true)
  })
})

describe('isPublishedDevelopment', () => {
  it('publishes a detected development with established verification as machine output needing review', () => {
    expect(isPublishedDevelopment(development(), NOW)).toBe(true)
  })

  it('publishes a promoted development with established verification', () => {
    expect(isPublishedDevelopment(development({ status: 'promoted' }), NOW)).toBe(true)
  })

  it('withholds a dismissed development even though its verification is established', () => {
    expect(isPublishedDevelopment(development({ status: 'dismissed', dismissalReason: 'Out of scope' }), NOW)).toBe(false)
  })

  it('withholds a detection whose verification is still machine-only', () => {
    expect(isPublishedDevelopment(development({ verification: verification({ status: 'needs_review', method: 'automated', checkedBy: undefined, source: { url: DEV_URL } }) }), NOW)).toBe(false)
  })
})

describe('PUBLISHED_RECORDS', () => {
  it('withholds the same records as the read path across all three files', () => {
    expect(PUBLISHED_RECORDS.policies.isPublished(policy({ status: 'trashed' }))).toBe(false)
    expect(PUBLISHED_RECORDS.developments.isPublished(development({ status: 'dismissed' }))).toBe(false)
    expect(PUBLISHED_RECORDS.policies.isPublished(policy())).toBe(true)
    expect(PUBLISHED_RECORDS.timeline.isPublished(timelineEvent())).toBe(true)
    expect(PUBLISHED_RECORDS.developments.isPublished(development())).toBe(true)
  })

  it('never withholds a record because the validation clock moved', () => {
    const future = '2999-01-01T00:00:00.000Z'
    const agedPolicy = policy({ verification: verification({ checkedAt: future }) })
    expect(isPublicPolicy(agedPolicy, NOW)).toBe(false)
    expect(PUBLISHED_RECORDS.policies.isPublished(agedPolicy)).toBe(true)
    expect(PUBLISHED_RECORDS.timeline.isPublished(timelineEvent({ verification: verification({ checkedAt: future }) }))).toBe(true)
    expect(PUBLISHED_RECORDS.developments.isPublished(development({ verification: verification({ checkedAt: future }) }))).toBe(true)
  })

  it('leaves the source audit time out of the policy reader content', () => {
    const audited = policy({ verification: verification({ lastSourceAuditAt: '2026-12-01T00:00:00.000Z' }) })
    expect(PUBLISHED_RECORDS.policies.readerContent(audited)).toBe(PUBLISHED_RECORDS.policies.readerContent(policy()))
  })

  it('leaves retrieval metadata out of the policy reader content', () => {
    const plain: SourceEvidence = { url: SOURCE_URL, contentHash: HASH }
    const mechanical: SourceEvidence = {
      ...plain,
      finalUrl: `${SOURCE_URL}?ref=home`,
      retrievedAt: '2026-12-04T09:00:00.000Z',
      contentType: 'text/html; charset=utf-8',
      etag: '"abc123"',
      lastModified: 'Mon, 01 Jun 2026 00:00:00 GMT',
    }
    const reFetched = policy({
      verification: verification({ source: mechanical }),
      dates: policyDates(mechanical),
    })
    const baseline = policy({ verification: verification({ source: plain }), dates: policyDates(plain) })
    expect(PUBLISHED_RECORDS.policies.readerContent(reFetched)).toBe(PUBLISHED_RECORDS.policies.readerContent(baseline))
  })

  it('keeps only the url and fingerprint of a linked document', () => {
    const linked: SourceEvidence = { url: SOURCE_URL, contentHash: HASH, linkedDocuments: [{ url: PDF_URL, contentHash: HASH }] }
    const reFetched: SourceEvidence = {
      ...linked,
      linkedDocuments: [{ url: PDF_URL, contentHash: HASH, finalUrl: `${PDF_URL}?v=2`, retrievedAt: '2026-12-04T09:00:00.000Z', contentType: 'application/pdf', etag: '"doc1"', lastModified: 'Mon, 01 Jun 2026 00:00:00 GMT' }],
    }
    const changed: SourceEvidence = { ...linked, linkedDocuments: [{ url: PDF_URL, contentHash: 'b'.repeat(64) }] }
    const read = (source: SourceEvidence) => PUBLISHED_RECORDS.policies.readerContent(policy({ verification: verification({ source }), dates: policyDates(source) }))
    expect(read(reFetched)).toBe(read(linked))
    expect(read(changed)).not.toBe(read(linked))
  })

  it('changes the policy reader content when what a reader sees changes', () => {
    const base = PUBLISHED_RECORDS.policies.readerContent(policy())
    expect(PUBLISHED_RECORDS.policies.readerContent(policy({ title: 'National AI Safety Framework' }))).not.toBe(base)
    expect(PUBLISHED_RECORDS.policies.readerContent(policy({ aiSummary: 'Guardrails for government.' }))).not.toBe(base)
    const dated = (contentHash: string) => policy({ dates: policyDates({ url: SOURCE_URL, contentHash }) })
    expect(PUBLISHED_RECORDS.policies.readerContent(dated('b'.repeat(64)))).not.toBe(PUBLISHED_RECORDS.policies.readerContent(dated(HASH)))
  })

  it('leaves the source audit time and retrieval metadata out of the timeline reader content', () => {
    const churned = timelineEvent({
      verification: verification({
        lastSourceAuditAt: '2026-12-01T00:00:00.000Z',
        source: { url: SOURCE_URL, contentHash: HASH, retrievedAt: '2026-12-04T09:00:00.000Z', etag: '"abc123"' },
      }),
    })
    expect(PUBLISHED_RECORDS.timeline.readerContent(churned)).toBe(PUBLISHED_RECORDS.timeline.readerContent(timelineEvent()))
  })

  it('changes the timeline reader content when what a reader sees changes', () => {
    const base = PUBLISHED_RECORDS.timeline.readerContent(timelineEvent())
    expect(PUBLISHED_RECORDS.timeline.readerContent(timelineEvent({ title: 'Framework announced' }))).not.toBe(base)
    expect(PUBLISHED_RECORDS.timeline.readerContent(timelineEvent({ description: 'A curated milestone.' }))).not.toBe(base)
  })

  it('leaves the source audit time and retrieval metadata out of the development reader content', () => {
    const churned = development({
      verification: verification({
        lastSourceAuditAt: '2026-12-01T00:00:00.000Z',
        source: { url: DEV_URL, contentHash: HASH, retrievedAt: '2026-12-04T09:00:00.000Z', contentType: 'text/html' },
      }),
    })
    expect(PUBLISHED_RECORDS.developments.readerContent(churned)).toBe(PUBLISHED_RECORDS.developments.readerContent(development()))
  })

  it('changes the development reader content when what a reader sees changes', () => {
    const base = PUBLISHED_RECORDS.developments.readerContent(development())
    expect(PUBLISHED_RECORDS.developments.readerContent(development({ summary: 'Draft guidance published.' }))).not.toBe(base)
    expect(PUBLISHED_RECORDS.developments.readerContent(development({ status: 'dismissed', dismissalReason: 'Out of scope' }))).not.toBe(base)
  })
})