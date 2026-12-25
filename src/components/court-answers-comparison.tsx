'use client';

import { useId, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { CourtAnswerDot, CourtAnswerWording } from '@/components/court-answer-parts';
import { FilterSelect } from '@/components/filter-bar';
import { TabList, tabPanelId } from '@/components/tab-list';
import { useCourtRequirementDetails } from '@/hooks/use-court-requirement-details';
import {
  COURT_ANSWER_GAP_TEXT,
  COURT_QUESTIONS,
  COURT_QUESTION_IDS,
  type CourtComparisonRow,
  type CourtQuestionId,
} from '@/lib/court-questions';
import { cn } from '@/lib/utils';
import { JURISDICTION_NAMES } from '@/types';

const LINK = 'font-medium text-primary underline-offset-4 hover:underline';
const ASK_EVENT = 'courts-ask';
const QUESTION_TABS = COURT_QUESTION_IDS.map((id) => ({ id, label: COURT_QUESTIONS[id].label }));

function subscribeToAsk(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener(ASK_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(ASK_EVENT, onChange);
  };
}

function askedQuestion(): CourtQuestionId {
  const asked = new URLSearchParams(window.location.search).get('ask');
  return COURT_QUESTION_IDS.find((id) => id === asked) ?? 'tell';
}

function ask(id: CourtQuestionId) {
  const url = new URL(window.location.href);
  if (id === 'tell') url.searchParams.delete('ask');
  else url.searchParams.set('ask', id);
  window.history.replaceState(window.history.state, '', url);
  window.dispatchEvent(new Event(ASK_EVENT));
}

type Details = ReturnType<typeof useCourtRequirementDetails>;

function Wording({ row, question, details }: {
  row: CourtComparisonRow;
  question: CourtQuestionId;
  details: Details;
}) {
  const { gap, basisIds } = row.answers[question];
  if (gap) return <p className="text-muted-foreground">{COURT_ANSWER_GAP_TEXT[gap]}</p>;
  if (details.status === 'error') {
    return (
      <p role="status" className="text-muted-foreground">
        The wording could not be loaded. It is on the full record.{' '}
        <button type="button" onClick={details.load} className={LINK}>
          Try again
        </button>
      </p>
    );
  }
  if (details.status !== 'ready') {
    return (
      <p role="status" className="text-muted-foreground">
        Loading the wording…
      </p>
    );
  }
  const byId = new Map(details.requirements.map((requirement) => [requirement.id, requirement]));
  return <CourtAnswerWording requirements={basisIds.flatMap((id) => byId.get(id) ?? [])} />;
}

function ComparisonRow({ row, question, details, onOpen }: {
  row: CourtComparisonRow;
  question: CourtQuestionId;
  details: Details;
  onOpen: () => void;
}) {
  const { answer, locator } = row.answers[question];
  return (
    <details
      className="group border-b border-[var(--rule-hair)]"
      onToggle={(event) => {
        if (event.currentTarget.open) onOpen();
      }}
    >
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_1rem] items-center gap-x-4 gap-y-0.5 px-4 py-2.5 text-[0.8125rem] leading-5 hover:bg-[var(--row-hover)] sm:px-5 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_minmax(0,17rem)_1rem] [&::-webkit-details-marker]:hidden">
        <span className="font-medium text-foreground">{row.court}</span>{' '}
        <span className="col-start-1 text-foreground lg:col-start-2">{answer}</span>{' '}
        <span className="col-start-1 text-xs text-muted-foreground lg:col-start-3 lg:text-right">
          {row.follows ? `Follows the ${row.follows}` : locator?.split(/; | \(/)[0]}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="col-start-2 row-span-3 row-start-1 h-4 w-4 text-muted-foreground transition-transform duration-[var(--dur-fast)] group-open:rotate-180 lg:col-start-4 lg:row-span-1"
        />
      </summary>
      <div className="max-w-[80ch] space-y-3 px-4 pb-4 pt-1 text-[0.8125rem] leading-5 sm:px-5">
        <Wording row={row} question={question} details={details} />
        <Link href={`/policies/${row.policyId}#answers`} className={`inline-block text-xs ${LINK}`}>
          All four answers for this court
        </Link>
      </div>
    </details>
  );
}

function CourtPicker({ rows }: { rows: CourtComparisonRow[] }) {
  const [picked, setPicked] = useState('');
  const jurisdictions = [...new Set(rows.map((row) => row.jurisdiction))];
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-3 sm:px-5">
      <FilterSelect label="Go to a court or tribunal" value={picked} onChange={setPicked}>
        <option value="">Go to a court or tribunal</option>
        {jurisdictions.map((jurisdiction) => (
          <optgroup key={jurisdiction} label={JURISDICTION_NAMES[jurisdiction]}>
            {rows
              .filter((row) => row.jurisdiction === jurisdiction)
              .map((row) => (
                <option key={row.policyId} value={row.policyId}>
                  {row.court}
                </option>
              ))}
          </optgroup>
        ))}
      </FilterSelect>
      {picked ? (
        <Link
          href={`/policies/${picked}#answers`}
          className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-[0.8125rem] font-medium text-primary-foreground hover:opacity-90 pointer-coarse:h-11"
        >
          See its answers
        </Link>
      ) : null}
    </div>
  );
}

/** Every court's short answer to one question at a time, grouped by what the answer is. */
export function CourtAnswersComparison({ rows }: { rows: CourtComparisonRow[] }) {
  const baseId = useId();
  const active = useSyncExternalStore(subscribeToAsk, askedQuestion, () => 'tell' as const);
  const [opened, setOpened] = useState(false);
  const details = useCourtRequirementDetails(opened);
  if (rows.length === 0) return null;

  return (
    <section aria-labelledby="compare-courts" className="border-b border-border">
      <div className="px-4 py-3 sm:px-5">
        <h2 id="compare-courts" className="text-[0.9375rem] font-semibold leading-6">
          Compare what each court asks
        </h2>
        <p className="mt-0.5 max-w-[90ch] text-[0.8125rem] leading-5 text-muted-foreground">
          Policai’s short answers for {rows.length} courts and tribunals. Open one to read the
          court’s own words. General information, not legal advice.
        </p>
      </div>
      <CourtPicker rows={rows} />
      <TabList
        baseId={baseId}
        ariaLabel="Question to compare"
        items={QUESTION_TABS}
        activeId={active}
        onSelect={ask}
        className="grid grid-cols-2 gap-2 px-4 pb-3 sm:px-5 xl:grid-cols-4"
        itemClassName={(selected) =>
          cn(
            'min-h-11 rounded-md border px-3 py-2 text-left text-[0.8125rem] font-medium leading-5 transition-colors duration-[var(--dur-fast)]',
            selected
              ? 'border-[var(--selected-border)] bg-[var(--selected-bg)] text-[var(--selected-fg)]'
              : 'border-border bg-card text-foreground hover:bg-[var(--row-hover)]',
          )
        }
      />
      {COURT_QUESTION_IDS.map((id) => (
        <div
          key={id}
          role="tabpanel"
          id={tabPanelId(baseId, id)}
          aria-labelledby={`${baseId}-tab-${id}`}
          hidden={id !== active}
        >
          {Object.entries(COURT_QUESTIONS[id].groups).map(([group, { label, tone }]) => {
            const matching = rows.filter((row) => row.answers[id].group === group);
            if (matching.length === 0) return null;
            return (
              <section key={group}>
                <h3 className="flex h-9 items-center gap-2 border-y border-[var(--rule-hair)] bg-muted/40 px-4 text-[0.8125rem] font-medium text-foreground sm:px-5">
                  <CourtAnswerDot tone={tone} />
                  {label}{' '}
                  <span className="font-normal tabular-nums text-muted-foreground">
                    {matching.length}
                  </span>
                </h3>
                {matching.map((row) => (
                  <ComparisonRow
                    key={row.policyId}
                    row={row}
                    question={id}
                    details={details}
                    onOpen={() => setOpened(true)}
                  />
                ))}
              </section>
            );
          })}
        </div>
      ))}
      <p className="px-4 py-3 text-xs leading-5 text-muted-foreground sm:px-5">
        Guidance for judges and information for people without a lawyer are in the full list below.
      </p>
    </section>
  );
}
