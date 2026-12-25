import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { CourtAnswerDot, CourtAnswerWording } from '@/components/court-answer-parts';
import { CopyTextButton } from '@/components/copy-text-button';
import {
  COURT_ANSWER_GAP_TEXT,
  COURT_QUESTIONS,
  COURT_QUESTION_IDS,
  readableQuote,
  type CourtAnswers,
  type ShownCourtAnswer,
} from '@/lib/court-questions';

const LINK = 'font-medium text-primary underline underline-offset-4 hover:no-underline';

function citedWording(answer: ShownCourtAnswer, citation: string, source?: string): string {
  const quotes = answer.basis.map(
    (requirement) => `“${readableQuote(requirement.source.quote)}” (${source ? `${source}, ` : ''}${requirement.source.locator})`,
  );
  return [...quotes, citation].join('\n\n');
}

/** Four short answers at the top of a court record, each opening to the wording it rests on. */
export function CourtAnswersPanel({
  answers: record,
  citation,
}: {
  answers: CourtAnswers;
  citation: string;
}) {
  const { follows } = record;
  return (
    <section id="answers" aria-labelledby="court-answers" className="mt-6 scroll-mt-20">
      <h2 id="court-answers" className="section-title">
        What it asks of you
      </h2>
      <p className="mt-1.5 max-w-[72ch] text-[0.8125rem] leading-5 text-muted-foreground">
        Policai’s short answers, not the court’s words. Open one to read the wording it rests on.
        General information, not legal advice.
      </p>
      {follows ? (
        <p className="mt-3 max-w-[72ch] text-sm leading-6">
          This court follows the {follows.court}: it adopts{' '}
          <Link href={`/policies/${follows.policyId}`} className={LINK}>
            {follows.title}
          </Link>{' '}
          ({follows.adoption.source.locator}). The answers and wording below come from that
          instrument.
        </p>
      ) : null}
      <div className="mt-3 divide-y divide-[var(--rule-hair)] rounded-lg border border-border bg-card">
        {COURT_QUESTION_IDS.map((id) => {
          const question = COURT_QUESTIONS[id];
          const answer = record.answers[id];
          return (
            <details key={id} className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-[var(--row-hover)] [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.8125rem] leading-5 text-muted-foreground">
                    {question.label}
                  </span>{' '}
                  <span className="mt-0.5 flex items-baseline gap-2 text-[0.9375rem] font-semibold leading-6 text-foreground">
                    <CourtAnswerDot tone={question.groups[answer.group].tone} />
                    {answer.answer}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-[var(--dur-fast)] group-open:rotate-180"
                />
              </summary>
              <div className="space-y-3 px-4 pb-4 pt-1">
                {answer.gap ? (
                  <p className="text-[0.8125rem] leading-5 text-muted-foreground">
                    {COURT_ANSWER_GAP_TEXT[answer.gap]}
                  </p>
                ) : (
                  <CourtAnswerWording requirements={answer.basis} />
                )}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {answer.gap ? null : (
                    <CopyTextButton
                      text={citedWording(answer, citation, follows?.title)}
                      label={`Copy the wording with its citation: ${question.label}`}
                    />
                  )}
                  <Link href={`/courts?ask=${id}`} className={`text-xs ${LINK}`}>
                    Compare courts on this
                  </Link>
                </div>
              </div>
            </details>
          );
        })}
      </div>
      {record.seeAlso.length > 0 ? (
        <ul className="mt-3 space-y-1 text-[0.8125rem] leading-5">
          {record.seeAlso.map((item) => (
            <li key={item.policyId}>
              {item.note}:{' '}
              <Link href={`/policies/${item.policyId}`} className={LINK}>
                {item.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
