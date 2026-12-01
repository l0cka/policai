// @vitest-environment node
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listBundledDir, readBundledFile } from './bundled-files';

const BUNDLED_FILES_KEY = Symbol.for('policai.bundledFiles');

type GlobalWithBundle = typeof globalThis & { [BUNDLED_FILES_KEY]?: string };

const globalWithBundle = globalThis as GlobalWithBundle;

describe('bundled-files', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete globalWithBundle[BUNDLED_FILES_KEY];
  });

  it('returns undefined off Cloudflare Workers', async () => {
    globalWithBundle[BUNDLED_FILES_KEY] = JSON.stringify({ 'data/policies.json': '[]' });
    expect(await readBundledFile(path.join(process.cwd(), 'data/policies.json'))).toBeUndefined();
    expect(await listBundledDir(path.join(process.cwd(), 'data'))).toBeUndefined();
  });

  it('throws on Workers when no Text bundle is registered', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
    await expect(readBundledFile(path.join(process.cwd(), 'data/policies.json'))).rejects.toThrow(
      'bundled data: no Text bundle registered',
    );
  });

  it('reads files, lists direct children, and lazy-parses once per isolate on Workers', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
    const parseSpy = vi.spyOn(JSON, 'parse');
    globalWithBundle[BUNDLED_FILES_KEY] = JSON.stringify({
      'data/policies.json': '[{"id":"p1"}]',
      'data/articles/one.md': '# One',
      'data/articles/two.md': '# Two',
      'data/articles/nested/skip.md': '# Skip',
      'public/data/meta.json': '{"ok":true}',
    });

    expect(parseSpy).not.toHaveBeenCalled();

    expect(await readBundledFile(path.join(process.cwd(), 'data/policies.json'))).toBe('[{"id":"p1"}]');
    expect(await readBundledFile(path.join(process.cwd(), 'data/missing.json'))).toBeNull();
    expect(await listBundledDir(path.join(process.cwd(), 'data/articles'))).toEqual(['one.md', 'two.md']);
    expect(await readBundledFile(path.join(process.cwd(), 'public/data/meta.json'))).toBe('{"ok":true}');

    expect(parseSpy).toHaveBeenCalledTimes(1);
  });
});
