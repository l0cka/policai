import { cn } from '@/lib/utils';
import { readableQuote, type CourtAnswerTone } from '@/lib/court-questions';
import type { ShownCourtRequirement } from '@/types';

const TONE_DOTS: Record<CourtAnswerTone, string> = {
  strong: 'bg-primary',
  limited: 'bg-[var(--status-proposed)]',
  plain: 'border-2 border-primary',
  quiet: 'border border-dashed border-muted-foreground',
};

/** Decorative: the answer beside it always says the same thing in words. */
export function CourtAnswerDot({ tone }: { tone: CourtAnswerTone }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-full', TONE_DOTS[tone])}
    />
  );
}

/** The court's own words behind a short answer, each with its pinpoint. */
export function CourtAnswerWording({ requirements }: { requirements: ShownCourtRequirement[] }) {
  return (
    <div className="space-y-3">
      {requirements.map((requirement) => (
        <blockquote
          key={requirement.id}
          className="border-l-2 border-border pl-3 text-[0.8125rem] leading-6 text-foreground"
        >
          “{readableQuote(requirement.source.quote)}”
          <cite className="mt-1 block text-xs not-italic leading-5 text-muted-foreground">
            {requirement.source.locator} · Applies to: {requirement.actor}
          </cite>
        </blockquote>
      ))}
    </div>
  );
}
