import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { searchPolicyClauses } from '@/lib/chunks/search';
import type { ClauseKind } from '@/lib/chunks/types';
import { cliRun, parseCli } from '@/lib/cli-args';

const FLAGS = {
  'min-recall': { type: 'string', value: '<0..1>', help: 'minimum Recall@5 required to exit 0 (default 0.85)' },
  'min-mrr': { type: 'string', value: '<0..1>', help: 'minimum MRR@10 required to exit 0 (default 0.70)' },
  json: { type: 'boolean', help: 'print full JSON report' },
} as const;

interface GoldenCase {
  id: string;
  query: string;
  jurisdiction?: string;
  policyType?: string;
  legalForce?: string;
  clauseKind?: ClauseKind;
  expectedPolicyIds: string[];
}

interface EvalCaseResult {
  id: string;
  query: string;
  mode: 'hybrid' | 'lexical';
  rank: number | null;
  topPolicyIds: string[];
  hitAt5: boolean;
  reciprocalRank: number;
}

async function main() {
  const { values } = cliRun(parseCli('npm run eval:clauses --', FLAGS, process.argv.slice(2)));
  const minRecall = values['min-recall'] ? Number(values['min-recall']) : 0.85;
  const minMrr = values['min-mrr'] ? Number(values['min-mrr']) : 0.7;

  const goldenPath = path.join(process.cwd(), 'data', 'eval', 'clause-search-golden.json');
  const cases = JSON.parse(await readFile(goldenPath, 'utf8')) as GoldenCase[];

  const results: EvalCaseResult[] = [];
  for (const item of cases) {
    const response = await searchPolicyClauses({
      q: item.query,
      jurisdiction: item.jurisdiction,
      policyType: item.policyType,
      legalForce: item.legalForce,
      clauseKind: item.clauseKind,
      limit: 10,
    });
    const expected = new Set(item.expectedPolicyIds);
    const seenPolicies: string[] = [];
    for (const hit of response.results) {
      if (!seenPolicies.includes(hit.policyId)) {
        seenPolicies.push(hit.policyId);
      }
    }
    const foundIdx = seenPolicies.findIndex((id) => expected.has(id));
    const rank = foundIdx === -1 ? null : foundIdx + 1;
    results.push({
      id: item.id,
      query: item.query,
      mode: response.mode,
      rank,
      topPolicyIds: seenPolicies.slice(0, 5),
      hitAt5: rank !== null && rank <= 5,
      reciprocalRank: rank !== null ? 1 / rank : 0,
    });
  }

  const hitsAt5 = results.filter((r) => r.hitAt5).length;
  const recallAt5 = results.length > 0 ? hitsAt5 / results.length : 0;
  const mrrAt10 =
    results.length > 0
      ? results.reduce((sum, r) => sum + r.reciprocalRank, 0) / results.length
      : 0;

  const summary = {
    cases: results.length,
    mode: results[0]?.mode ?? 'lexical',
    hitsAt5,
    recallAt5: Number(recallAt5.toFixed(4)),
    mrrAt10: Number(mrrAt10.toFixed(4)),
    misses: results.filter((r) => !r.hitAt5),
  };

  if (values.json) {
    console.log(JSON.stringify({ summary, results }, null, 2));
  } else {
    console.log(
      `Clause search eval (${summary.mode}): ${summary.cases} cases · Recall@5=${summary.recallAt5} (${hitsAt5}/${summary.cases}) · MRR@10=${summary.mrrAt10}`,
    );
    for (const miss of summary.misses) {
      console.log(`  MISS ${miss.id}: "${miss.query}" -> got [${miss.topPolicyIds.join(', ')}]`);
    }
  }

  if (recallAt5 < minRecall || mrrAt10 < minMrr) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
