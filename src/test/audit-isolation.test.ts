// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

describe('independent Policai Audit subtree', () => {
  it('keeps apps/audit source files out of the root TypeScript program', () => {
    const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
    expect(config.error).toBeUndefined();
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
    expect(parsed.errors).toEqual([]);
    expect(parsed.fileNames.filter((file) => file.includes('/apps/audit/'))).toEqual([]);
  });

  it('ignores apps/audit source in root ESLint', async () => {
    const eslint = new ESLint({ cwd: root });
    expect(await eslint.isPathIgnored(path.join(root, 'apps/audit/src/app/page.tsx'))).toBe(true);
    expect(await eslint.isPathIgnored(path.join(root, 'src/app/page.tsx'))).toBe(false);
  });

  it('retains an independent manifest and lockfile without npm workspaces', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(root, 'apps/audit/package.json'), 'utf8'),
    );
    expect(manifest.workspaces).toBeUndefined();
    expect(existsSync(path.join(root, 'apps/audit/package-lock.json'))).toBe(true);
  });
});
