import { PageIntro } from '@/components/layout/PageIntro';

export interface LegalSection {
  id?: string;
  html: string;
  unresolvedReviewItems: number;
}

export function LegalDocument({ title, sections }: { title: string; sections: LegalSection[] }) {
  const finalised = sections.every((section) => section.unresolvedReviewItems === 0);

  return (
    <div className="page legal-page">
      <PageIntro title={title} />
      {finalised ? (
        sections.map((section, index) => (
          <article
            key={section.id ?? index}
            id={section.id}
            className="legal-document"
            dangerouslySetInnerHTML={{ __html: section.html }}
          />
        ))
      ) : (
        <div className="audit-banner" role="status">
          This document is being finalised and is not yet in force. Questions: audit@policai.org.
        </div>
      )}
    </div>
  );
}
