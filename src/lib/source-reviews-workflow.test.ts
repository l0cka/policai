/* @vitest-environment node */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

type Step = { run?: string; with?: Record<string, unknown> };
type Workflow = {
  on: Record<string, unknown>;
  permissions: Record<string, string>;
  jobs: Record<string, { permissions?: unknown; steps: Step[] }>;
};

const text = readFileSync(path.join(process.cwd(), '.github/workflows/source-reviews.yml'), 'utf8');
const workflow = yaml.load(text) as Workflow;
const { run } = workflow.jobs;
const script = run.steps.map((step) => step.run ?? '').join('\n');

describe('source reviews workflow', () => {
  it('starts only by hand', () => {
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
  });

  it('reads untrusted pages with no secret and a read-only token', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(run).not.toHaveProperty('permissions');
    expect(JSON.stringify(run)).not.toMatch(/secrets\.|github\.token/);
    expect(run.steps[0].with).toMatchObject({ 'persist-credentials': false });
  });

  it('pushes nothing and opens no PR', () => {
    expect(script).not.toMatch(/git (push|commit)|\bgh\b/);
  });

  it('passes inputs through the environment, never into a script', () => {
    expect(script).not.toContain('${{');
  });
});
