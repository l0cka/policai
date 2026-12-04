import { describe, expect, it } from 'vitest'
import { buildPolicy, buildTimelineEvent } from '@/test/factories'
import type { Policy } from '@/types'
import {
  policyRevisionHash,
  revisionHash,
  timelineRevisionHash,
} from './policy-revision'

const ISO = '2025-01-01T00:00:00.000Z'

describe('revisionHash', () => {
  it('produces a stable 64-character hex digest', () => {
    const value = { id: 'policy-1', tags: ['ai', 'ethics'] }
    expect(revisionHash(value)).toMatch(/^[0-9a-f]{64}$/)
    expect(revisionHash(value)).toBe(revisionHash({ id: 'policy-1', tags: ['ai', 'ethics'] }))
    expect(revisionHash({ id: 'policy-2' })).not.toBe(revisionHash({ id: 'policy-1' }))
  })

  it('ignores key insertion order at every depth', () => {
    const left = {
      id: 'p1',
      nested: { zeta: 'z', alpha: { deep: true, list: [1, 2] } },
      tags: ['a'],
    }
    const right = {
      tags: ['a'],
      nested: { alpha: { list: [1, 2], deep: true }, zeta: 'z' },
      id: 'p1',
    }
    expect(revisionHash(left)).toBe(revisionHash(right))
  })

  it('treats a Date as its ISO string at every depth', () => {
    const at = new Date('2025-06-01T12:30:00.000Z')
    expect(revisionHash({ at })).toBe(revisionHash({ at: '2025-06-01T12:30:00.000Z' }))
    expect(revisionHash({ list: [{ at }] })).toBe(
      revisionHash({ list: [{ at: '2025-06-01T12:30:00.000Z' }] }),
    )
  })

  it('treats an undefined-valued key as absent at every depth', () => {
    expect(revisionHash({ a: 1, b: undefined })).toBe(revisionHash({ a: 1 }))
    expect(revisionHash({ a: 1, nested: { b: undefined, c: 2 } })).toBe(
      revisionHash({ a: 1, nested: { c: 2 } }),
    )
  })

  it('treats a function value as absent', () => {
    expect(revisionHash({ a: 1, fn: () => 1 })).toBe(revisionHash({ a: 1 }))
  })

  it('keeps array order significant', () => {
    expect(revisionHash({ tags: ['ai', 'ethics'] })).not.toBe(
      revisionHash({ tags: ['ethics', 'ai'] }),
    )
  })

  it('separates values that differ in type or content', () => {
    expect(revisionHash({ a: 1 })).not.toBe(revisionHash({ a: '1' }))
    expect(revisionHash({ a: 0 })).not.toBe(revisionHash({ a: false }))
    expect(revisionHash(null)).not.toBe(revisionHash({}))
  })
})

describe('policyRevisionHash', () => {
  it('hashes Date-typed record fields the same as their string form', () => {
    const stringForm = buildPolicy({
      effectiveDate: ISO,
      createdAt: ISO,
      updatedAt: ISO,
      dates: [{ type: 'effective', date: ISO, precision: 'day', primary: true }],
    })
    const dateForm = buildPolicy({
      effectiveDate: new Date(ISO),
      createdAt: new Date(ISO),
      updatedAt: new Date(ISO),
      dates: [{ type: 'effective', date: new Date(ISO), precision: 'day', primary: true }],
    })
    expect(policyRevisionHash(dateForm)).toBe(policyRevisionHash(stringForm))
  })

  it('hashes a key-reordered copy of the record identically', () => {
    const policy = buildPolicy()
    const reordered = Object.fromEntries(
      Object.entries(policy)
        .reverse()
        .map(([key, value]) => [key, value]),
    )
    expect(policyRevisionHash(reordered as Policy)).toBe(policyRevisionHash(policy))
  })

  it('does not mutate the record it hashes', () => {
    const policy = buildPolicy({
      verification: {
        status: 'verified',
        checkedAt: '2026-07-10T00:00:00.000Z',
        checkedBy: 'test-reviewer',
        method: 'manual',
        lastSourceAuditAt: '2026-12-01T00:00:00.000Z',
        source: {
          url: 'https://example.gov.au/policies/national-ai-ethics-framework',
          contentHash: 'a'.repeat(64),
        },
      },
    })
    const before = structuredClone(policy)
    policyRevisionHash(policy)
    expect(policy).toEqual(before)
    expect(policy.verification.lastSourceAuditAt).toBe('2026-12-01T00:00:00.000Z')
  })

  it('treats a date source of undefined as absent', () => {
    const explicit = buildPolicy({
      dates: [
        {
          type: 'effective',
          date: '2025-01-01',
          precision: 'day',
          primary: true,
          source: undefined,
        },
      ],
    })
    const absent = buildPolicy({
      dates: [{ type: 'effective', date: '2025-01-01', precision: 'day', primary: true }],
    })
    expect(policyRevisionHash(explicit)).toBe(policyRevisionHash(absent))
  })

  it('changes the hash when an editorial field changes', () => {
    const policy = buildPolicy()
    const base = policyRevisionHash(policy)
    expect(policyRevisionHash(buildPolicy({ status: 'superseded', supersededBy: 'policy-2' }))).not.toBe(base)
    expect(policyRevisionHash(buildPolicy({ content: 'Revised body.' }))).not.toBe(base)
    expect(
      policyRevisionHash(buildPolicy({ verification: { ...policy.verification, status: 'stale' } })),
    ).not.toBe(base)
    expect(
      policyRevisionHash(
        buildPolicy({ verification: { ...policy.verification, checkedAt: '2026-12-01T00:00:00.000Z' } }),
      ),
    ).not.toBe(base)
  })
})

describe('timelineRevisionHash', () => {
  it('hashes a Date-typed event date the same as its ISO string', () => {
    const textual = buildTimelineEvent({ date: '2025-02-01T00:00:00.000Z' })
    const dated = buildTimelineEvent({ date: new Date('2025-02-01T00:00:00.000Z') })
    expect(timelineRevisionHash(dated)).toBe(timelineRevisionHash(textual))
  })
})