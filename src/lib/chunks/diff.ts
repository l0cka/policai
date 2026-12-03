import { boundPinpointExcerpt } from './licence';
import type {
  ChunkDiffChange,
  PolicyChunk,
  PolicyChunkBundle,
  PolicyChunkDiff,
} from './types';

function tokenize(value: string): Set<string> {
  const words = value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3);
  return new Set(words);
}

function jaccardSimilarity(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 && right.size === 0) return 1;
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const token of left) {
    if (right.has(token)) intersection += 1;
  }
  const union = left.size + right.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function excerptOf(chunk: PolicyChunk): string {
  return boundPinpointExcerpt(chunk.excerpt || chunk.text || '');
}

export function diffChunkBundles(
  previous: PolicyChunkBundle,
  next: PolicyChunkBundle,
  generatedAt: string = new Date().toISOString(),
): PolicyChunkDiff {
  const unmatchedPrev = new Map<string, PolicyChunk>();
  const unmatchedNext = new Map<string, PolicyChunk>();

  const prevByHash = new Map<string, PolicyChunk[]>();
  for (const chunk of previous.chunks) {
    const list = prevByHash.get(chunk.chunkHash) ?? [];
    list.push(chunk);
    prevByHash.set(chunk.chunkHash, list);
  }

  for (const chunk of next.chunks) {
    const exactList = prevByHash.get(chunk.chunkHash);
    if (exactList && exactList.length > 0) {
      exactList.shift();
      continue;
    }
    unmatchedNext.set(chunk.id, chunk);
  }

  for (const list of prevByHash.values()) {
    for (const chunk of list) {
      unmatchedPrev.set(chunk.id, chunk);
    }
  }

  const modified: ChunkDiffChange[] = [];

  for (const [nextId, nextChunk] of [...unmatchedNext.entries()]) {
    const sameLocator = [...unmatchedPrev.values()].find(
      (prevChunk) =>
        prevChunk.locator.toLowerCase() === nextChunk.locator.toLowerCase(),
    );
    if (!sameLocator) continue;
    unmatchedPrev.delete(sameLocator.id);
    unmatchedNext.delete(nextId);
    modified.push({
      locator: nextChunk.locator,
      headingPath: nextChunk.headingPath,
      previousChunkHash: sameLocator.chunkHash,
      newChunkHash: nextChunk.chunkHash,
      previousExcerpt: excerptOf(sameLocator),
      newExcerpt: excerptOf(nextChunk),
    });
  }

  const prevTokens = new Map<string, Set<string>>();
  for (const [id, chunk] of unmatchedPrev.entries()) {
    prevTokens.set(id, tokenize(chunk.text ?? chunk.excerpt));
  }

  for (const [nextId, nextChunk] of [...unmatchedNext.entries()]) {
    const nextTokenSet = tokenize(nextChunk.text ?? nextChunk.excerpt);
    const nextTopHeading = (nextChunk.headingPath[0] ?? '').toLowerCase();
    let bestMatch: { chunk: PolicyChunk; score: number } | null = null;
    for (const prevChunk of unmatchedPrev.values()) {
      const prevTopHeading = (prevChunk.headingPath[0] ?? '').toLowerCase();
      if (nextTopHeading && prevTopHeading && nextTopHeading !== prevTopHeading) {
        continue;
      }
      const score = jaccardSimilarity(
        prevTokens.get(prevChunk.id) ?? new Set(),
        nextTokenSet,
      );
      if (score >= 0.55 && (!bestMatch || score > bestMatch.score)) {
        bestMatch = { chunk: prevChunk, score };
      }
    }
    if (!bestMatch) continue;
    unmatchedPrev.delete(bestMatch.chunk.id);
    unmatchedNext.delete(nextId);
    modified.push({
      locator: nextChunk.locator,
      headingPath: nextChunk.headingPath,
      previousChunkHash: bestMatch.chunk.chunkHash,
      newChunkHash: nextChunk.chunkHash,
      previousExcerpt: excerptOf(bestMatch.chunk),
      newExcerpt: excerptOf(nextChunk),
    });
  }

  const added: ChunkDiffChange[] = [...unmatchedNext.values()]
    .sort((a, b) => a.sequence - b.sequence)
    .map((chunk) => ({
      locator: chunk.locator,
      headingPath: chunk.headingPath,
      newChunkHash: chunk.chunkHash,
      newExcerpt: excerptOf(chunk),
    }));

  const removed: ChunkDiffChange[] = [...unmatchedPrev.values()]
    .sort((a, b) => a.sequence - b.sequence)
    .map((chunk) => ({
      locator: chunk.locator,
      headingPath: chunk.headingPath,
      previousChunkHash: chunk.chunkHash,
      previousExcerpt: excerptOf(chunk),
    }));

  return {
    policyId: next.policyId,
    previousSourceHash: previous.sourceContentHash,
    newSourceHash: next.sourceContentHash,
    generatedAt,
    added,
    removed,
    modified,
  };
}
