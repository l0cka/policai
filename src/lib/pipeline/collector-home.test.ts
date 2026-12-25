/* @vitest-environment node */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectorHomeRefusal } from './collector-home';

let root: string;

function setHome(home: unknown) {
  writeFileSync(path.join(root, 'ops/collector/home.json'), JSON.stringify({ home }));
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'collector-home-'));
  mkdirSync(path.join(root, 'ops/collector'), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('collectorHomeRefusal', () => {
  const argus = { POLICAI_COLLECTOR_STATE: '/state' };
  const github = { ...argus, POLICAI_COLLECTOR_HOME: 'github' };

  it('lets Argus collect while it is the home', () => {
    setHome('argus');
    expect(collectorHomeRefusal(root, argus)).toBeNull();
  });

  it('stops Argus once collection has moved to GitHub', () => {
    setHome('github');
    expect(collectorHomeRefusal(root, argus)).toContain('runs on GitHub');
  });

  it('lets GitHub collect before and after the move', () => {
    setHome('argus');
    expect(collectorHomeRefusal(root, github)).toBeNull();
    setHome('github');
    expect(collectorHomeRefusal(root, github)).toBeNull();
  });

  it('leaves a local run without host state alone', () => {
    setHome('github');
    expect(collectorHomeRefusal(root, {})).toBeNull();
  });

  it('refuses an unknown home rather than guessing', () => {
    setHome('elsewhere');
    expect(() => collectorHomeRefusal(root, argus)).toThrow('Collector home must be one of');
  });

  it('accepts the committed file', () => {
    expect(() => collectorHomeRefusal(process.cwd(), argus)).not.toThrow();
  });
});
