import type { ShownCourtRequirement } from "@/types";

const MODALITY_LABELS: Record<ShownCourtRequirement["modality"], string> = {
  must: "Must",
  must_not: "Must not",
  should: "Should",
  should_not: "Should not",
  may: "May",
  will: "Will",
};

export function CourtRequirementsList({ title, requirements }: {
  title: string;
  requirements: ShownCourtRequirement[];
}) {
  if (!requirements.length) return null;
  return (
    <section aria-label={`Verified requirements from ${title}`}>
      <h3 className="text-xs font-medium text-foreground">
        Verified requirements ({requirements.length})
      </h3>
      <div className="mt-1.5 max-w-5xl divide-y divide-[var(--rule-hair)] rounded-md border border-[var(--rule-hair)] bg-background">
        {requirements.map((requirement) => (
          <article key={requirement.id} className="px-3 py-2.5">
            <p className="text-[0.8125rem] leading-5 text-foreground">
              <span className="mr-2 inline-flex h-5 items-center rounded-full border border-primary/25 bg-primary/10 px-2 text-xs font-medium text-primary">
                {MODALITY_LABELS[requirement.modality]}
              </span>
              {requirement.action}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Applies to: {requirement.actor}</p>
            {requirement.conditions.map((condition) => (
              <p key={condition} className="mt-1 text-xs text-muted-foreground">Condition: {condition}</p>
            ))}
            {requirement.exceptions.map((exception) => (
              <p key={exception} className="mt-1.5 text-[0.8125rem] font-medium leading-5 text-foreground">Exception: {exception}</p>
            ))}
            <blockquote className="mt-2 border-l-2 border-border pl-3 text-xs leading-5 text-muted-foreground">
              “{requirement.source.quote}”
              <cite className="mt-1 block not-italic text-foreground">{requirement.source.locator}</cite>
            </blockquote>
          </article>
        ))}
      </div>
    </section>
  );
}
