import { JURISDICTIONS, type Jurisdiction } from '@/types';
import { AUDIENCES, findRules, isAudience, type Audience, type FinderAnswers, type FinderPolicy, type RuleScope } from './scope';

export interface QuestionOption {
  label: string;
  audiences: readonly Audience[];
}

/**
 * One step of the finder. Each answer is a fact the reader already knows
 * about themselves; none asks whether they comply with anything.
 */
export type Question =
  | { id: 'where'; kind: 'jurisdictions'; prompt: string; hint: string }
  | { id: string; kind: 'choice'; prompt: string; hint: string; options: readonly QuestionOption[] };

const NO: QuestionOption = { label: 'No', audiences: [] };

function yesNo(id: string, prompt: string, hint: string, audience: Audience): Question {
  return {
    id,
    kind: 'choice',
    prompt,
    hint,
    options: [
      { label: 'Yes', audiences: [audience] },
      NO,
      // Showing a rule that may not apply is safer than hiding one that does.
      { label: 'Not sure', audiences: [audience] },
    ],
  };
}

export const QUESTIONS: readonly Question[] = [
  {
    id: 'where',
    kind: 'jurisdictions',
    prompt: 'Where do you work?',
    hint: 'Pick every state and territory you operate in. Commonwealth rules are always included.',
  },
  yesNo(
    'commonwealth',
    'Are you part of the Australian Government?',
    'A Commonwealth department, agency or other entity, or someone working for one.',
    'commonwealth_entity',
  ),
  yesNo(
    'state',
    'Are you part of a state or territory government?',
    'A state or territory department, agency or public sector body.',
    'state_entity',
  ),
  yesNo(
    'privacy',
    'Does the Privacy Act cover you?',
    'It covers Australian Government agencies, most businesses and not-for-profits with turnover over $3 million a year, and every health service provider.',
    'privacy_act_entity',
  ),
  yesNo(
    'finance',
    'Do you provide financial services?',
    'A bank, insurer or super fund, an Australian financial services or credit licensee, or a market participant.',
    'financial_services',
  ),
  yesNo(
    'online',
    'Do you run an online service, app or AI product used in Australia?',
    'A website, platform, app, chatbot or AI model that people in Australia can use.',
    'online_service',
  ),
  {
    id: 'courts',
    kind: 'choice',
    prompt: 'Do you work in courts or tribunals?',
    hint: 'Courts and tribunals set their own rules on using AI in proceedings.',
    options: [
      { label: 'As a lawyer or a party', audiences: ['court_user'] },
      { label: 'As a judge or tribunal member', audiences: ['judicial_officer'] },
      NO,
    ],
  },
  yesNo(
    'education',
    'Do you work or study in a school?',
    'A teacher, school leader or student.',
    'education',
  ),
  yesNo(
    'elections',
    'Do you publish political or electoral material?',
    'Advertising or other material about an election, a party or a candidate.',
    'election_participant',
  ),
  yesNo(
    'infrastructure',
    'Do you build or run data centres or AI infrastructure?',
    'Data centres, compute clusters or the energy and water supply behind them.',
    'data_centre',
  ),
];

export const STATE_JURISDICTIONS = JURISDICTIONS.filter((jurisdiction) => jurisdiction !== 'federal');

const AUDIENCE_USE_CASES: Partial<Record<Audience, readonly string[]>> = {
  court_user: [
    'generative AI in affidavits and witness statements',
    'disclosing AI assistance to the court',
  ],
  judicial_officer: [
    'judicial use of generative AI in reasons and research',
    'confidentiality when using AI tools in chambers',
  ],
  privacy_act_entity: [
    'automated decision-making privacy policy transparency',
    'using personal information to train or prompt AI',
  ],
  commonwealth_entity: [
    'AI transparency statement and accountable official',
    'high-risk AI impact assessment and procurement',
  ],
  state_entity: [
    'public sector AI assurance framework and risk assessment',
    'AI recordkeeping and transparency obligations',
  ],
  financial_services: [
    'AI-enabled and algorithmic trading market integrity',
    'model risk governance and consumer disclosure',
  ],
  online_service: [
    'digital duty of care for AI services and chatbots',
    'deepfakes and synthetic content safety obligations',
  ],
  education: [
    'generative AI use in schools by staff and students',
  ],
  election_participant: [
    'AI-generated electoral advertisements and disclosure',
  ],
  data_centre: [
    'data centre planning, energy and water safeguards',
  ],
};

const DEFAULT_USE_CASES = [
  'human oversight and accountability for AI systems',
  'transparency and disclosure to affected people',
  'automated decision-making privacy obligations',
  'testing, evaluation and cyber security safeguards',
] as const;

export function suggestedUseCasesForAudiences(
  audiences: ReadonlySet<Audience>,
  limit = 4,
): string[] {
  const picked: string[] = [];
  const seen = new Set<string>();
  for (const audience of audiences) {
    for (const suggestion of AUDIENCE_USE_CASES[audience] ?? []) {
      if (seen.has(suggestion)) continue;
      seen.add(suggestion);
      picked.push(suggestion);
      if (picked.length >= limit) return picked;
    }
  }
  for (const fallback of DEFAULT_USE_CASES) {
    if (seen.has(fallback)) continue;
    seen.add(fallback);
    picked.push(fallback);
    if (picked.length >= limit) break;
  }
  return picked;
}

export function encodeAnswers(answers: FinderAnswers): string {
  const params = new URLSearchParams();
  params.set('who', [...answers.audiences].sort().join(','));
  params.set('where', STATE_JURISDICTIONS.filter((code) => answers.jurisdictions.has(code)).join(','));
  const useCase = answers.useCase?.trim().slice(0, 300);
  if (useCase) params.set('use', useCase);
  return params.toString();
}

export function decodeAnswers(search: string): FinderAnswers | null {
  const params = new URLSearchParams(search);
  const who = params.get('who');
  const where = params.get('where');
  if (who === null || where === null) return null;
  const list = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean);
  const useCase = params.get('use')?.trim().slice(0, 300) || undefined;
  return {
    audiences: new Set(list(who).filter(isAudience)),
    jurisdictions: new Set(
      list(where).filter((code): code is Jurisdiction =>
        (STATE_JURISDICTIONS as readonly string[]).includes(code),
      ),
    ),
    ...(useCase ? { useCase } : {}),
  };
}

export interface FinderRecovery {
  id: 'all_states' | 'all_audiences' | 'both';
  label: string;
  recovered: number;
  answers: FinderAnswers;
}

export function suggestFinderRecoveries(
  scopes: readonly RuleScope[],
  policies: readonly FinderPolicy[],
  answers: FinderAnswers,
): FinderRecovery[] {
  const count = (candidate: FinderAnswers) =>
    findRules(scopes, policies, candidate).reduce((sum, group) => sum + group.rules.length, 0);
  const base = count(answers);
  const needsStates = STATE_JURISDICTIONS.some((code) => !answers.jurisdictions.has(code));
  const needsAudiences = AUDIENCES.some(({ key }) => !answers.audiences.has(key));
  if (!needsStates && !needsAudiences) return [];
  const allStatesAnswers: FinderAnswers = {
    ...answers,
    jurisdictions: new Set<Jurisdiction>(STATE_JURISDICTIONS),
  };
  const allAudiencesAnswers: FinderAnswers = {
    ...answers,
    audiences: new Set<Audience>(AUDIENCES.map(({ key }) => key)),
  };
  const candidates: FinderRecovery[] = [];
  if (needsStates) {
    candidates.push({
      id: 'all_states',
      label: 'Include every state and territory',
      recovered: count(allStatesAnswers) - base,
      answers: allStatesAnswers,
    });
  }
  if (needsAudiences) {
    candidates.push({
      id: 'all_audiences',
      label: 'Show rules for every audience',
      recovered: count(allAudiencesAnswers) - base,
      answers: allAudiencesAnswers,
    });
  }
  if (needsStates && needsAudiences) {
    const bothAnswers: FinderAnswers = { ...allStatesAnswers, audiences: allAudiencesAnswers.audiences };
    const bothCount = count(bothAnswers) - base;
    const bestSingle = Math.max(0, ...candidates.map(({ recovered: single }) => single));
    if (bothCount > bestSingle) {
      candidates.push({ id: 'both', label: 'Broaden both your answers', recovered: bothCount, answers: bothAnswers });
    }
  }
  return candidates
    .filter(({ recovered }) => recovered > 0)
    .sort((left, right) => right.recovered - left.recovered);
}
