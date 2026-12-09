/* @vitest-environment node */

import { describe, expect, it } from 'vitest'
import { parseApprovalSubject } from './approval-subject'
import {
  SOURCE_REVIEW_BATCH_PROPOSED_BY,
  SOURCE_REVIEW_BATCH_SIZE,
  batchCovers,
  planSourceReviewBatches,
  sourceReviewBatchSubject,
  type SourceReviewBatchEntry,
  type SourceReviewBatchLedger,
} from './source-review-batch'

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)
const ENTRIES_HASH = '36e08390d31d7d3b3cde623794fb6259c8aff81eb2107d155a9de50c1b8e79fb'
const NOW = new Date('2026-12-05T00:00:00.000Z')

function entry(id: string, proposalHash: string): SourceReviewBatchEntry {
  return { id, proposalHash }
}

function ledgerWith(...ids: string[]): SourceReviewBatchLedger {
  return {
    batches: ids.map((id) => ({
      id,
      proposedAt: NOW.toISOString(),
      proposedBy: SOURCE_REVIEW_BATCH_PROPOSED_BY,
      entries: [],
    })),
  }
}

describe('batchCovers', () => {
  const batch = { id: '2026-12-05-1', entries: [entry('r1', HASH_A), entry('r2', HASH_B)] }

  it('covers a proposal whose review id and proposalHash both match', () => {
    expect(batchCovers(batch, entry('r1', HASH_A))).toBe(true)
    expect(batchCovers(batch, entry('r2', HASH_B))).toBe(true)
  })

  it('refuses a proposal the batch never listed', () => {
    expect(batchCovers(batch, entry('r3', HASH_A))).toBe(false)
  })

  it('refuses a review id whose proposalHash moved on since the batch was signed', () => {
    expect(batchCovers(batch, entry('r1', HASH_B))).toBe(false)
  })

  it('refuses a proposalHash presented under a different review id', () => {
    expect(batchCovers(batch, entry('r9', HASH_B))).toBe(false)
  })

  it('covers nothing in an empty batch', () => {
    expect(batchCovers({ id: '2026-12-05-2', entries: [] }, entry('r1', HASH_A))).toBe(false)
  })
})

describe('sourceReviewBatchSubject', () => {
  const entries = [entry('r1', HASH_A), entry('r2', HASH_B)]

  it('is deterministic and hashes the exact entry set', () => {
    const subject = sourceReviewBatchSubject({ id: '2026-12-05-1', entries })
    expect(subject).toBe(
      sourceReviewBatchSubject({ id: '2026-12-05-1', entries: [entry('r1', HASH_A), entry('r2', HASH_B)] }),
    )
    expect(subject).toBe(`source-review-batch:2026-12-05-1:${ENTRIES_HASH}`)
  })

  it('changes with entry order or content, so one signature cannot cover another set', () => {
    const one = sourceReviewBatchSubject({ id: 'b1', entries: [entry('r1', HASH_A), entry('r2', HASH_B)] })
    const swapped = sourceReviewBatchSubject({ id: 'b1', entries: [entry('r2', HASH_B), entry('r1', HASH_A)] })
    const changed = sourceReviewBatchSubject({ id: 'b1', entries: [entry('r1', HASH_B)] })
    expect(one).not.toBe(swapped)
    expect(one).not.toBe(changed)
  })

  it('round-trips through parseApprovalSubject', () => {
    const subject = sourceReviewBatchSubject({ id: '2026-12-05-1', entries })
    expect(parseApprovalSubject(subject)).toEqual({
      kind: 'source-review-batch',
      batchId: '2026-12-05-1',
      entriesHash: ENTRIES_HASH,
    })
  })
})

describe('planSourceReviewBatches', () => {
  it('plans nothing for no entries', () => {
    expect(planSourceReviewBatches([], { batches: [] }, { now: NOW })).toEqual([])
  })

  it('splits entries into batches of the default size, keeping order', () => {
    const entries = Array.from({ length: SOURCE_REVIEW_BATCH_SIZE + 1 }, (_, i) => entry(`r${i}`, HASH_A))
    const batches = planSourceReviewBatches(entries, { batches: [] }, { now: NOW })
    expect(batches).toHaveLength(2)
    expect(batches[0].entries).toHaveLength(SOURCE_REVIEW_BATCH_SIZE)
    expect(batches[1].entries).toHaveLength(1)
    expect(batches.map((b) => b.entries.map((e) => e.id))).toEqual([
      entries.slice(0, SOURCE_REVIEW_BATCH_SIZE).map((e) => e.id),
      ['r10'],
    ])
  })

  it('honours a custom batch size and assigns sequential day ids', () => {
    const entries = [entry('r1', HASH_A), entry('r2', HASH_A), entry('r3', HASH_A)]
    const batches = planSourceReviewBatches(entries, { batches: [] }, { now: NOW, batchSize: 2 })
    expect(batches.map((b) => b.id)).toEqual(['2026-12-05-1', '2026-12-05-2'])
    expect(batches.map((b) => b.entries.map((e) => e.id))).toEqual([['r1', 'r2'], ['r3']])
  })

  it('stamps each batch with the proposal time and author', () => {
    const batches = planSourceReviewBatches([entry('r1', HASH_A)], { batches: [] }, { now: NOW })
    expect(batches[0]).toMatchObject({
      proposedAt: NOW.toISOString(),
      proposedBy: SOURCE_REVIEW_BATCH_PROPOSED_BY,
    })
  })

  it('skips a batch id already used in the ledger', () => {
    const batches = planSourceReviewBatches([entry('r1', HASH_A)], ledgerWith('2026-12-05-1'), {
      now: NOW,
      batchSize: 1,
    })
    expect(batches.map((b) => b.id)).toEqual(['2026-12-05-2'])
  })

  it('skips a run of taken ids when planning several batches', () => {
    const entries = [entry('r1', HASH_A), entry('r2', HASH_A), entry('r3', HASH_A)]
    const batches = planSourceReviewBatches(entries, ledgerWith('2026-12-05-1', '2026-12-05-2'), {
      now: NOW,
      batchSize: 2,
    })
    expect(batches.map((b) => b.id)).toEqual(['2026-12-05-3', '2026-12-05-4'])
  })

  it('leaves the ledger untouched', () => {
    const ledger = ledgerWith('2026-12-05-1')
    planSourceReviewBatches([entry('r1', HASH_A)], ledger, { now: NOW })
    expect(ledger.batches).toHaveLength(1)
  })
})