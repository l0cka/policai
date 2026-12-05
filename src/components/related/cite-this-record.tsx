import { CopyTextButton } from '@/components/copy-text-button';

type CiteLine = {
  id: string;
  label: string;
  text: string;
  copyLabel: string;
};

export function CiteThisRecord({
  citation,
  permalink,
  markdown,
  bibtex,
}: {
  citation: string;
  permalink: string;
  markdown: string;
  bibtex: string;
}) {
  const lines: CiteLine[] = [
    { id: 'cite-source', label: 'Primary source', text: citation, copyLabel: 'Copy the suggested citation' },
    { id: 'cite-policai', label: 'This record', text: permalink, copyLabel: 'Copy the Policai record link' },
    { id: 'cite-markdown', label: 'Markdown', text: markdown, copyLabel: 'Copy the Markdown link' },
  ];
  return (
    <section aria-labelledby="cite-this-record" className="mt-10 border-t border-border pt-5">
      <h2 id="cite-this-record" className="section-title">
        Cite this record
      </h2>
      <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
        Suggested citation. Check it against the source.
      </p>
      <div className="mt-3 divide-y divide-[var(--rule-hair)] rounded-[var(--radius-surface)] border border-[var(--rule-hair)] bg-card px-4">
        {lines.map((line) => (
          <div key={line.id} className="flex items-start gap-3 py-3.5">
            <div className="min-w-0 flex-1">
              <p className="label text-muted-foreground">{line.label}</p>
              <p id={line.id} className="mt-1 break-words text-sm leading-6 text-foreground">
                {line.text}
              </p>
            </div>
            <CopyTextButton text={line.text} label={line.copyLabel} />
          </div>
        ))}
        <details className="py-3.5">
          <summary className="label cursor-pointer list-none text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
            BibTeX
          </summary>
          <pre className="mt-2 overflow-x-auto rounded-md border border-[var(--rule-hair)] bg-background p-3 font-mono text-xs leading-5 text-foreground">
            {bibtex}
          </pre>
          <div className="mt-2">
            <CopyTextButton text={bibtex} label="Copy the BibTeX entry" />
          </div>
        </details>
      </div>
    </section>
  );
}