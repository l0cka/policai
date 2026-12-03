'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { CopyTextButton } from '@/components/copy-text-button';
import { addFollow, emptyFollows, readFollows, subscribeFollows } from '@/lib/follows';
import { jurisdictionAccent } from '@/lib/jurisdiction-accent';
import { formatFoundRulesMarkdown } from '@/lib/rule-finder/export';
import { AUDIT_CTA_ENABLED, AUDIT_URL } from '@/lib/site-nav';
import {
  decodeAnswers,
  encodeAnswers,
  QUESTIONS,
  STATE_JURISDICTIONS,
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

function answersFrom(picks: Picks, jurisdictions: ReadonlySet<Jurisdiction>): FinderAnswers {
  const audiences = new Set<Audience>();
  for (const question of QUESTIONS) {
    if (question.kind !== 'choice') continue;
    const pick = picks[question.id];
    if (pick !== undefined) for (const audience of question.options[pick].audiences) audiences.add(audience);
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
  window.history.replaceState(null, '', search ? `?${search}` : window.location.pathname);
  for (const listener of locationListeners) listener();
}

const optionClass =
  'flex min-h-11 w-full items-center gap-3 border-b border-[var(--rule-hair)] px-3.5 py-2 text-left text-[0.8125rem] font-medium text-foreground transition-colors duration-[var(--dur-fast)] last:border-b-0 hover:bg-[var(--row-hover)] aria-pressed:bg-secondary aria-pressed:text-foreground';

const primaryButton =
  'inline-flex h-8 items-center rounded-md bg-primary px-3 text-[0.8125rem] font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60 pointer-coarse:h-11';

const quietButton =
  'inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-[0.8125rem] font-medium text-foreground transition-colors hover:bg-[var(--row-hover)] pointer-coarse:h-11';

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

  function finish(finalPicks: Picks) {
    replaceSearch(encodeAnswers(answersFrom(finalPicks, jurisdictions)));
  }

  function restart() {
    replaceSearch('');
    setPicks({});
    setJurisdictions(new Set());
    setStep(0);
  }

  if (result) {
    return <FinderResults scopes={scopes} policies={policies} answers={result} onRestart={restart} />;
  }

  const question = QUESTIONS[step];
  const last = step === QUESTIONS.length - 1;
  const next = (nextPicks: Picks) => (last ? finish(nextPicks) : setStep(step + 1));

  return (
    <section
      aria-labelledby="finder-question"
      className="max-w-2xl px-4 py-6 sm:px-5"
    >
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
      <h2 id="finder-question" className="mt-5 text-lg font-semibold leading-snug tracking-[-0.01em] text-foreground">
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

      {step > 0 ? (
        <button
          type="button"
          onClick={() => setStep(step - 1)}
          className={cn(quietButton, 'mt-4')}
        >
          Back
        </button>
      ) : null}
    </section>
  );
}

function FinderResults({
  scopes,
  policies,
  answers,
  onRestart,
}: {
  scopes: readonly RuleScope[];
  policies: readonly FinderPolicy[];
  answers: FinderAnswers;
  onRestart: () => void;
}) {
  const groups = findRules(scopes, policies, answers);
  const found = groups.flatMap((group) => group.rules);
  const follows = useSyncExternalStore(subscribeFollows, readFollows, emptyFollows);
  const allFollowed = found.every(({ policy }) =>
    follows.some((follow) => follow.kind === 'policy' && follow.id === policy.id),
  );
  const where = [...answers.jurisdictions].map(getJurisdictionName);

  return (
    <section aria-labelledby="finder-results">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-[var(--rule-hair)] px-4 py-4 sm:px-5">
        <div className="min-w-0 max-w-[72ch]">
          <h2 id="finder-results" className="text-lg font-semibold leading-snug tracking-[-0.01em] text-foreground">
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
                text={formatFoundRulesMarkdown(groups, answers)}
                label="Copy matching rules as Markdown"
              />
              {AUDIT_CTA_ENABLED ? (
                <a
                  href={`${AUDIT_URL}/pack${encodeAnswers(answers) ? `?${encodeAnswers(answers)}` : ''}`}
                  rel="noopener noreferrer"
                  className={quietButton}
                >
                  Export Audit Pack →
                </a>
              ) : null}
            </>
          ) : null}
          <button
            type="button"
            onClick={onRestart}
            className={quietButton}
          >
            Start again
          </button>
        </div>
      </div>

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
              {group.rules.map(({ policy, rule }) => (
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
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                      <Link
                        href={`/policies/${policy.id}`}
                        className="break-words text-[0.8125rem] font-medium leading-5 text-foreground underline-offset-4 transition-colors hover:text-primary"
                      >
                        {policy.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {getJurisdictionName(policy.jurisdiction)} · {getPolicyStatusName(policy.status)}
                      </p>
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
                  </div>
                </li>
              ))}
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
