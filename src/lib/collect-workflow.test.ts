/* @vitest-environment node */

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

type Step = { name?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type Job = { if?: string; permissions?: Record<string, string>; 'runs-on': string; steps: Step[] };

const source = readFileSync(path.join(process.cwd(), '.github/workflows/collect.yml'), 'utf8');
const workflow = yaml.load(source) as { permissions: Record<string, string>; jobs: Record<string, Job> };
const { collect, publish } = workflow.jobs;
const OUTPUTS = {
  'data/developments.json': 'developments.json',
  'data/source-reviews.json': 'source-reviews.json',
  'data/watch-state.json': 'watch-state.json',
  'public/data/meta.json': 'meta.json',
};

describe('collection workflow', () => {
  it('gives the job that opens untrusted pages no secret and a read-only token', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(collect.permissions).toBeUndefined();
    expect(JSON.stringify(collect)).not.toMatch(/secrets\.|github\.token/);
    expect(collect.steps[0].with).toMatchObject({ 'persist-credentials': false });
  });

  it('publishes only when main names GitHub as the home', () => {
    expect(publish.if).toContain("needs.home.outputs.home == 'github'");
    expect(publish.if).toContain("github.ref == 'refs/heads/main'");
  });

  it('runs no repository code beside the credentials', () => {
    const runs = publish.steps.map((step) => step.run ?? '').join('\n');
    expect(runs).not.toMatch(/\b(npm|npx|node|tsx|python3?)\b/);
  });
});

describe('the publish step', () => {
  let root: string;
  const step = publish.steps.at(-1) as Step & { run: string };
  const git = (...args: string[]) => spawnSync('git', args, { cwd: path.join(root, 'work'), encoding: 'utf8' });

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'collect-publish-'));
    for (const dir of ['bin', 'pushed', 'work/data', 'work/public/data']) mkdirSync(path.join(root, dir), { recursive: true });
    spawnSync('git', ['init', '-q', '--bare', 'origin.git'], { cwd: root });
    for (const [target, name] of Object.entries(OUTPUTS)) {
      writeFileSync(path.join(root, 'work', target), '[]');
      writeFileSync(path.join(root, 'pushed', name), '[1]');
    }
    git('init', '-q', '-b', 'main');
    git('remote', 'add', 'origin', path.join(root, 'origin.git'));
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'base');
    writeFileSync(
      path.join(root, 'bin/gh'),
      `#!/usr/bin/env bash
echo "$GH_TOKEN $*" >> "${root}/gh.log"
case "$1 $2" in
  'pr create') echo https://github.com/l0cka/policai/pull/2 ;;
  'pr list') echo 1 ;;
esac
`,
    );
    chmodSync(path.join(root, 'bin/gh'), 0o755);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const run = () =>
    spawnSync('bash', ['-c', step.run], {
      cwd: path.join(root, 'work'),
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${root}/bin:${process.env.PATH}`,
        BOT_TOKEN: 'bot',
        PUSHED: `${root}/pushed`,
        COLLECT_EXIT: '0',
        GITHUB_REPOSITORY: 'l0cka/policai',
      },
    });

  it('commits the four files, opens the PR as the bot and closes the older one', () => {
    const result = run();
    expect(result.stderr + result.status).toMatch(/0$/);
    expect(git('show', '--name-only', '--format=%an', 'HEAD').stdout.trim().split('\n').filter(Boolean)).toEqual([
      'policai-collector[bot]',
      ...Object.keys(OUTPUTS),
    ]);
    expect(git('ls-remote', 'origin').stdout).toMatch(/refs\/heads\/automation\/collection-\d{8}T\d{6}Z-[0-9a-f]{8}/);
    const log = readFileSync(path.join(root, 'gh.log'), 'utf8');
    expect(log).toMatch(/^bot pr create .*--base main/m);
    expect(log).toMatch(/^bot pr close 1 .*pull\/2/m);
  });

  it('stops when an output is missing or is not JSON', () => {
    writeFileSync(path.join(root, 'pushed/meta.json'), 'not json');
    expect(run().status).not.toBe(0);
    rmSync(path.join(root, 'pushed/meta.json'));
    expect(run().status).not.toBe(0);
    expect(git('ls-remote', 'origin').stdout).toBe('');
  });
});
