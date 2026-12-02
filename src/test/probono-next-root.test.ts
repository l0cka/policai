// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const dashboard = path.join(process.cwd(), 'apps/probono/dashboard');
const source = readFileSync(path.join(dashboard, 'next.config.ts'), 'utf8');

function loadConfig(directory: string) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports: Record<string, unknown> = {};
  runInNewContext(outputText, { exports, __dirname: directory, process });
  return exports.default;
}

describe('Pro Bono Next build root', () => {
  it.each([dashboard, '/app'])('anchors standalone and bundler roots to %s, not the invoking cwd', (directory) => {
    expect(loadConfig(directory)).toMatchObject({
      output: 'standalone',
      outputFileTracingRoot: directory,
      turbopack: { root: directory },
    });
  });

  it('targets Cloudflare Workers via OpenNext instead of a Docker standalone image', () => {
    const wrangler = readFileSync(path.join(dashboard, 'wrangler.jsonc'), 'utf8');
    const openNext = readFileSync(path.join(dashboard, 'open-next.config.ts'), 'utf8');
    expect(wrangler).toContain('"name": "a2j"');
    expect(wrangler).toContain('"main": ".open-next/worker.js"');
    expect(wrangler).toContain('"directory": ".open-next/assets"');
    expect(openNext).toContain('defineCloudflareConfig');
  });
});
