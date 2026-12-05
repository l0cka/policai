'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check, FileSearch, Search, X } from 'lucide-react';
import { CopyTextButton } from '@/components/copy-text-button';
import { CopyViewLinkButton } from '@/components/copy-view-link-button';
import { useSearchShortcut } from '@/hooks/use-search-shortcut';
import { getClauseKindLabel } from '@/lib/chunks/labels';
import type { ClauseSearchHit } from '@/lib/chunks/search';
import type { ClauseKind } from '@/lib/chunks/types';
import { addFollow, emptyFollows, readFollows, subscribeFollows } from '@/lib/follows';
import { jurisdictionAccent } from '@/lib/jurisdiction-accent';
import { formatFoundRulesMarkdown } from '@/lib/rule-finder/export';
import { AUDIT_CTA_ENABLED, AUDIT_URL } from '@/lib/site-nav';
import {
  decodeAnswers,
  encodeAnswers,
  QUESTIONS,
  STATE_JURISDICTIONS,
  suggestedUseCasesForAudiences,
  suggestFinderRecoveries,
} from '@/lib/rule-finder/questions';
import {
  audienceLabel,
  findRules,
  LEGAL_FORCES,
  type Audience,
  type FinderAnswers,
  type FinderPolicy,
  type RuleScope,
} from '@/lib/rule-finder/scope';
import { cn } from '@/lib/utils';
import { getJurisdictionName, getPolicyStatusName, type Jurisdiction } from '@/types';

type Picks = Record<string, number>;

interface FinderPreset {
  label: string;
  detail: string;
  audiences: readonly Audience[];
  useAllStates?: boolean;
}

const PRACTITIONER_PRESETS: readonly FinderPreset[] = [
  {
    label: 'Law firm / litigation',
    detail: 'Court rules + Privacy Act across Australia',
    audiences: ['court_user', 'privacy_act_entity'],
    useAllStates: true,
  },
  {
    label: 'Private business >$3M',
    detail: 'Privacy Act + online & AI services',
    audiences: ['privacy_act_entity', 'online_service'],
  },
  {
    label: 'Commonwealth agency',
    detail: 'DTA policy, standards + Privacy Act',
    audiences: ['commonwealth_entity', 'privacy_act_entity'],
  },
  {
    label: 'Financial services',
    detail: 'APRA, ASIC + Privacy Act',
    audiences: ['financial_services', 'privacy_act_entity'],
  },
];

interface ClauseMatchState {
  query: string;
  policyKey: string;
  status: 'done' | 'error';
  mode?: 'hybrid' | 'lexical';
  total: number;
  results: ClauseSearchHit[];
  error?: string;
}

function answersFrom(picks: Picks, jurisdictions: ReadonlySet<Jurisdiction>): FinderAnswers {
  const audiences = new Set<Audience>();
  for (const question of QUESTIONS) {
    if (question.kind !== 'choice') continue;
    const pick = picks[question.id];
    if (pick !== undefined) {
      for (const audience of question.options[pick].audiences) audiences.add(audience);
    }
  }
  return { audiences, jurisdictions };
}

const locationListeners = new Set<() => void>();

function subscribeLocation(listener: () => void): () => void {
  locationListeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    locationListeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

function replaceSearch(search: string) {
  window.history.replaceState(window.history.state, '', search ? `?${search}` : window.location.pathname);
  for (const listener of locationListeners) listener();
}

const optionClass =
  'flex min-h-11 w-full items-center gap-3 border-b border-[var(--rule-hair)] px-3.5 py-2 text-left text-[0.8125rem] font-medium text-foreground transition-colors duration-[var(--dur-fast)] last:border-b-0 hover:bg-[var(--row-hover)] aria-pressed:bg-secondary aria-pressed:text-foreground';

const primaryButton =
  'inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[0.8125rem] font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60 pointer-coarse:h-11';

const quietButton =
  'inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-[0.8125rem] font-medium text-foreground transition-colors hover:bg-[var(--row-hover)] pointer-coarse:h-11';

function clauseKindTone(kind: ClauseKind): string {
  if (kind === 'prohibition') return 'border-[var(--caution)]/40 text-[var(--status-proposed)]';
  if (kind === 'obligation') return 'border-primary/35 text-primary';
  if (kind === 'scope' || kind === 'definition') return 'border-[var(--trust)]/35 text-[var(--trust)]';
  return 'border-border text-muted-foreground';
}

export function RuleFinder({
  scopes,
  policies,
}: {
  scopes: readonly RuleScope[];
  policies: readonly FinderPolicy[];
}) {
  const [step, setStep] = useState(0);
  const [picks, setPicks] = useState<Picks>({});
  const [jurisdictions, setJurisdictions] = useState<ReadonlySet<Jurisdiction>>(new Set());
  const search = useSyncExternalStore(subscribeLocation, () => window.location.search, () => '');
  const result = useMemo(() => decodeAnswers(search), [search]);
  const mode = result ? 'results' : 'questions';
  const previousMode = useRef<'questions' | 'results' | null>(null);

  useEffect(() => {
    const previous = previousMode.current;
    previousMode.current = mode;
    if (previous === null || previous === mode) return;
    const heading = document.getElementById(
      mode === 'results' ? 'finder-results' : 'finder-question',
    );
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'nearest' });
  }, [mode]);

  function finish(finalPicks: Picks) {
    replaceSearch(encodeAnswers(answersFrom(finalPicks, jurisdictions)));
  }

  function applyPreset(preset: FinderPreset) {
    const presetJurisdictions =
      jurisdictions.size > 0
        ? jurisdictions
        : preset.useAllStates
          ? new Set<Jurisdiction>(STATE_JURISDICTIONS)
          : new Set<Jurisdiction>();
    replaceSearch(
      encodeAnswers({
        audiences: new Set<Audience>(preset.audiences),
        jurisdictions: presetJurisdictions,
      }),
    );
  }

  function restart() {
    replaceSearch('');
    setPicks({});
    setJurisdictions(new Set());
    setStep(0);
  }

  if (result) {
    return (
      <FinderResults
        scopes={scopes}
        policies={policies}
        answers={result}
        onUpdateUseCase={(useCase) =>
          replaceSearch(encodeAnswers({ ...result, useCase: useCase || undefined }))
        }
        onRelax={(next) => {
          replaceSearch(encodeAnswers(next));
          document.getElementById('finder-results')?.focus({ preventScroll: true });
        }}
        onRestart={restart}
      />
    );
  }

  const question = QUESTIONS[step];
  const last = step === QUESTIONS.length - 1;
  const next = (nextPicks: Picks) => (last ? finish(nextPicks) : setStep(step + 1));

  return (
    <section
      aria-labelledby="finder-question"
      className="max-w-2xl px-4 py-6 sm:px-5"
    >
      <div className="mb-5 rounded-md border border-border bg-[var(--chrome)]/50 p-3.5">
        <p className="text-xs font-medium text-foreground">Quick start by profile</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Jump straight to matching rules for a common organisation type, or answer the questions below.
        </p>
        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
          {PRACTITIONER_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyPreset(preset)}
              className="flex min-h-11 flex-col items-start justify-center rounded-md border border-border bg-card px-3 py-2 text-left transition-colors duration-[var(--dur-fast)] hover:border-primary/50 hover:bg-[var(--row-hover)]"
            >
              <span className="text-[0.8125rem] font-medium text-foreground">{preset.label}</span>
              <span className="text-xs text-muted-foreground">{preset.detail}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <p className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-live="polite">
          Question {step + 1} of {QUESTIONS.length}
        </p>
        <div
          aria-hidden="true"
          className="grid flex-1 gap-1"
          style={{ gridTemplateColumns: `repeat(${QUESTIONS.length}, minmax(0, 1fr))` }}
        >
          {QUESTIONS.map((item, index) => (
            <span
              key={item.id}
              className={cn(
                'h-1 rounded-full transition-colors duration-[var(--dur-fast)]',
                index <= step ? 'bg-primary' : 'bg-[var(--rule-hair)]',
              )}
            />
          ))}
        </div>
      </div>
      <h2 id="finder-question" tabIndex={-1} className="mt-5 text-lg font-semibold leading-snug tracking-[-0.01em] text-foreground">
        {question.prompt}
      </h2>
      <p className="mt-1 text-[0.8125rem] leading-5 text-muted-foreground">{question.hint}</p>

      {question.kind === 'jurisdictions' ? (
        <div className="mt-4">
          <div className="grid overflow-hidden rounded-md border border-border bg-card sm:grid-cols-2 sm:[&>*:nth-last-child(2):nth-child(odd)]:border-b-0 sm:[&>*:nth-child(odd)]:border-r sm:[&>*:nth-child(odd)]:border-r-[var(--rule-hair)]">
            {STATE_JURISDICTIONS.map((code) => {
              const pressed = jurisdictions.has(code);
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={pressed}
                  className={optionClass}
                  onClick={() => {
                    const nextSet = new Set(jurisdictions);
                    if (pressed) nextSet.delete(code);
                    else nextSet.add(code);
                    setJurisdictions(nextSet);
                  }}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border transition-colors duration-[var(--dur-fast)]',
                      pressed
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-[var(--rule)] bg-card',
                    )}
                  >
                    {pressed ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                  </span>
                  <span>{getJurisdictionName(code)}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => next(picks)}
            className={cn(primaryButton, 'mt-4')}
          >
            {jurisdictions.size === 0 ? 'Commonwealth only' : 'Next'}
          </button>
        </div>
      ) : (
        <div className="mt-4 grid overflow-hidden rounded-md border border-border bg-card">
          {question.options.map((option, index) => (
            <button
              key={option.label}
              type="button"
              aria-pressed={picks[question.id] === index}
              className={optionClass}
              onClick={() => {
                const nextPicks = { ...picks, [question.id]: index };
                setPicks(nextPicks);
                next(nextPicks);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {step > 0 ? (
          <button
            type="button"
            onClick={() => setStep(step - 1)}
            className={quietButton}
          >
            Back
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => finish(picks)}
          className={quietButton}
        >
          Skip to results
        </button>
      </div>
    </section>
  );
}

function FinderResults({
  scopes,
  policies,
  answers,
  onUpdateUseCase,
  onRelax,
  onRestart,
}: {
  scopes: readonly RuleScope[];
  policies: readonly FinderPolicy[];
  answers: FinderAnswers;
  onUpdateUseCase: (useCase: string) => void;
  onRelax: (answers: FinderAnswers) => void;
  onRestart: () => void;
}) {
  const groups = useMemo(() => findRules(scopes, policies, answers), [scopes, policies, answers]);
  const found = useMemo(() => groups.flatMap((group) => group.rules), [groups]);
  const recoveries = useMemo(
    () => (found.length === 0 ? suggestFinderRecoveries(scopes, policies, answers) : []),
    [found.length, scopes, policies, answers],
  );
  const matchedPolicyIds = useMemo(
    () => found.map(({ policy }) => policy.id).sort(),
    [found],
  );
  const policyKey = matchedPolicyIds.join(',');
  const activeUseCase = answers.useCase?.trim() ?? '';

  const [draftUseCase, setDraftUseCase] = useState(activeUseCase);
  const useCaseRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(useCaseRef);
  const [selectedKind, setSelectedKind] = useState<'all' | ClauseKind>('all');
  const [showAllHits, setShowAllHits] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [clauseState, setClauseState] = useState<ClauseMatchState | null>(null);

  const follows = useSyncExternalStore(subscribeFollows, readFollows, emptyFollows);
  const allFollowed = found.every(({ policy }) =>
    follows.some((follow) => follow.kind === 'policy' && follow.id === policy.id),
  );
  const where = [...answers.jurisdictions].map(getJurisdictionName);
  const suggestions = useMemo(
    () => suggestedUseCasesForAudiences(answers.audiences, 4),
    [answers.audiences],
  );

  useEffect(() => {
    if (!activeUseCase || matchedPolicyIds.length === 0) return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      q: activeUseCase,
      policyIds: policyKey,
      limit: '18',
    });

    fetch(`/api/search/clauses?${params.toString()}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Clause search returned HTTP ${response.status}`);
        }
        const payload = (await response.json()) as {
          mode?: 'hybrid' | 'lexical';
          total?: number;
          data?: ClauseSearchHit[];
        };
        setClauseState({
          query: activeUseCase,
          policyKey,
          status: 'done',
          mode: payload.mode ?? 'lexical',
          total: payload.total ?? payload.data?.length ?? 0,
          results: payload.data ?? [],
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setClauseState({
          query: activeUseCase,
          policyKey,
          status: 'error',
          total: 0,
          results: [],
          error: error instanceof Error ? error.message : 'Clause search unavailable',
        });
      });

    return () => controller.abort();
  }, [activeUseCase, policyKey, matchedPolicyIds.length, retryCount]);

  const isCurrentClauseState =
    clauseState !== null &&
    clauseState.query === activeUseCase &&
    clauseState.policyKey === policyKey;
  const isSearchingClauses =
    activeUseCase.length > 0 && matchedPolicyIds.length > 0 && !isCurrentClauseState;

  const rawHits = useMemo(
    () => (isCurrentClauseState && clauseState.status === 'done' ? clauseState.results : []),
    [isCurrentClauseState, clauseState],
  );

  const availableKinds = useMemo(() => {
    const seen = new Set<ClauseKind>();
    for (const hit of rawHits) seen.add(hit.clauseKind);
    return [...seen];
  }, [rawHits]);

  const effectiveKind =
    selectedKind !== 'all' && availableKinds.includes(selectedKind) ? selectedKind : 'all';

  const visibleHits = useMemo(
    () =>
      effectiveKind === 'all'
        ? rawHits
        : rawHits.filter((hit) => hit.clauseKind === effectiveKind),
    [rawHits, effectiveKind],
  );

  const clausesByPolicy = useMemo(() => {
    const map = new Map<string, ClauseSearchHit[]>();
    for (const hit of visibleHits) {
      const list = map.get(hit.policyId) ?? [];
      list.push(hit);
      map.set(hit.policyId, list);
    }
    return map;
  }, [visibleHits]);

  const auditParts: string[] = [];
  const sortedAudiences = [...answers.audiences].sort();
  if (sortedAudiences.length > 0) {
    auditParts.push(`who=${sortedAudiences.map(encodeURIComponent).join(',')}`);
  }
  const selectedStates = STATE_JURISDICTIONS.filter((code) => answers.jurisdictions.has(code));
  if (selectedStates.length > 0) {
    auditParts.push(`j=${selectedStates.map(encodeURIComponent).join(',')}`);
  }
  const auditParams = auditParts.join('&');

  function applyUseCase(nextText: string) {
    const cleaned = nextText.trim().slice(0, 300);
    setDraftUseCase(cleaned);
    setSelectedKind('all');
    setShowAllHits(false);
    onUpdateUseCase(cleaned);
  }

  function clearUseCase() {
    setDraftUseCase('');
    setSelectedKind('all');
    setShowAllHits(false);
    onUpdateUseCase('');
  }

  const displayedTopHits = showAllHits ? visibleHits : visibleHits.slice(0, 6);

  return (
    <section aria-labelledby="finder-results">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-[var(--rule-hair)] px-4 py-4 sm:px-5">
        <div className="min-w-0 max-w-[72ch]">
          <h2 id="finder-results" tabIndex={-1} className="text-lg font-semibold leading-snug tracking-[-0.01em] text-foreground">
            {found.length === 1 ? '1 rule names' : `${found.length} rules name`} organisations like yours
          </h2>
          <p className="mt-1 text-[0.8125rem] leading-5 text-muted-foreground">
            Commonwealth rules{where.length ? ` and rules in ${where.join(', ')}` : ''}, matched on your answers.
            Each one quotes whom the instrument says it covers. Whether it applies to you depends on your
            circumstances.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {found.length > 0 ? (
            <>
              <button
                type="button"
                disabled={allFollowed}
                onClick={() => {
                  for (const { policy } of found) addFollow({ kind: 'policy', id: policy.id });
                }}
                className={primaryButton}
              >
                {allFollowed ? 'Following all of these' : `Follow all ${found.length}`}
              </button>
              <CopyTextButton
                text={formatFoundRulesMarkdown(
                  groups,
                  answers,
                  'https://policai.org',
                  clausesByPolicy.size > 0 ? clausesByPolicy : undefined,
                )}
                label="Copy matching rules as Markdown"
              />
              {AUDIT_CTA_ENABLED ? (
                <a
                  href={`${AUDIT_URL}/pack${auditParams ? `?${auditParams}` : ''}`}
                  rel="noopener noreferrer"
                  className={quietButton}
                >
                  Export Audit Pack →
                </a>
              ) : null}
            </>
          ) : null}
          <CopyViewLinkButton className={quietButton} />
          <button
            type="button"
            onClick={onRestart}
            className={quietButton}
          >
            Start again
          </button>
        </div>
      </div>

      {found.length === 0 ? (
        <div className="border-b border-[var(--rule-hair)] bg-card/50 px-4 py-5 sm:px-5">
          <p className="max-w-[72ch] text-[0.8125rem] leading-5 text-muted-foreground">
            No reviewed rule in the register names your answers yet.
          </p>
          {recoveries.length > 0 ? (
            <div
              role="group"
              aria-label="Recover rules by broadening your answers"
              className="mt-3 flex flex-wrap items-center gap-2"
            >
              {recoveries.map((recovery) => (
                <button
                  key={recovery.id}
                  type="button"
                  onClick={() => onRelax(recovery.answers)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary/35 bg-secondary px-3 text-xs font-medium text-primary transition-colors duration-[var(--dur-fast)] hover:border-primary pointer-coarse:min-h-11"
                >
                  {recovery.label}{' '}
                  <span className="tabular-nums text-muted-foreground">
                    ({recovery.recovered} more {recovery.recovered === 1 ? 'rule' : 'rules'})
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Broadening your answers would still find no reviewed rule. Start again with different answers.
            </p>
          )}
        </div>
      ) : null}

      {found.length > 0 ? (
        <section
          aria-labelledby="clause-matcher-heading"
          className="border-b border-[var(--rule-hair)] bg-muted/25 px-4 py-4 sm:px-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <div>
              <h3
                id="clause-matcher-heading"
                className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-foreground"
              >
                <FileSearch aria-hidden="true" className="h-3.5 w-3.5 text-primary" />
                Match specific clauses inside your {found.length}{' '}
                {found.length === 1 ? 'rule' : 'rules'}
              </h3>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Describe what you are doing with AI to retrieve verbatim primary-source clauses strictly from the instruments matched below.
              </p>
            </div>
            {activeUseCase ? (
              <Link
                href={`/search?q=${encodeURIComponent(activeUseCase)}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                Search all register clauses
                <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
              </Link>
            ) : null}
          </div>

          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center"
            onSubmit={(event) => {
              event.preventDefault();
              applyUseCase(draftUseCase);
            }}
          >
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <input
                ref={useCaseRef}
                type="search"
                aria-label="Describe your AI use case"
                placeholder="e.g. customer chatbot, automated credit decisions, drafting affidavits…"
                maxLength={300}
                value={draftUseCase}
                onChange={(event) => setDraftUseCase(event.target.value)}
                className="h-9 w-full rounded-md border border-border bg-card pl-8 pr-3 text-[0.8125rem] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none pointer-coarse:h-11"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={draftUseCase.trim().length === 0}
                className={primaryButton}
              >
                Match clauses
              </button>
              {activeUseCase || draftUseCase ? (
                <button
                  type="button"
                  onClick={clearUseCase}
                  className={quietButton}
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                  Clear
                </button>
              ) : null}
            </div>
          </form>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Try:</span>
            {suggestions.map((suggestion) => {
              const active = activeUseCase.toLowerCase() === suggestion.toLowerCase();
              return (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => applyUseCase(suggestion)}
                  className={cn(
                    'inline-flex h-7 items-center rounded-full border px-2.5 text-xs transition-colors pointer-coarse:h-9',
                    active
                      ? 'border-primary bg-primary/10 font-medium text-primary'
                      : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
                  )}
                >
                  {suggestion}
                </button>
              );
            })}
          </div>

          {isSearchingClauses ? (
            <p role="status" className="mt-3 text-xs text-muted-foreground">
              Matching primary-source clauses across your {found.length}{' '}
              {found.length === 1 ? 'rule' : 'rules'}…
            </p>
          ) : null}

          {isCurrentClauseState && clauseState.status === 'error' ? (
            <div role="status" className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--caution)]">
              <span>{clauseState.error ?? 'Clause search unavailable.'}</span>
              <button
                type="button"
                onClick={() => setRetryCount((count) => count + 1)}
                className="font-medium text-primary underline underline-offset-4 hover:no-underline"
              >
                Try again
              </button>
            </div>
          ) : null}

          {isCurrentClauseState && clauseState.status === 'done' ? (
            <div className="mt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="text-xs text-muted-foreground">
                  {visibleHits.length > 0 ? (
                    <>
                      <span className="font-medium text-foreground">
                        {visibleHits.length} matching {visibleHits.length === 1 ? 'clause' : 'clauses'}
                      </span>{' '}
                      across {clausesByPolicy.size} of your {found.length}{' '}
                      {found.length === 1 ? 'rule' : 'rules'}
                    </>
                  ) : (
                    <>
                      No indexed clauses matched “{activeUseCase}” inside your {found.length}{' '}
                      {found.length === 1 ? 'rule' : 'rules'}. Try broader wording or search all register clauses.
                    </>
                  )}
                </p>
                <span className="inline-flex h-5 items-center rounded-full border border-border bg-card px-2 text-[0.6875rem] text-muted-foreground">
                  {clauseState.mode === 'hybrid'
                    ? 'Semantic + keyword'
                    : 'Keyword search'}
                </span>
              </div>

              {availableKinds.length > 1 ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter matched clauses by kind">
                  <button
                    type="button"
                    aria-pressed={effectiveKind === 'all'}
                    onClick={() => setSelectedKind('all')}
                    className={cn(
                      'inline-flex h-6 items-center rounded-full border px-2 text-xs transition-colors',
                      effectiveKind === 'all'
                        ? 'border-primary bg-primary/10 font-medium text-primary'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    All ({rawHits.length})
                  </button>
                  {availableKinds.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={effectiveKind === kind}
                      onClick={() => setSelectedKind(kind)}
                      className={cn(
                        'inline-flex h-6 items-center rounded-full border px-2 text-xs transition-colors',
                        effectiveKind === kind
                          ? 'border-primary bg-primary/10 font-medium text-primary'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {getClauseKindLabel(kind)}
                    </button>
                  ))}
                </div>
              ) : null}

              {displayedTopHits.length > 0 ? (
                <ul className="mt-3 divide-y divide-[var(--rule-hair)] overflow-hidden rounded-md border border-border bg-card">
                  {displayedTopHits.map((hit) => (
                    <li key={hit.chunkId} className="px-3.5 py-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              'inline-flex h-5 items-center rounded-full border px-2 text-[0.6875rem] font-medium',
                              clauseKindTone(hit.clauseKind),
                            )}
                          >
                            {getClauseKindLabel(hit.clauseKind)}
                          </span>
                          <Link
                            href={`/policies/${hit.policyId}#chunk-${encodeURIComponent(hit.anchorSlug)}`}
                            className="text-[0.8125rem] font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
                          >
                            {hit.policyTitle}
                          </Link>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {hit.locator} · {getJurisdictionName(hit.jurisdiction)}
                        </span>
                      </div>
                      <blockquote className="mt-1.5 border-l-2 border-primary/50 pl-3 text-xs leading-5 text-foreground/90">
                        “{hit.excerpt}”
                      </blockquote>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <Link
                          href={`/policies/${hit.policyId}#chunk-${encodeURIComponent(hit.anchorSlug)}`}
                          className="font-medium text-primary underline-offset-4 hover:underline"
                        >
                          Open clause
                        </Link>
                        <span aria-hidden="true">·</span>
                        <a
                          href={hit.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-primary hover:underline"
                        >
                          Official source
                          <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                        </a>
                      </p>
                    </li>
                  ))}
                </ul>
              ) : null}

              {visibleHits.length > 6 ? (
                <button
                  type="button"
                  onClick={() => setShowAllHits((current) => !current)}
                  className={cn(quietButton, 'mt-2.5')}
                >
                  {showAllHits
                    ? 'Show top 6 clauses'
                    : `Show all ${visibleHits.length} matched clauses`}
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {groups.map((group) => {
        const force = LEGAL_FORCES.find(({ key }) => key === group.force)!;
        return (
          <section key={group.force} aria-labelledby={`force-${group.force}`}>
            <div className="flex min-h-9 flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-[var(--rule-hair)] bg-muted/40 px-4 py-2 sm:px-5">
              <h3 id={`force-${group.force}`} className="text-[0.8125rem] font-medium text-foreground">
                {force.label} · {group.rules.length}
              </h3>
              <p className="text-xs leading-5 text-muted-foreground">{force.description}</p>
            </div>
            <ul>
              {group.rules.map(({ policy, rule }) => {
                const policyClauses = clausesByPolicy.get(policy.id) ?? [];
                return (
                  <li
                    key={policy.id}
                    className="grid min-w-0 grid-cols-[0.5rem_minmax(0,1fr)] gap-x-3 border-b border-[var(--rule-hair)] px-4 py-2.5 transition-colors duration-[var(--dur-fast)] hover:bg-[var(--row-hover)] sm:px-5"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-2 w-2 rounded-full"
                      style={{ background: jurisdictionAccent(policy.jurisdiction) }}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <Link
                          href={`/policies/${policy.id}`}
                          className="break-words text-[0.8125rem] font-medium leading-5 text-foreground underline-offset-4 transition-colors hover:text-primary"
                        >
                          {policy.title}
                        </Link>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {policyClauses.length > 0 ? (
                            <span className="inline-flex h-5 items-center rounded-full border border-primary/35 bg-primary/5 px-2 text-[0.6875rem] font-medium text-primary">
                              {policyClauses.length}{' '}
                              {policyClauses.length === 1 ? 'matching clause' : 'matching clauses'}
                            </span>
                          ) : null}
                          <span>
                            {getJurisdictionName(policy.jurisdiction)} · {getPolicyStatusName(policy.status)}
                          </span>
                        </div>
                      </div>
                      <blockquote className="mt-1.5 max-w-[80ch] border-l-2 border-primary/60 pl-3 text-[0.8125rem] leading-5 text-foreground/90">
                        “{rule.scope.quote}”
                      </blockquote>
                      <p className="mt-1 text-xs text-muted-foreground">
                        <a
                          href={rule.scope.url}
                          className="font-medium text-primary underline underline-offset-4 hover:no-underline"
                          rel="noopener noreferrer"
                        >
                          {rule.scope.pinpoint}
                        </a>
                        {' · '}
                        {rule.appliesTo.map(audienceLabel).join(' · ')}
                      </p>
                      {policyClauses.length > 0 ? (
                        <ul className="mt-2 space-y-1.5 border-t border-[var(--rule-hair)] pt-2">
                          {policyClauses.slice(0, 2).map((hit) => (
                            <li key={hit.chunkId} className="text-xs leading-5 text-muted-foreground">
                              <span className="font-medium text-foreground">
                                {getClauseKindLabel(hit.clauseKind)}
                              </span>{' '}
                              <Link
                                href={`/policies/${policy.id}#chunk-${encodeURIComponent(hit.anchorSlug)}`}
                                className="font-medium text-primary underline underline-offset-4 hover:no-underline"
                              >
                                {hit.locator}
                              </Link>
                              {': '}
                              <span className="text-foreground/85">“{hit.excerpt}”</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      <p className="max-w-[80ch] px-4 py-4 text-xs leading-5 text-muted-foreground sm:px-5">
        This is general information, not legal advice. Policai tracks AI-related rules only, so other laws
        will also apply to you. Get advice on your own circumstances before you act.{' '}
        <Link href="/methodology" className="text-primary underline underline-offset-4 hover:no-underline">
          How Policai verifies records
        </Link>
      </p>
    </section>
  );
}
