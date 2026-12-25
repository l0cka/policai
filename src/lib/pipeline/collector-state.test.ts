/* @vitest-environment node */

import { describe, expect, it } from 'vitest';
import { collectorMemory, type CollectionFiles } from '../../../scripts/collector-state';

function files(lastCollectedAt: string | null, ids: string[], seen: string): CollectionFiles {
  return {
    watchState: { seen: { [seen]: {} } },
    meta: { lastCollectedAt },
    developments: ids.map((id) => ({ id })),
    sourceReviews: ids.map((id) => ({ id: `review-${id}` })),
  } as unknown as CollectionFiles;
}

const main = files('2026-12-16T19:31:48.681Z', ['a'], 'main');

describe('collectorMemory', () => {
  it('takes the watch state and unmerged findings from the newest branch', () => {
    const memory = collectorMemory(main, files('2026-12-24T19:34:46.370Z', ['a', 'b'], 'branch'));
    expect(memory.from).toBe('branch');
    expect(Object.keys(memory.watchState.seen)).toEqual(['branch']);
    expect(memory.outbox.developments.map((item) => item.id)).toEqual(['b']);
    expect(memory.outbox.sourceReviews.map((item) => item.id)).toEqual(['review-b']);
  });

  it('carries nothing over once that branch has merged', () => {
    const merged = files('2026-12-24T19:34:46.370Z', ['a', 'b'], 'branch');
    expect(collectorMemory(merged, merged).outbox).toEqual({ developments: [], sourceReviews: [] });
  });

  it('ignores a branch older than the last collection on main', () => {
    const memory = collectorMemory(main, files('2026-12-10T19:31:20.344Z', ['a', 'old'], 'branch'));
    expect(memory.from).toBe('main');
    expect(memory.outbox.developments).toEqual([]);
  });

  it('uses main when there is no collection branch', () => {
    expect(collectorMemory(main, null).from).toBe('main');
  });
});
