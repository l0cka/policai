import type { ReactNode } from 'react';

export interface PageIntroProps {
  eyebrow?: ReactNode;
  title: string;
  lead?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageIntro({ eyebrow, title, lead, meta, actions, className }: PageIntroProps) {
  const classes = ['page-intro', className ?? ''].filter(Boolean).join(' ');

  return (
    <header className={classes}>
      <div className="page-intro-copy">
        <h1 className="page-title">{title}</h1>
        {eyebrow ? <p className="page-intro-context">{eyebrow}</p> : null}
        {lead ? <p className="page-intro-lead">{lead}</p> : null}
        {meta ? <p className="page-intro-context">{meta}</p> : null}
      </div>
      {actions ? (
        <div className="page-intro-actions" data-print-hidden>
          {actions}
        </div>
      ) : null}
    </header>
  );
}
