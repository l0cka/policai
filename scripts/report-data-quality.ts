import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildDataQualityReport,
  formatDataQualityReport,
} from '../src/lib/data-quality-report';
import { parseRuleScopes } from '../src/lib/rule-finder/scope';
import { parseBodies } from '../src/lib/watch-coverage/bodies';
import { parseSiteReuse } from '../src/lib/watch-coverage/site-reuse';
import type { CourtRequirement, Policy, SourceReview } from '../src/types';

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(join(process.cwd(), relativePath), 'utf8')) as T;
}

const policies = readJson<Policy[]>('data/policies.json');
const ruleScopes = parseRuleScopes(readJson<unknown>('data/rule-scope.json'));
const courtRequirements = readJson<CourtRequirement[]>('data/court-requirements.json');
const sourceReviews = readJson<SourceReview[]>('data/source-reviews.json');
const bodies = parseBodies(readJson<unknown>('data/bodies.json'));
const siteReuse = parseSiteReuse(readJson<unknown>('data/site-reuse.json'));

const report = buildDataQualityReport({
  policies,
  ruleScopes,
  courtRequirements,
  sourceReviews,
  bodies,
  siteReuse,
});

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(formatDataQualityReport(report));
}
