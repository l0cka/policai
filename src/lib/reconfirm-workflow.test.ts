/* @vitest-environment node */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

type Step = { uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type Workflow = {
  on: Record<string, unknown>;
  permissions: Record<string, string>;
  jobs: Record<string, { if?: string; 'runs-on': string; permissions?: Record<string, string>; steps: Step[] }>;
};

const workflow = yaml.load(
  readFileSync(path.join(process.cwd(), '.github/workflows/reconfirm.yml'), 'utf8'),
) as Workflow;
const { propose, publish } = workflow.jobs;
const script = (steps: Step[]) => steps.map((step) => step.run ?? '').join('\n');

describe('re-confirm workflow', () => {
  it('starts only by hand, on GitHub-hosted runners', () => {
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
    for (const job of Object.values(workflow.jobs)) expect(job['runs-on']).toBe('ubuntu-latest');
  });

  it('gives the job that reads untrusted pages no secret and a read-only token', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(propose).not.toHaveProperty('permissions');
    expect(JSON.stringify(propose)).not.toMatch(/secrets\.|github\.token/);
    expect(propose.steps[0].with).toMatchObject({ 'persist-credentials': false });
  });

  it('runs no repository code beside the bot token', () => {
    expect(JSON.stringify(publish)).toContain('secrets.POLICAI_BOT_TOKEN');
    expect(script(publish.steps)).not.toMatch(/\b(npm|npx|node|tsx)\b/);
    expect(publish.if).toContain("github.ref == 'refs/heads/main'");
    expect(publish.if).toContain('!inputs.dry_run');
  });

  it('never approves a batch', () => {
    expect(script([...propose.steps, ...publish.steps])).not.toMatch(/reconfirm:register -- approve|gh pr (merge|review)/);
  });

  it('passes inputs through the environment, never into a script', () => {
    expect(script([...propose.steps, ...publish.steps])).not.toContain('${{');
  });
});
