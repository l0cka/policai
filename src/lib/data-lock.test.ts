/* @vitest-environment node */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { assertActiveDataMutationLease, withDataMutationLock } from './data-lock';
import { writeJsonFile } from './file-store';

const LOCK_FILE = path.join(process.cwd(), 'data', '.mutation.lock');

const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'policai-data-lock-'));
  temporaryDirectories.push(directory);
  return directory;
}

async function cleanLockArtifacts(): Promise<void> {
  let names: string[] = [];
  try {
    names = await fs.readdir(path.dirname(LOCK_FILE));
  } catch {
    return;
  }
  await Promise.all(
    names
      .filter((name) => name.startsWith('.mutation.lock'))
      .map((name) => fs.rm(path.join(path.dirname(LOCK_FILE), name), { recursive: true, force: true })),
  );
}

afterEach(async () => {
  await cleanLockArtifacts();
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      fs.rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe('data mutation lease', () => {
  it('asserts nothing outside a transaction', async () => {
    await expect(assertActiveDataMutationLease()).resolves.toBeUndefined();
  });

  it('holds the documented lock file while a transaction runs and releases it after', async () => {
    let seen: string | undefined;
    const result = await withDataMutationLock(async () => {
      seen = await fs.readFile(LOCK_FILE, 'utf8');
      await assertActiveDataMutationLease();
      return 'ran';
    });
    expect(result).toBe('ran');
    const owner = JSON.parse(seen ?? '{}') as { pid: number; ownerToken: string };
    expect(owner.pid).toBe(process.pid);
    expect(typeof owner.ownerToken).toBe('string');
    await expect(fs.access(LOCK_FILE)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('runs transactions one after another on the same lock', async () => {
    const order: string[] = [];
    await withDataMutationLock(async () => {
      order.push('first');
    });
    await withDataMutationLock(async () => {
      order.push('second');
    });
    expect(order).toEqual(['first', 'second']);
  });

  it('does not keep asserting against a released lease', async () => {
    await withDataMutationLock(async () => {
      await assertActiveDataMutationLease();
    });
    await expect(assertActiveDataMutationLease()).resolves.toBeUndefined();
  });

  it('refuses a write whose lock was reclaimed by another owner', async () => {
    const directory = await temporaryDirectory();
    const target = path.join(directory, 'record.json');
    await fs.writeFile(target, JSON.stringify({ stored: true }, null, 2));

    await withDataMutationLock(async () => {
      await fs.writeFile(
        LOCK_FILE,
        JSON.stringify({
          ownerToken: `${process.pid}:reclaimed-by-another-writer`,
          pid: process.pid,
          hostname: os.hostname(),
          acquiredAt: new Date().toISOString(),
        }),
      );
      await expect(assertActiveDataMutationLease()).rejects.toThrow(/ownership was lost/);
      await expect(writeJsonFile(target, { replaced: true })).rejects.toThrow(/ownership was lost/);
    });

    expect(JSON.parse(await fs.readFile(target, 'utf8'))).toEqual({ stored: true });
    const leftovers = (await fs.readdir(directory)).filter((name) => name.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });
});