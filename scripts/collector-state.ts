/**
 * Rebuilds the collector's memory for a run that starts on a clean machine.
 *
 * Every collection branch carries the watch state the run ended with and every
 * finding main lacked, so the newest branch is the memory. Main's copy is used
 * when the branch is missing or older than main's last collection.
 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { cliRun, parseCli } from '../src/lib/cli-args';
import { writeJsonFile } from '../src/lib/file-store';
import type { WatchState } from '../src/lib/pipeline/collect';
import type { CollectionMeta, Development, SourceReview } from '../src/types';
import { notOn, type Outbox } from './collect-run';

export interface CollectionFiles {
  watchState: WatchState;
  meta: Pick<CollectionMeta, 'lastCollectedAt'>;
  developments: Development[];
  sourceReviews: SourceReview[];
}

export function collectorMemory(
  main: CollectionFiles,
  branch: CollectionFiles | null,
): { from: 'main' | 'branch'; watchState: WatchState; outbox: Outbox } {
  const newest =
    branch && Date.parse(branch.meta.lastCollectedAt ?? '') >= Date.parse(main.meta.lastCollectedAt ?? '')
      ? branch
      : main;
  return {
    from: newest === main ? 'main' : 'branch',
    watchState: newest.watchState,
    outbox: {
      developments: notOn(main.developments, newest.developments),
      sourceReviews: notOn(main.sourceReviews, newest.sourceReviews),
    },
  };
}

const FILES = {
  watchState: 'data/watch-state.json',
  meta: 'public/data/meta.json',
  developments: 'data/developments.json',
  sourceReviews: 'data/source-reviews.json',
} as const;

async function readFiles(read: (file: string) => Promise<unknown>): Promise<CollectionFiles> {
  const [watchState, meta, developments, sourceReviews] = await Promise.all(
    [FILES.watchState, FILES.meta, FILES.developments, FILES.sourceReviews].map(read),
  );
  return { watchState, meta, developments, sourceReviews } as CollectionFiles;
}

async function main() {
  const { values: { out, ref } } = cliRun(
    parseCli(
      'npx tsx scripts/collector-state.ts',
      {
        out: { type: 'string', value: '<dir>', required: true, help: 'folder to write watch-state.json and outbox.json to' },
        ref: { type: 'string', value: '<commit>', help: 'newest collection branch, already fetched' },
      },
      process.argv.slice(2),
    ),
  );
  const root = process.cwd();
  const memory = collectorMemory(
    await readFiles(async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8'))),
    ref
      ? await readFiles(async (file) =>
          JSON.parse(
            execFileSync('git', ['show', `${ref}:${file}`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }),
          ),
        )
      : null,
  );
  await writeJsonFile(path.join(out, 'watch-state.json'), memory.watchState);
  await writeJsonFile(path.join(out, 'outbox.json'), memory.outbox);
  console.log(
    `[collector-state] from ${memory.from}: ${memory.outbox.developments.length} developments and ` +
      `${memory.outbox.sourceReviews.length} reviews main lacks`,
  );
}

if (process.argv[1]?.endsWith('collector-state.ts')) {
  main().catch((error) => {
    console.error('[collector-state] Fatal:', error);
    process.exitCode = 1;
  });
}
