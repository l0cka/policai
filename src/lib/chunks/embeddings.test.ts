import { describe, expect, it } from 'vitest';
import {
  cosineSimilarity,
  evaluateEmbeddingParity,
  resolveLoopbackOllamaOrigin,
} from './embeddings';

describe('chunk embedding helpers', () => {
  it('enforces loopback-only Ollama URLs', () => {
    expect(resolveLoopbackOllamaOrigin('http://127.0.0.1:11434')).toBe(
      'http://127.0.0.1:11434',
    );
    expect(() => resolveLoopbackOllamaOrigin('https://remote.example/api')).toThrow(
      /non-loopback/i,
    );
  });

  it('computes cosine similarity and parity threshold accurately', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 6);

    const pass = evaluateEmbeddingParity(
      [[1, 0.01], [0.5, 0.5]],
      [[1, 0.011], [0.5, 0.501]],
      0.995,
    );
    expect(pass.passed).toBe(true);

    const fail = evaluateEmbeddingParity(
      [[1, 0], [0, 1]],
      [[0.7, 0.7], [0, 1]],
      0.995,
    );
    expect(fail.passed).toBe(false);
  });
});
