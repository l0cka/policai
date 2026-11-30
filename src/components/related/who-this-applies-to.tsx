import Link from 'next/link';
import { audienceLabel, LEGAL_FORCES, type RuleScope } from '@/lib/rule-finder/scope';

export function WhoThisAppliesTo({ scope }: { scope: RuleScope | undefined }) {
  if (!scope || scope.review.status !== 'reviewed') return null;

  return (
    <section aria-labelledby="who-this-applies-to" className="mt-10 max-w-[44rem] border-t-2 border-[var(--rule-heavy)] pt-4">
      <h2 id="who-this-applies-to" className="section-title mb-3">
        Who this applies to
      </h2>
      {scope.kind === 'not_a_rule' ? (
        <p className="text-sm leading-6">{scope.note}</p>
      ) : (
        <ScopeFacts scope={scope} />
      )}
      <p className="mt-3 text-xs leading-5 text-muted-foreground">
        This says whom the instrument covers. Whether it applies to you depends on your circumstances.{' '}
        <Link href="/rule-finder" className="text-primary underline underline-offset-4 hover:no-underline">
          Find the rules that name organisations like yours
        </Link>
      </p>
    </section>
  );
}

function ScopeFacts({ scope }: { scope: Extract<RuleScope, { kind: 'rule' }> }) {
  const force = LEGAL_FORCES.find(({ key }) => key === scope.legalForce)!;
  return (
    <>
      <dl className="grid gap-x-4 gap-y-2.5 text-sm sm:grid-cols-[7.5rem_minmax(0,1fr)]">
        <dt className="label pt-0.5 text-muted-foreground">Legal force</dt>
        <dd>
          <span className="font-medium">{force.label}.</span> {force.description}
        </dd>
        <dt className="label pt-0.5 text-muted-foreground">It names</dt>
        <dd>{scope.appliesTo.map(audienceLabel).join(' · ')}</dd>
      </dl>
      <blockquote className="mt-3.5 border border-[var(--rule-hair)] border-l-[3px] border-l-primary bg-card px-4 py-3 font-display text-[0.9375rem] leading-6 text-foreground">
        “{scope.scope.quote}”
      </blockquote>
      <p className="mt-1.5 text-xs text-muted-foreground">
        <a href={scope.scope.url} className="text-primary underline underline-offset-4 hover:no-underline" rel="noopener noreferrer">
          {scope.scope.pinpoint}
        </a>
      </p>
    </>
  );
}
